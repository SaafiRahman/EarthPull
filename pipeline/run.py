"""Run the whole pipeline for one or more countries.

    python pipeline/run.py CA                 one country
    python pipeline/run.py CA US MX           several
    python pipeline/run.py all                every North American country (the launch pool)
    python pipeline/run.py CA --from facts    start at a later step (earlier outputs must exist)

World Data Run (2026-12-03): the rest of the world, gathered but not in the game yet.
    python pipeline/run.py europe --jobs 4    a region group (europe, oceania, south-america, asia, africa, antarctic)
    python pipeline/run.py IS NO --jobs 2     world countries by code
World runs differ in four ways: each country has its own cache folder (data/raw/cache/<CC>/) and log
(data/logs/<CC>.log), so --jobs countries can run at once; page views come from the monthly dump files
(pageview_dumps.py, once for the whole run, before the pageviews step); a country whose step fails three times is
marked failed in data/logs/status.csv and the others carry on; North America and the world never run together.

Landmarks (step 3) are pulled for every country of the run at once, so it runs once per call, before the per-country
steps, and only when --from is at or before it. Every step caches what it downloads, so a rerun only fetches what is
new. Each step's own report is printed as it runs (world runs: in the country's log).
"""
import argparse
import datetime
import os
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from countries import GROUPS, NORTH_AMERICA, get, group

ROOT = Path(__file__).parent
LOGS = ROOT / "data" / "logs"
# (name, script, extra arguments); "landmarks" runs once for all countries.
STEPS = [
    ("geonames", "geonames.py", []),
    ("towns", "towns.py", []),
    ("landmarks", "landmarks.py", None),
    ("pageviews", "pageviews.py", []),
    ("gone", "gone.py", []),
    ("rarity", "rarity.py", []),
    ("facts", "facts.py", []),
    ("flavour", "flavour.py", []),
    ("images", "images.py", []),
    ("photos", "images.py", ["--download"]),
    ("trim", "rarity.py", []),  # stub trim with photos known (rarity.py, 2026-12-05)
    ("minimap", "minimap.py", []),
    ("export", "export.py", []),
]
NAMES = [s[0] for s in STEPS]


# UTF-8 output: on Windows a log file defaults to cp1252, which crashes on names like Kahikinui (2026-11-25).
ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}
_status_lock = threading.Lock()
RATE = 180  # requests a minute to Wikimedia for the whole run, under its 200 (2026-12-03)
JOBS = [1]  # countries at once (set from --jobs)


def status(code: str, name: str, state: str, minutes: float = 0):
    """One line per step in data/logs/status.csv (world runs), so progress can be read at a glance."""
    LOGS.mkdir(parents=True, exist_ok=True)
    f = LOGS / "status.csv"
    with _status_lock:
        new = not f.exists()
        with open(f, "a", encoding="utf-8") as out:
            if new:
                out.write("time,country,step,state,minutes\n")
            out.write(f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S},{code},{name},{state},{minutes:.1f}\n")


def step(script: str, args: list[str], log: Path | None = None, cache: str | None = None, alone: bool = False) -> bool:
    """Run one step; True when it worked. log/cache: world runs (the country's log file and cache folder)."""
    t = time.time()
    # World runs: own cache folder, and a share of Wikimedia's 200 requests a minute (wmthrottle.py)
    env = {**ENV, "PTP_CACHE_DIR": cache, "PTP_RATE": str(RATE if alone else RATE / JOBS[0])} if cache else ENV
    out = open(log, "a", encoding="utf-8") if log else None
    say = (lambda s: (out.write(s + "\n"), out.flush())) if out else (lambda s: print(s, flush=True))
    say(f"\n=== {script} {' '.join(args)}  ({datetime.datetime.now():%Y-%m-%d %H:%M})")
    # Every step caches what it fetches, so a step that dies on a network hiccup is rerun (up to twice) and
    # only redoes what is missing. A real bug fails three times and stops the run (world: that country).
    ok = False
    for attempt in range(3):
        if subprocess.run([sys.executable, "-u", str(ROOT / script), *args], env=env,
                          stdout=out, stderr=subprocess.STDOUT if out else None).returncode == 0:
            ok = True
            break
        if attempt < 2:
            say(f"=== {script} failed; retrying in 2 min ({attempt + 1}/2)")
            time.sleep(120)
    say(f"=== {'done' if ok else 'FAILED 3 times'} in {(time.time() - t) / 60:.1f} min")
    if out:
        out.close()
    return ok


