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
Stub trim (developer, 2026-12-05), every country outside North America: Europe had 330,509 cards, 56,580 of them
rivers (North America 11,415), most of them bot-written stubs in one language with no photo and no readers (Russia
53,641 cards, 28% with a photo). A natural feature or hamlet goes if it has no English article and under 100 views a
year, or, once photos are known (images.parquet, the "trim" step after photos), no photo, no English article and under
300 views. Towns, national parks and Mythics always stay. Europe: 330,509 -> about 253,000 cards, photos 70% -> 87%.
The step after photos runs this file again: it then also trims cards.parquet, so mini-maps and export skip the
dropped cards. Dropped cards are listed in data/interim/<CC>/stubs_dropped.csv. North America is left as it is
(players own its cards).
Town regions (2026-12-05): towns take their region from GeoNames' admin1 code (regions.from_geonames), which only
works where Natural Earth's regions are the same level. France's are departments and GeoNames' are the 13 regions,
whose numbers clash with department numbers: Paris (Ile-de-France, 11) was filed under FR-11, Aude, as were 99% of
French towns. Outside North America a town now keeps its GeoNames region only if its point is within TOWN_REGION_KM of
that region (a town right on a border); otherwise it takes the region its point is in.
Stray regions (2026-12-05): a few border cards were filed under a neighbour's region (Irun in FR-64, Schengen in
DE-RP, Gorizia in SI-183); they move to the nearest region of their own country. A region whose code starts with the
card's own country code stays (Ukraine's Crimean towns keep UA-43 although Natural Earth gives that region to Russia).
Mythics are hand-picked (mythics.csv), about 50 for the whole world. A country with no hand-picked Mythic gets
one anyway (developer, 2026-11-26): its most famous card that no other country shares (so Hispaniola or Navassa
Island can't be one country's Mythic). Since 2026-12-05 (developer: Mythics "don't need to be that rare now that we have
1 of 1 variants") every province or state with at least REGION_MYTHIC_MIN cards gets one too, the same way, so a local
pack's Mythic comes from the player's own province instead of across the country.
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

from countries import NORTH_AMERICA, get, interim, raw_cache

ROOT = Path(__file__).parent
INTERIM = ROOT / "data" / "interim"
TIERS = ["Common", "Rare", "Epic", "Legendary", "Mythic"]
LAKE_TRIM = {"SE", "FI"}
LAKE_KEEP = {"fame": 100, "area_km2": 5}


STUB = {"views": 100, "views_no_photo": 300}
HAMLET = r"khutor|hamlet|village|selo|settlement"


def trim_stubs(df: pd.DataFrame, d: Path) -> pd.DataFrame:
    """Drop bot-stub natural features and hamlets nobody reads (see the note above)."""
    kind = df["kind"].fillna("")
    stub = ((df["type"] == "nature") | ((df["type"] != "town") & kind.str.contains(HAMLET, case=False))) \
        & ~kind.str.contains("national park") & df["enwiki"].isna()
    myth = set(pd.read_csv(ROOT / "mythics.csv", comment="#")["id"])
    stub &= ~df["id"].isin(myth)
    drop = stub & (df["fame"] < STUB["views"])
    photos = d / "images.parquet"
    if photos.exists():  # the second pass, after photos
        img = pd.read_parquet(photos, columns=["id", "source"])
        no_photo = df["id"].isin(img.loc[img["source"] == "mini-map", "id"])
        drop |= stub & no_photo & (df["fame"] < STUB["views_no_photo"])
    df[drop][["id", "name", "kind", "fame", "lwiki"]].to_csv(d / "stubs_dropped.csv", index=False, encoding="utf-8")
    print(f"Stub trim: dropped {int(drop.sum()):,} of {len(df):,} cards"
          f" ({'with' if photos.exists() else 'before'} photos): {kind[drop].value_counts().head(5).to_dict()}")
    return df[~drop].reset_index(drop=True)


TOWN_REGION_KM = 10


def fix_town_regions(df: pd.DataFrame) -> pd.DataFrame:
    """Towns whose GeoNames region is far from their point take the region they are in (see the note above)."""
    import numpy as np
    import regions
    towns = df.index[df["type"] == "town"]
    if not len(towns):
        return df
    t = df.loc[towns]
    at = regions.assign(t["lat"], t["lon"])
    differ = at["region"].notna() & (at["region"] != t["region"]) & (at["country"] == t["country"])
    if not differ.any():
        return df
    reg = regions.admin1().drop_duplicates("region").set_index("region").geometry
    d = t[differ]
    pts = gpd.GeoSeries(gpd.points_from_xy(d["lon"], d["lat"]), index=d.index, crs="EPSG:4326").to_crs(3857)
    own = gpd.GeoSeries(d["region"].map(reg), index=d.index, crs="EPSG:4326").to_crs(3857)
    km = pts.distance(own, align=True) / 1000 * np.cos(np.radians(d["lat"]))
    move = km.fillna(np.inf) > TOWN_REGION_KM
    idx = move[move].index
    if len(idx):
        before = df.loc[idx, "region"].value_counts().head(3).to_dict()
        df.loc[idx, "region"] = at.loc[idx, "region"]
        df.loc[idx, "region_name"] = at.loc[idx, "region_name"]
        if "province" in df:
            df.loc[idx, "province"] = at.loc[idx, "region_name"]
        print(f"Town regions: {len(idx):,} of {len(towns):,} towns moved to the region they are in (were {before})")
    return df


def fix_strays(df: pd.DataFrame, cc: str) -> pd.DataFrame:
    """Cards in another country's region go to the nearest region of their own (see the note above)."""
    import numpy as np
    import regions
    reg = regions.admin1()
    mine = reg[reg["country"] == cc].drop_duplicates("region")
    if not len(mine):
        return df
    stray = ~df["region"].isin(set(mine["region"])) & ~df["region"].fillna("").str.startswith(cc + "-") \
        & (df["region"] != cc)
    if not stray.any():
        return df
    geo = mine.set_index("region").geometry.to_crs(3857)
    names = mine.set_index("region")["region_name"]
    for i in df.index[stray]:
        r = df.loc[i]
        pt = gpd.GeoSeries(gpd.points_from_xy([r["lon"]], [r["lat"]]), crs="EPSG:4326").to_crs(3857).iloc[0]
        best = geo.distance(pt).idxmin()
        df.loc[i, "region"], df.loc[i, "region_name"] = best, names[best]
        if "province" in df:
            df.loc[i, "province"] = names[best]
    print(f"Stray regions: {int(stray.sum())} cards moved to their own country's nearest region")
    return df


def sync_cards(df: pd.DataFrame, d: Path):
    """Second pass: cards.parquet (from facts) keeps only the cards left, with their new rarity."""
    path = d / "cards.parquet"
    if not path.exists():
        return
    c = pd.read_parquet(path)
    r = df.set_index("id")
    c = c[c["id"].isin(r.index)].copy()
    for col in ("fame_pct", "rarity", "rarity_reason", "region", "region_name", "province"):
        if col in c and col in r:
            c[col] = c["id"].map(r[col])
    c.reset_index(drop=True).to_parquet(path)
    print(f"cards.parquet: {len(c):,} cards")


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


# A province or state with at least this many cards gets its own Mythic (developer, 2026-12-05: "regions with 100+
# cards"; the tiny Caribbean parishes are left to their country's)
REGION_MYTHIC_MIN = 100


def most_famous_own(g: pd.DataFrame):
    """The most famous card of g that no other country shares (else the most famous of all): a Mythic pick."""
    own = g[g["also_in"].map(len) == 0]
    return (own if len(own) else g)["fame"].idxmax()


def region_mythics(df: pd.DataFrame) -> list:
    """Promote the most famous card of every big enough province or state that has no Mythic yet. Returns their index."""
    out = []
    for _, g in df.groupby("region"):
        if len(g) >= REGION_MYTHIC_MIN and not (g["rarity"] == "Mythic").any():
            top = most_famous_own(g)
            df.loc[top, "rarity"], df.loc[top, "rarity_reason"] = "Mythic", "most famous in region"
            out.append(top)
    return out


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
    if d.name not in NORTH_AMERICA:
        df = trim_stubs(df, d)
        df = fix_town_regions(df)
        df = fix_strays(df, d.name)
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
        top = most_famous_own(df)
        df.loc[top, "rarity"], df.loc[top, "rarity_reason"] = "Mythic", "most famous in country"
    region_mythics(df)

    df.to_parquet(d / "rarity.parquet")
    if d.name not in NORTH_AMERICA and (d / "images.parquet").exists():
        sync_cards(df, d)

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
