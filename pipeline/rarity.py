"""Step 5: rarity tier for every candidate of one country.

Rarity comes from fame (median month x 12, step 4) ranked within each type of the country, because towns, natural
and built landmarks get very different view counts (median towns 6.1k, built 2.3k, natural 0.3k).
Then floors from the roadmap and the developer:
  - the national capital is at least Legendary ("Capitals" in the roadmap's Legendary row)
  - provincial and territorial capitals are at least Epic
  - national parks are at least Epic (roadmap's Epic row)
  - built landmarks are at least Rare and get wider top tiers (developer: structures are high rarity)
Lake trim (developer, 2026-12-05): Sweden and Finland have tens of thousands of lakes whose only article is a
bot-written stub on their own Wikipedia (Sweden 57,655 lakes, 99.7% Swedish-only; Finland 12,919), almost all with
no photo and next to no readers. There a lake stays only if it has 100+ views a year, an English article, or 5+ km2
of area (Wikidata P2046, from facts.py's cache); that leaves about 2,000 each, in line with Germany (2,867), Poland
(2,554) and Norway (2,152). The dropped lakes are listed in data/interim/<CC>/lakes_dropped.csv.
Mythics are hand-picked (mythics.csv), about 50 for the whole world. A country with no hand-picked Mythic gets
one anyway (developer, 2026-11-26): its most famous card that no other country shares (so Hispaniola or Navassa
Island can't be one country's Mythic).
A candidate with fame 0 stays Common unless a floor lifts it.

    python pipeline/rarity.py --country CA
Input:  data/interim/<CC>/pool_clean.parquet (step 4b), towns.parquet, pipeline/mythics.csv
Output: data/interim/<CC>/rarity.parquet
"""
import argparse
import json
from pathlib import Path

import geopandas as gpd
import pandas as pd

from countries import get, interim, raw_cache

ROOT = Path(__file__).parent
INTERIM = ROOT / "data" / "interim"
TIERS = ["Common", "Rare", "Epic", "Legendary", "Mythic"]
LAKE_TRIM = {"SE", "FI"}
LAKE_KEEP = {"fame": 100, "area_km2": 5}


def trim_lakes(df: pd.DataFrame, d: Path) -> pd.DataFrame:
    """Drop the bot-stub lakes of LAKE_TRIM countries (see the note above)."""
    path = raw_cache("facts_cache.json")
    cache = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    area = df["qid"].map(lambda q: (cache.get(f"f|{q}") or {}).get("area_km2") if isinstance(q, str) else None)
    lake = df["kind"].fillna("") == "lake"
    keep = (df["fame"] >= LAKE_KEEP["fame"]) | df["enwiki"].notna() | (area.fillna(0) >= LAKE_KEEP["area_km2"])
    drop = lake & ~keep
    df[drop][["id", "name", "fame", "lwiki"]].to_csv(d / "lakes_dropped.csv", index=False, encoding="utf-8")
    print(f"Lake trim: kept {int((lake & keep).sum()):,} of {int(lake.sum()):,} lakes "
          f"({int(area[lake].notna().sum()):,} with an area on Wikidata)")
    return df[~drop].reset_index(drop=True)

# Share of each type (by fame rank) at or above a tier. Starting values, tuned in the beta.
TOP = {
    "town": {"Legendary": 0.005, "Epic": 0.05, "Rare": 0.25},
    "nature": {"Legendary": 0.005, "Epic": 0.05, "Rare": 0.25},
    "built": {"Legendary": 0.03, "Epic": 0.20, "Rare": 1.0},
}


def tier_from_rank(pct: float, top: dict) -> str:
    for t in ("Legendary", "Epic", "Rare"):
        if pct <= top[t]:
            return t
    return "Common"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--country", required=True)
    d = interim(get(ap.parse_args().country).code)
    df = pd.read_parquet(d / "pool_clean.parquet")
    if d.name in LAKE_TRIM:
        df = trim_lakes(df, d)
    fc = gpd.read_parquet(d / "towns.parquet").set_index("geonameid")["feature_code"]
    df["feature_code"] = df["id"].str.removeprefix("gn:").map(fc).where(df["type"] == "town")

    # Rank 1 = most famous; pct = share of the type at or above this card.
    df["fame_pct"] = df.groupby("type")["fame"].rank(ascending=False, method="min", pct=True)
    df["rarity"] = [tier_from_rank(p, TOP[t]) if f > 0 or t == "built" else "Common"
                    for p, t, f in zip(df["fame_pct"], df["type"], df["fame"])]
    df["rarity_reason"] = "fame"

    def floor(mask, tier, reason):
        lift = mask & (df["rarity"].map(TIERS.index) < TIERS.index(tier))
        df.loc[lift, "rarity"] = tier
        df.loc[lift, "rarity_reason"] = reason

    floor(df["feature_code"] == "PPLC", "Legendary", "national capital")
    floor(df["feature_code"] == "PPLA", "Epic", "provincial capital")
    floor(df["kind"].fillna("").str.contains("national park"), "Epic", "national park")

    myth = pd.read_csv(ROOT / "mythics.csv", comment="#")
    hit = df["id"].isin(myth["id"])
    df.loc[hit, "rarity"], df.loc[hit, "rarity_reason"] = "Mythic", "hand-picked"
    missing = set(myth["id"]) - set(df["id"])
    if missing:
        print("Mythics not in this country:", len(missing))
    if not hit.any() and len(df):
        own = df[df["also_in"].map(len) == 0]
        top = (own if len(own) else df)["fame"].idxmax()
        df.loc[top, "rarity"], df.loc[top, "rarity_reason"] = "Mythic", "most famous in country"

    df.to_parquet(d / "rarity.parquet")

    pd.set_option("display.width", 200)
    print(f"{len(df):,} cards -> {(d / 'rarity.parquet').relative_to(ROOT).as_posix()}\n")
    print(pd.crosstab(df["type"], df["rarity"], margins=True)[[t for t in TIERS if t in set(df["rarity"])] + ["All"]])
    print("\nLifted by a floor:", df["rarity_reason"].value_counts().drop("fame").to_dict())
    for t in reversed(TIERS):
        s = df[df["rarity"] == t].sort_values("fame", ascending=False)
        if len(s) == 0:
            continue
        lst = s if len(s) <= 40 else s.sample(25, random_state=1).sort_values("fame", ascending=False)
        label = f"{t} ({len(s)})" + ("" if len(s) <= 40 else ", random 25")
        print(f"\n{label}: " + ", ".join(f"{n} [{ty[0]}] {f / 1e3:.0f}k" for n, ty, f in zip(lst["name"], lst["type"], lst["fame"])))
    edge = {f"{t} {r}": df[(df["type"] == t) & (df["rarity_reason"] == "fame") & (df["rarity"] == r)]["fame"].min()
            for t in ("town", "nature", "built") for r in ("Legendary", "Epic", "Rare")}
    print("\nLowest fame that reaches each tier:", edge)
    cand = df[df["rarity"] != "Mythic"].nlargest(15, "fame")
    print("\nMythic shortlist (most famous not yet Mythic):", ", ".join(f"{n} {f / 1e3:.0f}k" for n, f in zip(cand["name"], cand["fame"])))


if __name__ == "__main__":
    main()
