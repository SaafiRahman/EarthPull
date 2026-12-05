"""Step 5: rarity tier for every candidate of one country.

Rarity comes from fame (median month x 12, step 4) ranked within each type of the country, because towns, natural
and built landmarks get very different view counts (median towns 6.1k, built 2.3k, natural 0.3k).
Then floors from the roadmap and the developer:
  - the national capital is at least Legendary ("Capitals" in the roadmap's Legendary row)
  - provincial and territorial capitals are at least Epic
  - national parks are at least Epic (roadmap's Epic row)
  - built landmarks are at least Rare and get wider top tiers (developer: structures are high rarity)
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
from pathlib import Path

import geopandas as gpd
import pandas as pd

from countries import get, interim

ROOT = Path(__file__).parent
INTERIM = ROOT / "data" / "interim"
TIERS = ["Common", "Rare", "Epic", "Legendary", "Mythic"]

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
