"""Step 3: natural landmarks and built landmarks for every country in countries.py, in one pass.

Replaced wikidata_ca.py (nature) and structures_ca.py (built) on 2026-11-24, when the launch pool grew
to all of North America.

Nature: Wikidata items whose direct class is in NATURE_CLASSES. Built: items whose class is any kind of
"architectural structure" (Q811430) with articles in at least MIN_SITELINKS Wikipedia languages, minus the
EXCLUDE classes. Both must have a coordinate and a Wikipedia article in English or in the home country's
local language (countries.py).

Home country and region come from the point (regions.assign), not from Wikidata's "country" (P17).
Border landmarks (developer, 2026-11-24): one card, homed where its point is, and tagged "also in" every
other North American country its P17 lists (Niagara Falls: home CA-ON, also in US). Items whose point is
in no country we build (or far offshore) are dropped.

SPARQL only lists item IDs: nature on query.wikidata.org, built on QLever (qlever.cs.uni-freiburg.de), a public
SPARQL engine over the same data, because the structure subclass walk times out on query.wikidata.org. Labels,
articles, countries, coordinates and elevations come from the Wikidata API (cached in data/raw/wd_entities.json).
Elevations are converted from feet where entered in feet.

    python pipeline/landmarks.py                          North America, as before
    python pipeline/landmarks.py --countries IS NO SE     world countries (run.py passes a region group)
Output: data/interim/<CC>/landmarks.parquet (nature) and structures.parquet (built) for every country asked for,
        data/interim/structures_excluded.csv (excluded built items, for review; structures_excluded_<first CC>.csv
        for world runs)
World runs (2026-12-03) write only the countries they are given, so North America's files are never rewritten;
an item whose point lies in a country outside the run is left for that country's own run.
"""
import argparse
import hashlib
import json
import re
import time
from pathlib import Path
from urllib.parse import unquote

import geopandas as gpd
import pandas as pd
import requests

import regions
from countries import COUNTRIES, NORTH_AMERICA, interim, raw_cache

ROOT = Path(__file__).parent
CACHE_FILE = raw_cache("qlever_cache.json")
ENDPOINT = "https://qlever.cs.uni-freiburg.de/api/wikidata"
WDQS = "https://query.wikidata.org/sparql"
BIG = {"US", "CA", "MX"}  # nature queried one class at a time
BORDER_KM = 10  # how far Wikidata's own country may be before the point's country wins
UA = {"User-Agent": "PullThePlanetPipeline/0.1 (https://github.com/SaafiRahman/EarthPull)",
      "Accept": "application/sparql-results+json"}
# The countries of this run (main() sets them from --countries; North America by default).
RUN = [COUNTRIES[c] for c in NORTH_AMERICA]
LANGS = sorted({l for c in RUN for l in c.langs})  # en + every local language of the run
QID_TO_CODE = {c.qid: c.code for c in COUNTRIES.values()}
WORLD_RUN = [False]  # set by main(); North America keeps its old reading of P17 (same cache, same cards)


class QueryTimeout(RuntimeError):
    """The query service ran out of time on a query; split it (or ask QLever) instead of retrying."""
MIN_SITELINKS = 3

# Wikidata class -> card kind. Direct "instance of" only (subclass walks over lakes are too big).
NATURE_CLASSES = {
    "Q8502": "mountain", "Q54050": "hill", "Q8072": "volcano", "Q35666": "glacier",
    "Q23397": "lake", "Q4022": "river", "Q34038": "waterfall", "Q39594": "bay",
    "Q23442": "island", "Q150784": "canyon", "Q46169": "national park",
    # Narrower classes items use instead of the ones above (found on Canada, 2026-11-23; Lake Louise is a
    # "glacial lake"). Underwater features and former lakes/rivers are left out.
    "Q211302": "lake", "Q131681": "lake", "Q1165822": "lake", "Q3215290": "lake", "Q188025": "lake",
    "Q9019918": "lake", "Q3507951": "lake", "Q7238039": "lake", "Q10671833": "lake", "Q66716634": "lake",
    "Q4366834": "river", "Q573344": "river", "Q2967706": "waterfall", "Q2270442": "waterfall",
    "Q162602": "island", "Q207524": "island", "Q1065592": "island", "Q202199": "island",
    "Q1132248": "glacier", "Q878077": "glacier", "Q46966": "glacier", "Q5474230": "glacier",
    "Q1896949": "national park", "Q46831": "mountain range",
    # Volcano types (2026-11-25: Popocatépetl is only a "stratovolcano"; Mount Rainier got in as a mountain).
    "Q169358": "volcano", "Q212057": "volcano", "Q1197120": "volcano", "Q332614": "volcano",
}