def country_steps(code: str, steps: list, world: bool) -> bool:
    """A country's steps in order; world runs log to data/logs/<CC>.log and stop that country on a failure."""
    for name, script, extra in steps:
        t = time.time()
        if not world:
            if not step(script, ["--country", code, *extra]):
                sys.exit(f"=== {script} failed 3 times; stopping")
            continue
        status(code, name, "start")
        ok = step(script, ["--country", code, *extra], log=LOGS / f"{code}.log", cache=code)
        status(code, name, "done" if ok else "FAILED", (time.time() - t) / 60)
        print(f"{datetime.datetime.now():%H:%M} {code} {name}: {'done' if ok else 'FAILED'} "
              f"({(time.time() - t) / 60:.1f} min)", flush=True)
        if not ok:
            return False
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("countries", nargs="+", help="country codes, 'all' (North America), or a region group: "
                                                 + ", ".join(GROUPS))
    ap.add_argument("--from", dest="start", default="geonames", choices=NAMES)
    ap.add_argument("--to", dest="stop", default="export", choices=NAMES)
    ap.add_argument("--jobs", type=int, default=1, help="world runs: countries at once")
    ap.add_argument("--api-views", action="store_true",
                    help="world runs: skip the dump files and ask the page-view API (small countries, the pilot)")
    a = ap.parse_args()
    codes = [c for x in a.countries for c in (group(x) if x in GROUPS or x in ("all", "world") else [get(x).code])]
    world = codes[0] not in NORTH_AMERICA
    JOBS[0] = max(1, a.jobs)
    if world and set(codes) & set(NORTH_AMERICA):
        sys.exit("run North America and the rest of the world separately")
    todo = STEPS[NAMES.index(a.start):NAMES.index(a.stop) + 1]
    before = [s for s in todo if NAMES.index(s[0]) < NAMES.index("landmarks")]
    after = [s for s in todo if NAMES.index(s[0]) > NAMES.index("landmarks")]
    label = a.countries[0] if len(a.countries) == 1 else "-".join(codes)[:40]

    if not world:  # North America: exactly as before
        for code in codes:
            country_steps(code, before, False)
        if any(s[0] == "landmarks" for s in todo):
            if not step("landmarks.py", []):
                sys.exit("=== landmarks.py failed 3 times; stopping")
        for code in codes:
            country_steps(code, after, False)
        return

    print(f"World run: {len(codes)} countries ({' '.join(codes)}), steps {todo[0][0]}..{todo[-1][0]}, "
          f"{a.jobs} at once", flush=True)
    with ThreadPoolExecutor(a.jobs) as pool:
        ok = dict(zip(codes, pool.map(lambda c: country_steps(c, before, True), codes)))
    live = [c for c in codes if ok[c]]
    if any(s[0] == "landmarks" for s in todo) and live:
        t = time.time()
        status(label, "landmarks", "start")
        good = step("landmarks.py", ["--countries", *live], log=LOGS / f"landmarks_{label}.log",
                    cache=f"landmarks_{label}", alone=True)
        status(label, "landmarks", "done" if good else "FAILED", (time.time() - t) / 60)
        print(f"{datetime.datetime.now():%H:%M} landmarks for {len(live)} countries: {'done' if good else 'FAILED'}",
              flush=True)
        if not good:
            sys.exit("=== landmarks failed 3 times; stopping")
    if any(s[0] == "pageviews" for s in after) and live and not a.api_views:
        t = time.time()
        status(label, "pageview dumps", "start")
        good = step("pageview_dumps.py", live, log=LOGS / f"pageview_dumps_{label}.log")
        status(label, "pageview dumps", "done" if good else "FAILED", (time.time() - t) / 60)
        print(f"{datetime.datetime.now():%H:%M} page-view dumps: {'done' if good else 'FAILED'}", flush=True)
        if not good:  # pageviews.py would fall back to the API: days for a region
            sys.exit("=== page-view dumps failed 3 times; stopping")
    with ThreadPoolExecutor(a.jobs) as pool:
        res = dict(zip(live, pool.map(lambda c: country_steps(c, after, True), live)))
    failed = [c for c in codes if not ok.get(c) or not res.get(c, True)]
    print(f"Finished: {len(codes) - len(failed)} of {len(codes)} countries" + (f"; failed: {' '.join(failed)}" if failed else ""))


if __name__ == "__main__":
    main()
