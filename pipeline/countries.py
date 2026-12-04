"""The countries the pipeline can build, and what each one needs.

Launch pool (developer, 2026-11-24): every North American country (the rows below). The rest of the world
(World Data Run, 2026-12-03) comes from world_countries.csv, written by make_world_countries.py and edited by hand;
its cards are gathered but not in the game yet.

  qid     the country's Wikidata item (P17 "country" in queries)
  local   its local Wikipedia language, used next to English for articles, page views, flavour and the
          gone-places check (None when English is the local language)
  ne      how to find its regions in Natural Earth admin-1: its ISO country code (iso_a2), or a list of
          ISO 3166-2 codes for places Natural Earth files under another country (Guadeloupe is FR-GP)
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Country:
    code: str
    name: str
    qid: str
    local: str | None
    ne: tuple[str, ...] = ()  # ISO 3166-2 codes when not found by iso_a2
    continent: str = "NA"  # GeoNames continent: NA, EU, OC, SA, AS, AF, AN
    territory: bool = False  # landmarks also asked by "located in" (see landmarks.py)

    @property
    def langs(self) -> tuple[str, ...]:
        """Wikipedias to use, English first."""
        return ("en",) if self.local in (None, "en") else ("en", self.local)


_ROWS = [
    # code, name, Wikidata item, local Wikipedia
    ("CA", "Canada", "Q16", "fr"),
    ("US", "United States", "Q30", None),
    ("MX", "Mexico", "Q96", "es"),
    # Central America
    ("BZ", "Belize", "Q242", None), ("GT", "Guatemala", "Q774", "es"), ("SV", "El Salvador", "Q792", "es"),
    ("HN", "Honduras", "Q783", "es"), ("NI", "Nicaragua", "Q811", "es"), ("CR", "Costa Rica", "Q800", "es"),
    ("PA", "Panama", "Q804", "es"),
    # Caribbean
    ("CU", "Cuba", "Q241", "es"), ("DO", "Dominican Republic", "Q786", "es"), ("PR", "Puerto Rico", "Q1183", "es"),
    ("HT", "Haiti", "Q790", "fr"), ("JM", "Jamaica", "Q766", None), ("BS", "Bahamas", "Q778", None),
    ("TT", "Trinidad and Tobago", "Q754", None), ("BB", "Barbados", "Q244", None), ("LC", "Saint Lucia", "Q760", None),
    ("VC", "Saint Vincent and the Grenadines", "Q757", None), ("GD", "Grenada", "Q769", None),
    ("AG", "Antigua and Barbuda", "Q781", None), ("DM", "Dominica", "Q784", None), ("KN", "Saint Kitts and Nevis", "Q763", None),
    ("KY", "Cayman Islands", "Q5785", None), ("TC", "Turks and Caicos Islands", "Q18221", None),
    ("VG", "British Virgin Islands", "Q25305", None), ("VI", "United States Virgin Islands", "Q11703", None),
    ("AI", "Anguilla", "Q25228", None), ("MS", "Montserrat", "Q13353", None), ("BM", "Bermuda", "Q23635", None),
    ("AW", "Aruba", "Q21203", "nl"), ("CW", "Curaçao", "Q25279", "nl"), ("SX", "Sint Maarten", "Q26273", "nl"),
    ("GP", "Guadeloupe", "Q17012", "fr"), ("MQ", "Martinique", "Q17054", "fr"), ("BL", "Saint Barthélemy", "Q25362", "fr"),
    ("MF", "Saint Martin", "Q126125", "fr"), ("PM", "Saint Pierre and Miquelon", "Q34617", "fr"),
    ("GL", "Greenland", "Q223", "da"),
]
_NE = {"GP": ("FR-GP",), "MQ": ("FR-MQ",), "BQ": ("NL-BQ1", "NL-BQ2", "NL-BQ3")}

COUNTRIES = {c: Country(c, n, q, l, _NE.get(c, ())) for c, n, q, l in _ROWS}
COUNTRIES["BQ"] = Country("BQ", "Caribbean Netherlands", "Q27561", "nl", _NE["BQ"])
NORTH_AMERICA = tuple(COUNTRIES)

# The rest of the world. Natural Earth files some places under another country's code: overseas France under FR,
# Svalbard and Bouvet Island under NO, and Cocos, Christmas Island and Somaliland as placeholders (2026-12-03).
_WORLD_NE = {"GF": ("FR-GF",), "RE": ("FR-RE",), "YT": ("FR-YT",), "SJ": ("NO-21",), "BV": ("NO-X01~",),
             "CC": ("-99-X15~",), "CX": ("-99-X14~",)}
# Extra Natural Earth regions on top of a country's own (iso_a2): GeoNames puts Somaliland's towns in Somalia and
# Baikonur in Kazakhstan, so their landmarks go there too.
EXTRA_NE = {"SO": ("-99-X11~",), "KZ": ("-99-X05~",)}


def _world():
    import csv
    from pathlib import Path
    with open(Path(__file__).parent / "world_countries.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            yield Country(r["code"], r["name"], r["qid"], r["local"] or None, _WORLD_NE.get(r["code"], ()),
                          r["continent"], r["territory"] == "1")


for _c in _world():
    COUNTRIES[_c.code] = _c
WORLD = tuple(c for c in COUNTRIES if c not in NORTH_AMERICA)
# Region groups for the World Data Run, in the brief's order (developer's defaults, 2026-12-03).
GROUPS = {"europe": "EU", "oceania": "OC", "south-america": "SA", "asia": "AS", "africa": "AF", "antarctic": "AN"}


def group(name: str) -> tuple[str, ...]:
    """Country codes for 'all' (North America, as before), 'world', or a region group name."""
    if name == "all":
        return NORTH_AMERICA
    if name == "world":
        return WORLD
    return tuple(c for c in WORLD if COUNTRIES[c].continent == GROUPS[name])


def get(code: str) -> Country:
    return COUNTRIES[code.upper()]


def interim(code: str):
    """data/interim/<CC>/, where every step reads and writes that country's tables."""
    from pathlib import Path
    d = Path(__file__).parent / "data" / "interim" / code.upper()
    d.mkdir(parents=True, exist_ok=True)
    return d


def raw_cache(name: str):
    """Where a step keeps its answer cache. North America uses data/raw/<name>, as before. World runs set
    PTP_CACHE_DIR (run.py: data/raw/cache/<CC> per country, or one per landmarks group), so each country has
    small cache files of its own and several countries can run at once without writing the same file."""
    import os
    from pathlib import Path
    raw = Path(__file__).parent / "data" / "raw"
    sub = os.environ.get("PTP_CACHE_DIR")
    d = raw / "cache" / sub if sub else raw
    d.mkdir(parents=True, exist_ok=True)
    return d / name


# Pace requests to Wikimedia's APIs (wmthrottle.py) when PTP_RATE is set: every step imports this module.
__import__("wmthrottle").install()