# World runs only (developer, 2026-12-04): kinds that matter outside North America and that the list above misses
# (Geysir, Thingvellir, Uluru, the Great Barrier Reef, the Sahara, Sognefjord, the Blue Grotto, Copacabana).
# North America keeps the list above until it is rerun (task in vault/Tasks.md).
WORLD_NATURE = {
    "Q83471": "geyser", "Q207326": "summit", "Q108060954": "national park", "Q1139493": "inselberg",
    "Q11292": "coral reef", "Q8514": "desert", "Q45776": "fjord", "Q35509": "cave", "Q1052919": "cave",
    "Q2232001": "cave", "Q40080": "beach",
}


def nature_classes() -> dict[str, str]:
    return {**NATURE_CLASSES, **WORLD_NATURE} if WORLD_RUN[0] else NATURE_CLASSES


# Built items are excluded if ANY of their class labels contains one of these words.
EXCLUDE = {
    "infrastructure": ["airport", "aerodrome", "airfield", "heliport", "seaplane base", "road", "street", "highway",
                       "route", "station", "railway", "interchange", "parking", "power station", "substation",
                       "pipeline", "transmission line", "rail yard", "ferry", "tunnel"],
    "organisation, not a place": ["business", "company", "enterprise", "chain", "brand", "organization",
                                  "organisation", "university", "college", "school", "library"],
    # Developer, 2026-11-23: offshore platforms are not cards (Ocean Ranger is a disaster site; Hibernia cannot be visited).
    "offshore platform": ["oil platform", "gravity-based structure", "drilling rig"],
    "military": ["forces base", "military base", "air base", "naval base", "radar station", "command"],
    # Memorials are allowed as cards (developer, 2026-11-23); burial sites stay out.
    "sensitive (roadmap: exclude)": ["cemetery", "grave", "tomb", "mausoleum", "prison", "penitentiar",
                                     "jail", "correctional", "residential school", "hospital",
                                     "wreck", "disaster"],
    "too generic or not visitable": ["mine", "landfill", "sewage", "water treatment", "office building",
                                     "apartment building", "residential building", "condominium", "factory",
                                     "generating station", "nuclear", "police", "border crossing", "trail",
                                     "movie theater", "cinema"],
    "already a lake card": ["reservoir"],
}
# Landmark types kept even when another class matches EXCLUDE ("road bridge", "library building").
# Sensitive sites are never rescued.
ALWAYS_KEEP = ["bridge", "tower", "lighthouse", "castle", "fort", "cathedral", "basilica", "church", "stadium",
               "arena", "palace", "skyscraper", "library building", "observation",
               # 2026-11-25: museums are often also a "nonprofit organization" (the Met, MoMA) and dams a
               # "power station" (Hoover Dam); the building is the card.
               "museum", "art gallery", "dam"]
# Generic buildings (apartments, offices) are kept only when this famous: Habitat 67 has 26.
FAMOUS_SITELINKS = 15
FAMOUS_BUILDING_TYPES = ["office building", "apartment building", "residential building", "condominium"]

