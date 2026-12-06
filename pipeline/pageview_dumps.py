"""Page views for many countries at once from Wikimedia's monthly dump files (Bulk Data Plan step 1, 2026-12-03).

pageviews.py asks the API about one article at a time (~4 a second: days for the world). This reads the 12 monthly
files download_pageview_dumps.py saved, keeps only the articles the given countries need (English + each country's
local Wikipedia, exactly the pairs pageviews.py asks for) and writes their 12 monthly counts into the same cache
table (data/raw/pageviews.sqlite, pvm). pageviews.py then finds every article cached and computes fame as before.

Dump lines: "<wiki> <title> <page id> <access> <monthly total> <daily counts>", one line per access method
(desktop, mobile-web, mobile-app), user agents only; the API's "all-access, user" number is their sum. An article
that is not in a month's file had no views that month (the API leaves such months out too).

    python pipeline/pageview_dumps.py IS NO SE           countries (or a region group name: europe, ...)
    python pipeline/pageview_dumps.py CA --compare       check against the API numbers cached for Canada
Input:  data/interim/<CC>/towns.parquet, landmarks.parquet, structures.parquet; data/raw/pageview_dumps/
Output: rows in data/raw/pageviews.sqlite (pvm)
"""
import argparse
import bz2
import json
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from countries import COUNTRIES, GROUPS, get, group
from pageviews import DB, END, MONTHS, START, pool

ROOT = Path(__file__).parent
DUMPS = ROOT / "data" / "raw" / "pageview_dumps"


def needed(codes: list[str]) -> set[tuple[str, str]]:
    pairs = set()
    for code in codes:
        df = pool(code)
        lang = get(code).local if get(code).local not in (None, "en") else None
        pairs |= {("en", t) for t in df["enwiki"].dropna()}
        if lang:
            pairs |= {(lang, t) for t in df["lwiki"].dropna()}
    return pairs


def read_month(job) -> tuple[str, dict]:
    """Views per (lang, title) in one monthly file, for the wanted titles only (bytes, underscores)."""
    month, want = job
    path = DUMPS / f"pageviews-{month}-user.bz2"
    wikis = {f"{lang}.wikipedia".encode(): (lang, titles) for lang, titles in want.items()}
    got: dict[tuple[str, bytes], int] = {}
    t0, n = time.time(), 0
    with bz2.open(path, "rb") as f:
        for line in f:
            n += 1
            sp = line.find(b" ")
            hit = wikis.get(line[:sp])
            if hit is None:
                continue
            parts = line.split(b" ", 5)
            title = parts[1]
            if title[:1] == b'"' and title[-1:] == b'"':  # titles with quotes are quoted, inner quotes escaped
                title = title[1:-1].replace(b'\\"', b'"')
            if title in hit[1]:
                key = (hit[0], title)
                got[key] = got.get(key, 0) + int(parts[4])
    print(f"  {path.name}: {n / 1e6:.0f}M lines, {len(got):,} wanted articles seen, {(time.time() - t0) / 60:.0f} min",
          flush=True)
    return month, got


def counts(pairs: set[tuple[str, str]]) -> dict[tuple[str, str], list[int]]:
    """12 monthly counts for every pair, waiting for downloads still running."""
    while True:
        missing = [m for m in MONTHS if not (DUMPS / f"pageviews-{m}-user.bz2").exists()]
        if not missing:
            break
        print(f"waiting for {len(missing)} dump files ({', '.join(missing)}); checking again in 10 min", flush=True)
        time.sleep(600)
    want: dict[str, set[bytes]] = {}
    for lang, t in pairs:
        want.setdefault(lang, set()).add(t.replace(" ", "_").encode("utf-8"))
    by_month = {}
    # 6 at once, not 12: each process holds the wanted titles, and this PC has 16 GB (2026-12-04, a memory stop)
    with ProcessPoolExecutor(6) as ex:
        for month, got in ex.map(read_month, [(m, want) for m in MONTHS]):
            by_month[month] = got
    return {(l, t): [by_month[m].get((l, t.replace(" ", "_").encode("utf-8")), 0) for m in MONTHS] for l, t in pairs}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("countries", nargs="+", help="country codes or a region group (" + ", ".join(GROUPS) + ")")
    ap.add_argument("--compare", action="store_true", help="compare with the API numbers already cached; write nothing")
    a = ap.parse_args()
    codes = [c for x in a.countries for c in (group(x) if x in GROUPS or x == "world" else [get(x).code])]
    pairs = needed(codes)
    con = sqlite3.connect(DB, timeout=600)
    con.execute("CREATE TABLE IF NOT EXISTS pvm (lang TEXT, title TEXT, start TEXT, endd TEXT, months TEXT, "
                "PRIMARY KEY (lang, title, start, endd))")
    have = {(l, t): json.loads(m) for l, t, m in
            con.execute("SELECT lang, title, months FROM pvm WHERE start=? AND endd=?", (START, END))}
    print(f"{len(codes)} countries: {len(pairs):,} articles, {len(pairs & have.keys()):,} already cached", flush=True)

    if a.compare:
        cached = pairs & have.keys()
        got = counts(cached)
        exact = sum(got[p] == have[p] for p in cached)
        fame = lambda v: sorted(v)[5] * 6 + sorted(v)[6] * 6  # median month x 12, as pageviews.py
        off = sorted(cached, key=lambda p: -abs(fame(got[p]) - fame(have[p])))
        print(f"\n{exact:,} of {len(cached):,} articles match the API in all 12 months")
        tot_d, tot_a = sum(sum(got[p]) for p in cached), sum(sum(have[p]) for p in cached)
        print(f"Total views: dumps {tot_d:,}, API {tot_a:,} ({(tot_d - tot_a) / max(tot_a, 1):+.2%})")
        print("Biggest fame differences:", "; ".join(f"{l}:{t} dump {fame(got[(l, t)]):,} API {fame(have[(l, t)]):,}"
                                                     for l, t in off[:10]))
        return

    todo = pairs - have.keys()
    if not todo:
        print("Nothing to do: every article is cached")
        return
    got = counts(todo)
    con.executemany("INSERT OR REPLACE INTO pvm VALUES (?,?,?,?,?)",
                    [(l, t, START, END, json.dumps(v)) for (l, t), v in got.items()])
    con.commit()
    con.close()
    print(f"Wrote {len(got):,} articles; with views in at least one month: {sum(any(v) for v in got.values()):,}")


if __name__ == "__main__":
    sys.exit(main())
