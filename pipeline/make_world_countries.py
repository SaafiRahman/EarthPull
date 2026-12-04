"""Write pipeline/world_countries.csv: every country and territory outside North America, for countries.py.

Run once (2026-12-03, World Data Run); the CSV is the list to edit by hand afterwards.
  code, name, continent   GeoNames countryInfo.txt (continent AF, AS, EU, OC, SA)
  qid                     the Wikidata item whose GeoNames ID (P1566) is the country's, else by ISO code (P297)
  local                   the first language GeoNames lists for the country, when it has its own live Wikipedia
                          and isn't English (blank = English only, like the US)
  territory               1 when the item is not a sovereign state (Q3624078): landmarks are then also asked by
                          "located in" (Wikidata gives Reunion's places the country France)
Skipped: North America (countries.py), Antarctica (no towns, not a country) and the retired codes GeoNames keeps
(AN Netherlands Antilles, CS Serbia and Montenegro).

    python pipeline/make_world_countries.py
"""
import csv
from pathlib import Path

import requests

from countries import COUNTRIES

ROOT = Path(__file__).parent
INFO = ROOT / "data" / "raw" / "countryInfo.txt"
OUT = ROOT / "world_countries.csv"
UA = {"User-Agent": "PullThePlanetPipeline/0.1 (https://github.com/SaafiRahman/EarthPull)",
      "Accept": "application/sparql-results+json"}
SKIP = {"AQ", "AN", "CS"}
# GeoNames language codes whose Wikipedia goes by another code
WIKI_CODE = {"nb": "no", "nn": "no", "fil": "tl", "zh": "zh", "he": "he", "iw": "he", "in": "id", "ji": "yi"}

# Three small queries: one combined query timed out (2026-12-03).
BY_GN = "SELECT ?item ?gn WHERE { VALUES ?gn { %s } ?item wdt:P1566 ?gn . }"
BY_ISO = "SELECT ?item ?iso WHERE { ?item wdt:P297 ?iso . FILTER NOT EXISTS { ?item wdt:P576 [] } }"
DETAILS = """SELECT ?item ?sl ?sov WHERE { VALUES ?item { %s } ?item wikibase:sitelinks ?sl .
  OPTIONAL { ?item wdt:P31 wd:Q3624078 . BIND(1 AS ?sov) } }"""


def sparql(q: str) -> list[dict]:
    r = requests.post("https://query.wikidata.org/sparql", data={"query": q}, headers=UA, timeout=300)
    r.raise_for_status()
    return [{k: v["value"].rsplit("/", 1)[-1] for k, v in b.items()} for b in r.json()["results"]["bindings"]]


def wikipedias() -> set[str]:
    """Language codes of every open Wikipedia (Wikimedia's site matrix)."""
    m = requests.get("https://meta.wikimedia.org/w/api.php", headers=UA, timeout=60,
                     params={"action": "sitematrix", "format": "json", "smtype": "language", "smlimit": "max"}).json()
    out = set()
    for k, v in m["sitematrix"].items():
        if k.isdigit():
            for s in v.get("site", []):
                if s.get("code") == "wiki" and "closed" not in s:
                    out.add(v["code"])
    return out


def main():
    rows = [l.rstrip("\n").split("\t") for l in INFO.read_text(encoding="utf-8").splitlines() if l and not l.startswith("#")]
    info = {r[0]: {"name": r[4], "continent": r[8], "langs": r[15], "gn": r[16]} for r in rows}
    todo = {c: v for c, v in info.items() if c not in COUNTRIES and c not in SKIP}
    gn_ids = " ".join(f'"{v["gn"]}"' for v in todo.values() if v["gn"])
    gn_rows, iso_rows = sparql(BY_GN % gn_ids), sparql(BY_ISO)
    items = sorted({b["item"] for b in gn_rows + iso_rows})
    det = {}
    for i in range(0, len(items), 200):
        for b in sparql(DETAILS % " ".join(f"wd:{q}" for q in items[i:i + 200])):
            det[b["item"]] = (int(b["sl"]), "sov" in b)
    by_gn, by_iso = {}, {}
    for key, rows_, out_ in (("gn", gn_rows, by_gn), ("iso", iso_rows, by_iso)):
        for b in rows_:
            sl, sov = det.get(b["item"], (0, False))
            rec = (sl, b["item"], sov)  # the best-known item wins when several share the id
            out_[b[key]] = max(out_.get(b[key], rec), rec)
    wikis = wikipedias()
    out = []
    for c, v in sorted(todo.items()):
        hit = by_gn.get(v["gn"]) or by_iso.get(c)
        if not hit:
            print("no Wikidata item:", c, v["name"])
            continue
        first = v["langs"].split(",")[0].split("-")[0].lower() if v["langs"] else ""
        lang = WIKI_CODE.get(first, first)
        local = lang if lang and lang != "en" and lang in wikis else ""
        if first and first != "en" and not local:
            print(f"  {c}: no Wikipedia for '{first}', English only")
        out.append({"code": c, "name": v["name"], "continent": v["continent"], "qid": hit[1], "local": local,
                    "territory": 0 if hit[2] else 1})
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0]))
        w.writeheader()
        w.writerows(out)
    print(f"{len(out)} countries -> {OUT.name}")


if __name__ == "__main__":
    main()