PREFIXES = """PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX p: <http://www.wikidata.org/prop/> PREFIX psn: <http://www.wikidata.org/prop/statement/value-normalized/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>
"""
# SPARQL only lists item IDs (cheap); details come from the Wikidata API (entities). Asking SPARQL for labels,
# articles and countries too timed out on US mountains (2026-11-24).
NATURE_QUERY = PREFIXES + """SELECT DISTINCT ?i ?cls WHERE {
  VALUES ?cls { %(classes)s }
  ?i wdt:P31 ?cls ; wdt:P17 wd:%(country)s ; wdt:P625 ?loc .
  ?art schema:about ?i ; schema:isPartOf <https://%(wiki)s.wikipedia.org/> .
}"""
BUILT_QUERY = PREFIXES + """SELECT DISTINCT ?i WHERE {
  VALUES ?ctry { %(countries)s }
  ?i wdt:P17 ?ctry ; wikibase:sitelinks ?sl ; wdt:P625 ?loc . FILTER(?sl >= %(min)d)
  ?i wdt:P31/wdt:P279* wd:Q811430 .
}"""
# Territories: Wikidata often gives the parent country (France for Guadeloupe, the UK for Montserrat, the
# Netherlands for Bonaire), so they found nothing by country (2026-11-25). They are also asked by "located in"
# (P131, any depth); the point still decides the home country.
TERRITORIES = ({"PR", "VI", "GL", "AW", "CW", "SX", "BQ", "GP", "MQ", "BL", "MF", "PM", "KY", "TC", "VG", "AI", "MS", "BM"}
               | {c.code for c in COUNTRIES.values() if c.territory})  # world: world_countries.csv
# Where a territory's items hang in Wikidata's "located in" (P131) tree. Caribbean Netherlands items sit under
# Bonaire, Sint Eustatius and Saba, not under the grouping itself (2026-11-26: BQ had 8 cards and no landmarks).
TERRITORY_ROOTS = {"BQ": ["Q27561", "Q25396", "Q26180", "Q25528"]}
NATURE_IN = NATURE_QUERY.replace("wdt:P17 wd:%(country)s", "wdt:P131+ wd:%(country)s")
BUILT_IN = BUILT_QUERY.replace("?i wdt:P17 ?ctry", "?i wdt:P131+ ?ctry")
BUILT_ONE = BUILT_QUERY.replace("VALUES ?ctry { %(countries)s }\n  ?i wdt:P17 ?ctry", "?i wdt:P17 wd:%(country)s")
# Archaeological sites and ancient cities are not "structures" in Wikidata, so the building query never found
# Chichén Itzá, Tikal or Palenque (2026-11-25). Asked for directly, all countries at once (a small set).
ARCH_CLASSES = {"Q839954": "archaeological site", "Q15661340": "ancient city"}
ARCH_QUERY = PREFIXES + """SELECT DISTINCT ?i WHERE {
  VALUES ?cls { %(classes)s } VALUES ?ctry { %(countries)s }
  ?i wdt:P31 ?cls ; wdt:P17 ?ctry ; wikibase:sitelinks ?sl ; wdt:P625 ?loc . FILTER(?sl >= %(min)d)
}"""
WD_API = "https://www.wikidata.org/w/api.php"
ENT_CACHE = raw_cache("wd_entities.json")
METRE, FOOT = "http://www.wikidata.org/entity/Q11573", "http://www.wikidata.org/entity/Q3710"
EARTH = "http://www.wikidata.org/entity/Q2"


_CACHES: dict = {}


def _cache(path) -> dict:
    """A JSON cache file, read once per process (2026-12-04: re-reading Europe's 48 MB query cache on every query and
    the 113 MB entity cache twice pushed this 16 GB PC into Claude Code's low-memory stop)."""
    if path not in _CACHES:
        _CACHES[path] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    return _CACHES[path]


def query(q: str, endpoint: str) -> list[dict]:
    """One SPARQL query, answers cached by query text. QLever answers a burst of heavy queries with 429 and then
    refuses everything for a while (2026-11-24), so waits after an error are long and grow."""
    cache = _cache(CACHE_FILE)
    key = hashlib.sha1(q.encode()).hexdigest()
    if cache.get(key) == "TIMEOUT":  # this query was cut off before: go straight to the smaller queries on a rerun
        raise QueryTimeout(f"{endpoint} timed out (cached)")
    if key not in cache:
        for attempt in range(5):
            try:
                r = requests.post(endpoint, data={"query": q}, headers=UA, timeout=600)
            except requests.exceptions.RequestException as e:  # dropped connection: wait and retry
                # query.wikidata.org cuts a long answer off mid-stream at its 60 s limit, which arrives as a broken
                # chunked answer: the same query will break again (2026-12-04, Austria). Split it instead.
                if endpoint == WDQS and isinstance(e, (requests.exceptions.ChunkedEncodingError,
                                                       requests.exceptions.ReadTimeout)) and attempt >= 1:
                    cache[key] = "TIMEOUT"
                    CACHE_FILE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
                    raise QueryTimeout(f"{endpoint} cut the answer off") from None
                print(f"  {endpoint.split('/')[2]}: {type(e).__name__}, retrying in 60 s", flush=True)
                time.sleep(60)
                continue
            if endpoint == WDQS and r.status_code in (500, 502, 504) and (
                    "TimeoutException" in r.text or r.status_code == 504 or attempt >= 1):
                # The 60 s limit: retrying the same query only wastes the waits below (2026-12-03, world run).
                raise QueryTimeout(f"{endpoint} timed out")
            if r.status_code in (429, 500, 502, 503, 504):
                wait = int(r.headers.get("Retry-After") or 0) or 120 * (attempt + 1)
                print(f"  {endpoint.split('/')[2]} {r.status_code}, waiting {wait} s", flush=True)
                time.sleep(wait)
                continue
            r.raise_for_status()
            try:
                bindings = r.json()["results"]["bindings"]
            except ValueError:  # the query service cuts an answer off mid-stream when it runs out of time
                time.sleep(5)
                raise RuntimeError(f"answer cut off by {endpoint}; split the query further") from None
            break
        else:
            raise RuntimeError(f"{endpoint} kept failing")  # a QueryTimeout above is caught by callers
        cache[key] = [{k: v["value"] for k, v in b.items()} for b in bindings]
        CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
        CACHE_FILE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        time.sleep(5 if endpoint == ENDPOINT else 1)  # be gentle with the public endpoints
    return cache[key]


def _qid(uri: str) -> str:
    return uri.rsplit("/", 1)[1]


def _api(params: dict) -> dict:
    for attempt in range(8):
        r = requests.post(WD_API, data={**params, "format": "json"}, headers=UA, timeout=120)
        lag = r.ok and r.json().get("error", {}).get("code") == "maxlag"
        if r.status_code in (429, 500, 502, 503, 504) or lag:
            time.sleep(int(r.headers.get("Retry-After") or 0) or min(60, 5 * 2 ** attempt))
            continue
        r.raise_for_status()
        return r.json()
    raise RuntimeError("Wikidata API kept failing")


def _vals(claims: dict, prop: str) -> list:
    return [s["mainsnak"]["datavalue"]["value"] for s in claims.get(prop, [])
            if s.get("rank") != "deprecated" and "datavalue" in s.get("mainsnak", {})]


def entities(qids: list[str]) -> dict[str, dict]:
    """Compact facts per item, cached in data/raw/wd_entities.json: labels and article titles in LANGS,
    sitelink count, P17 and P31 item ids, first Earth coordinate, highest elevation in metres."""
    cache = _cache(ENT_CACHE)
    todo = [q for q in dict.fromkeys(qids) if q not in cache]
    if todo:
        print(f"  Wikidata API: {len(todo):,} items to fetch ({len(qids) - len(todo):,} cached)", flush=True)
    batches = [todo[i:i + 50] for i in range(0, len(todo), 50)]

    def one(batch):
        ents = _api({"action": "wbgetentities", "ids": "|".join(batch), "props": "labels|sitelinks|claims",
                     "languages": "|".join(LANGS)})["entities"]
        out = {}
        for q, e in ents.items():
            cl = e.get("claims", {})
            pts = [v for v in _vals(cl, "P625") if v.get("globe", EARTH) == EARTH]
            elev = [float(v["amount"]) * (0.3048 if v.get("unit") == FOOT else 1) for v in _vals(cl, "P2044")
                    if v.get("unit") in (METRE, FOOT)]
            sl = e.get("sitelinks", {})
            out[q] = {"l": {k: v["value"] for k, v in e.get("labels", {}).items()},
                      "s": {l: sl[f"{l}wiki"]["title"] for l in LANGS if f"{l}wiki" in sl},
                      "n": sum(1 for k in sl if k.endswith("wiki") and k != "commonswiki"),
                      # Countries with an end date (P582) are history: Iceland's island once had Denmark (2026-12-03)
                      "p17": [s["mainsnak"]["datavalue"]["value"]["id"] for s in cl.get("P17", [])
                              if s.get("rank") != "deprecated" and "datavalue" in s.get("mainsnak", {})
                              and "P582" not in s.get("qualifiers", {})] if WORLD_RUN[0] else [v["id"] for v in _vals(cl, "P17")],
                      "p31": [v["id"] for v in _vals(cl, "P31")],
                      "c": [pts[0]["latitude"], pts[0]["longitude"]] if pts else None,
                      "e": max(elev) if elev else None}
        return out

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(3) as pool:
        for n, res in enumerate(pool.map(one, batches), 1):
            cache.update(res)
            if n % 100 == 0 or n == len(batches):
                print(f"    {n * 50:,}/{len(todo):,}", flush=True)
                ENT_CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    return {q: cache[q] for q in qids if q in cache}


def class_labels(qids: set[str]) -> dict[str, str]:
    """English labels of class items (for the built-landmark exclusion words), cached with the entities."""
    cache = _cache(ENT_CACHE)
    todo = sorted(q for q in qids if f"label|{q}" not in cache)
    for i in range(0, len(todo), 50):
        ents = _api({"action": "wbgetentities", "ids": "|".join(todo[i:i + 50]), "props": "labels",
                     "languages": "en"})["entities"]
        for q, e in ents.items():
            cache[f"label|{q}"] = e.get("labels", {}).get("en", {}).get("value", "")
    if todo:
        ENT_CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    return {q: cache.get(f"label|{q}", "") for q in qids}


def tidy(qids: list[str]) -> pd.DataFrame:
    """Details for each item; home it by its point and pick its names and articles."""
    ent = entities(qids)
    rows = [{"qid": q, "sitelinks": e["n"], "lat": e["c"][0], "lon": e["c"][1], "elevation_m": e["e"],
             "p17": sorted({QID_TO_CODE[c] for c in e["p17"] if c in QID_TO_CODE}), "p31": e["p31"],
             "labels": e["l"], "arts": e["s"]} for q, e in ent.items() if e["c"]]
    df = pd.DataFrame(rows)
    home = regions.assign(df["lat"], df["lon"])
    df = df.join(home[["country", "region", "region_name"]])
    # Natural Earth borders are off by up to a few km, which put Detroit's Renaissance Center and the American
    # Falls in Ontario (2026-11-24). When the point's country is not one Wikidata gives but one of those is
    # within BORDER_KM, Wikidata wins. Wrong tags far from the border (the Adirondacks, "in Quebec") still move.
    off = df[df["country"].notna() & pd.Series([c not in p and len(p) > 0 for c, p in zip(df["country"], df["p17"])],
                                                index=df.index)]
    if len(off):
        reg = regions.admin1()
        for i in off.index:
            cand = reg[reg["country"].isin(df.at[i, "p17"])]
            d = regions.distance_km(df.at[i, "lat"], df.at[i, "lon"], cand.geometry, BORDER_KM)
            if len(d) and d.min() <= BORDER_KM:
                j = d.idxmin()
                df.loc[i, ["country", "region", "region_name"]] = cand.loc[j, ["country", "region", "region_name"]].to_list()
    df["local"] = df["country"].map(lambda c: COUNTRIES[c].local if isinstance(c, str) else None)
    df["enwiki"] = df["arts"].map(lambda a: a.get("en"))
    df["lwiki"] = [a.get(l) if l and l != "en" else None for a, l in zip(df["arts"], df["local"])]
    df["name_en"] = df["labels"].map(lambda d: d.get("en"))
    df["name_local"] = [d.get(l) if l else None for d, l in zip(df["labels"], df["local"])]
    df["name"] = df["name_en"].fillna(df["name_local"]).fillna(df["enwiki"]).fillna(df["lwiki"])
    df["also_in"] = [[c for c in p if c != h] for p, h in zip(df["p17"], df["country"])]
    df["province"] = df["region_name"]  # older steps read "province"
    df["local_lang"] = df["local"]
    return df


def nature() -> pd.DataFrame:
    # Items with an article in English or the country's local language, one query per country and wiki.
    # The query service's 60 s limit (2026-11-24): a list of countries, a list of wikis or every class at once
    # overruns for big countries; one class at a time is fast (US mountains with an English article: 6 s).
    # Small countries try every class at once and fall back to one class at a time.
    classes = nature_classes()
    allc = " ".join(f"wd:{q}" for q in classes)
    rows = []

    def ask(q: str) -> list[dict]:
        # World run (2026-12-03): a query that still runs out of time on query.wikidata.org goes to QLever, which
        # has no 60 s limit (Finland's or Russia's lakes in one class can overrun).
        try:
            return query(q, WDQS)
        except QueryTimeout:
            print("  query.wikidata.org timed out; asking QLever", flush=True)
            return query(q, ENDPOINT)

    for c in RUN:
        got = []
        for wiki in c.langs:
            one = lambda cls: ask(NATURE_QUERY % {"classes": cls, "country": c.qid, "wiki": wiki})
            try:
                if c.code in BIG:
                    raise RuntimeError("big country")
                got += query(NATURE_QUERY % {"classes": allc, "country": c.qid, "wiki": wiki}, WDQS)
            except RuntimeError:
                got += [r for q in classes for r in one(f"wd:{q}")]
            if c.code in TERRITORIES:
                for root in TERRITORY_ROOTS.get(c.code, [c.qid]):
                    got += ask(NATURE_IN % {"classes": allc, "country": root, "wiki": wiki})
        rows += got
        print(f"  nature {c.code}: {len({r['i'] for r in got}):,} items", flush=True)
    ids = pd.DataFrame(rows).assign(qid=lambda d: d["i"].map(_qid), cls=lambda d: d["cls"].map(_qid))
    kinds = ids.groupby("qid")["cls"].agg(lambda s: ", ".join(sorted({classes[c] for c in s})))
    df = tidy(sorted(kinds.index))
    df["kind"] = df["qid"].map(kinds)
    return df


def _match(classes, words):
    return next((c for c in classes if any(re.search(rf"\b{re.escape(w)}", c.lower()) for w in words)), None)


def exclusion(classes: list[str], sitelinks: int) -> str | None:
    sensitive = _match(classes, EXCLUDE["sensitive (roadmap: exclude)"])
    if sensitive:
        return f"sensitive (roadmap: exclude): {sensitive}"
    if _match(classes, ALWAYS_KEEP):
        return None
    if (sitelinks >= FAMOUS_SITELINKS and _match(classes, FAMOUS_BUILDING_TYPES)
            and not _match(classes, EXCLUDE["infrastructure"])):
        return None
    for reason, words in EXCLUDE.items():
        for c in classes:
            if any(re.search(rf"\b{re.escape(w)}", c.lower()) for w in words):
                return f"{reason}: {c}"
    return None


def built() -> pd.DataFrame:
    # The subclass walk over ~20,000 structure classes needs QLever. It allows only a few queries in a while
    # (429, then minutes of refusals, 2026-11-24), so: the three big countries alone, everyone else together.
    qids = []
    world = [c for c in RUN if c.code not in NORTH_AMERICA]
    rest = [c for c in RUN if c.code not in BIG]
    terr = [c for c in rest if c.code in TERRITORIES]
    groups = [(c, [COUNTRIES[c]]) for c in sorted(BIG)] + [("the rest", rest), ("territories", terr)]
    if world:  # world runs: one query per country (QLever copes; a whole continent at once is a gamble)
        groups = [(c.code, [c]) for c in world] + [("territories", terr)] * bool(terr)
    for name, group in groups:
        q = (BUILT_ONE % {"country": group[0].qid, "min": MIN_SITELINKS} if len(group) == 1 else
             (BUILT_IN if name == "territories" else BUILT_QUERY)
             % {"countries": " ".join(f"wd:{q}" for c in group for q in (TERRITORY_ROOTS.get(c.code, [c.qid])
                                                                        if name == "territories" else [c.qid])),
                "min": MIN_SITELINKS})
        got = query(q, ENDPOINT)
        qids += [_qid(r["i"]) for r in got]
        print(f"  built {name}: {len(got):,}", flush=True)
    got = query(ARCH_QUERY % {"classes": " ".join(f"wd:{q}" for q in ARCH_CLASSES), "min": MIN_SITELINKS,
                              "countries": " ".join(f"wd:{c.qid}" for c in RUN)}, ENDPOINT if world else WDQS)
    qids += [_qid(r["i"]) for r in got]
    print(f"  archaeological sites: {len(got):,}", flush=True)
    df = tidy(sorted(set(qids)))
    names = class_labels({c for l in df["p31"] for c in l})
    df["classes"] = df["p31"].map(lambda l: sorted({names[c] for c in l if names.get(c)}))
    df["excluded"] = [exclusion(c, s) for c, s in zip(df["classes"], df["sitelinks"])]
    fixes = pd.read_csv(ROOT / "overrides.csv", comment="#")  # hand "keep" fixes beat the exclusion words
    df.loc[df["qid"].isin(fixes.loc[fixes["action"] == "keep", "id"].str.removeprefix("wd:")), "excluded"] = None
    df["kind"] = df["classes"].map(lambda l: ", ".join(l[:3]))
    return df


def report(name: str, df: pd.DataFrame, kept: pd.DataFrame):
    print(f"\n{name}: {len(df):,} items with a country we build; kept {len(kept):,}")
    print("  dropped, point in no country we build:", int(df["country"].isna().sum()),
          "| no English or local article:", int((df["country"].notna() & df["enwiki"].isna() & df["lwiki"].isna()).sum()))
    print("  home differs from Wikidata's country:", int((kept["country"] != kept["p17"].str[0]).where(kept["p17"].str.len() == 1).sum()),
          "| border (also in another country):", int((kept["also_in"].str.len() > 0).sum()))
    print("  by country:", kept["country"].value_counts().to_dict())


# Natural Earth's region borders are coarse, so a city on a border river can land on the wrong side: the Gateway
# Arch and Busch Stadium in Illinois, Cincinnati's stadiums in Kentucky, the Statue of Liberty in New Jersey
# (2026-11-26, ~40 of the top landmarks). When Wikidata's "located in" (P131) chain gives exactly one first-level
# region of the same country, and that region is within BORDER_KM of the point, Wikidata wins. Rivers, lakes and
# ranges cross borders, so they keep their point's region. pipeline/region_fixes.csv overrides both.
REGION_QUERY = """PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
SELECT ?item ?iso WHERE { VALUES ?item { %s } ?item wdt:P131+ ?r . ?r wdt:P300 ?iso . }"""
ISO_ALIASES = {"MX-CMX": "MX-DIF"}  # Wikidata uses Mexico City's new code; Natural Earth the old one
SPANS = re.compile(r"river|creek|stream|brook|lake|reservoir|range|mountains|canal|trail|bay|sound|strait|gulf", re.I)


def fix_regions(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    qids = sorted(df["qid"].unique())
    isos: dict[str, set] = {}
    # QLever answers 2,000 items in ~2 s but rate-limits by number of queries (2026-12-04: Europe's 850 queries of 400
    # crawled at ~1 a minute on 429s), so world runs ask 4,000 at a time. North America keeps 400 (same cache keys).
    n = 4000 if WORLD_RUN[0] else 400
    for i in range(0, len(qids), n):
        for r in query(REGION_QUERY % " ".join(f"wd:{q}" for q in qids[i:i + n]), ENDPOINT):
            iso = r["iso"]
            if len(iso.split("-")) == 2:
                isos.setdefault(_qid(r["item"]), set()).add(ISO_ALIASES.get(iso, iso))
    reg = regions.admin1().drop_duplicates("region").set_index("region")
    moved = []
    for i, r in df.iterrows():
        wd = isos.get(r["qid"], set())
        if len(wd) != 1 or not isinstance(r["region"], str) or SPANS.search(str(r["kind"])):
            continue
        target = next(iter(wd))
        if target == r["region"] or target[:2] != r["region"][:2] or target not in reg.index:
            continue
        geom = gpd.GeoSeries([reg.loc[target, "geometry"]], crs="EPSG:4326")
        if regions.distance_km(r["lat"], r["lon"], geom, BORDER_KM).iat[0] <= BORDER_KM:
            moved.append((r["name"], r["region"], target))
            df.loc[i, ["region", "region_name"]] = target, reg.loc[target, "region_name"]
    fixes = pd.read_csv(ROOT / "region_fixes.csv", comment="#")
    for f in fixes.itertuples():
        hit = df["qid"] == f.id.removeprefix("wd:")
        if hit.any():
            old_country = df.loc[hit, "country"].iat[0]
            df.loc[hit, ["country", "region", "region_name"]] = f.region[:2], f.region, reg.loc[f.region, "region_name"]
            df.loc[hit, "also_in"] = pd.Series([[c for c in a if c != f.region[:2]] for a in df.loc[hit, "also_in"]],
                                               index=df.index[hit])
            moved.append((df.loc[hit, "name"].iat[0], old_country, f.region + " (hand fix)"))
    df["province"] = df["region_name"]
    print(f"  regions moved to Wikidata's: {len(moved)}; e.g. " + "; ".join(f"{n} {a}->{b}" for n, a, b in moved[:12]))
    return df


def main():
    global RUN, LANGS
    ap = argparse.ArgumentParser()
    ap.add_argument("--countries", nargs="*", default=list(NORTH_AMERICA))
    codes = [COUNTRIES[c.upper()].code for c in ap.parse_args().countries]
    if set(codes) & set(NORTH_AMERICA) and set(codes) - set(NORTH_AMERICA):
        raise SystemExit("run North America and the rest of the world separately")
    RUN = [COUNTRIES[c] for c in codes]
    LANGS = sorted({l for c in RUN for l in c.langs})
    world = codes[0] not in NORTH_AMERICA
    WORLD_RUN[0] = world
    cols = ["qid", "name", "name_en", "name_local", "kind", "sitelinks", "enwiki", "lwiki", "local_lang",
            "lat", "lon", "country", "region", "region_name", "province", "also_in"]
    n = nature()
    nk = n[n["country"].notna() & (n["enwiki"].notna() | n["lwiki"].notna())]
    report("Nature", n, nk)
    print("  by kind:", nk["kind"].value_counts().head(12).to_dict())

    b = built()
    b = b[~b["qid"].isin(nk["qid"])]  # a national park that is also a structure stays a nature card
    has = b["country"].notna() & (b["enwiki"].notna() | b["lwiki"].notna())
    bk = b[has & b["excluded"].isna()]
    excl = b[has & b["excluded"].notna()]
    report("Built", b[has | b["country"].isna()], bk)
    print("  excluded by reason:", excl["excluded"].str.split(":").str[0].value_counts().to_dict())
    excl[["qid", "name", "country", "sitelinks", "excluded"]].sort_values("sitelinks", ascending=False).to_csv(
        ROOT / "data" / "interim" / (f"structures_excluded_{codes[0]}.csv" if world else "structures_excluded.csv"),
        index=False, encoding="utf-8")

    # Only the countries of this run: items whose point is in another country wait for that country's run.
    nk, bk = nk[nk["country"].isin(codes)], bk[bk["country"].isin(codes)]
    if world:
        # Never a second card for a North America landmark: its run homed items with North America's borders only
        # (2026-12-03: Navassa Island items went to Haiti then, and now fall inside the US Minor Outlying Islands).
        na = set()
        for c in NORTH_AMERICA:
            for f in ("landmarks.parquet", "structures.parquet"):
                p = interim(c) / f
                if p.exists():
                    na |= set(pd.read_parquet(p, columns=["qid"])["qid"])
        dup = nk["qid"].isin(na).sum() + bk["qid"].isin(na).sum()
        nk, bk = nk[~nk["qid"].isin(na)], bk[~bk["qid"].isin(na)]
        print(f"  already North America cards, skipped: {dup}")
    nk, bk = fix_regions(nk), fix_regions(bk)
    for code in codes:
        d = interim(code)
        for df, fname, extra in ((nk, "landmarks.parquet", ["elevation_m"]), (bk, "structures.parquet", ["classes"])):
            part = df[df["country"] == code][cols + extra].reset_index(drop=True)
            gpd.GeoDataFrame(part, geometry=gpd.points_from_xy(part["lon"], part["lat"]), crs="EPSG:4326").to_parquet(d / fname)

    border = pd.concat([nk, bk])
    border = border[border["also_in"].str.len() > 0].nlargest(20, "sitelinks")
    print("\nBest-known border landmarks:", "; ".join(f"{r.name} ({r.region}, also {'/'.join(r.also_in)})"
                                                     for r in border.itertuples()))
    print("Wrote data/interim/<CC>/landmarks.parquet and structures.parquet for", len(codes), "countries")


if __name__ == "__main__":
    main()
