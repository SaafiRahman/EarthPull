"""Which country and region (ISO 3166-2, e.g. CA-ON, US-TX) each card's point is in.

Uses Natural Earth admin-1 states and provinces (1:10m, public domain) for every country in countries.py,
so it works anywhere; it replaced Statistics Canada boundaries on 2026-11-24.

A point inside a region gets that region. A point just outside every region (a bay, an island too small for
the map, the middle of a big lake) gets the nearest region within MAX_KM. Anything farther is left without
a country and dropped by the caller: it is offshore, or not in any country the pipeline builds.

The country comes from the point, not from Wikidata's "country" (P17): Puerto Rico items often say United
States, and border lakes list both Canada and the US. This also catches wrong-country cards (the
Adirondacks were tagged Quebec) and decides cross-border landmarks by where their point is.
"""
from functools import lru_cache
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import box

from countries import COUNTRIES, EXTRA_NE

ROOT = Path(__file__).parent
ADMIN1 = ROOT / "data" / "raw" / "naturalearth" / "ne_10m_admin_1_states_provinces.zip"
MAX_KM = 100  # the centre of Lake Superior is ~80 km from shore
# Distances were measured in North America Albers (ESRI:102008) until 2026-12-03; it is meaningless far from North
# America, so distances now use an azimuthal equidistant projection centred near the points (local_crs).
CELL_DEG = 10  # nearest-region lookups are done per cell of this many degrees, each with its own projection


def local_crs(lat: float, lon: float) -> str:
    """Azimuthal equidistant projection centred on (lat, lon), in metres: true distances from the centre, and
    within ~1% for anything a few hundred km away."""
    return f"+proj=aeqd +lat_0={lat:.4f} +lon_0={lon:.4f} +datum=WGS84 +units=m +no_defs"


def near_box(lat: float, lon: float, km: float):
    """A lat/lon box reaching at least km from the point in every direction."""
    dlat = km / 110.0 + 0.05
    dlon = min(km / (111.3 * max(np.cos(np.radians(lat)), 0.02)) + 0.05, 180)
    return box(lon - dlon, max(lat - dlat, -90), lon + dlon, min(lat + dlat, 90))


def distance_km(lat: float, lon: float, geoms: gpd.GeoSeries, km: float) -> pd.Series:
    """Distance in km from one point to each geometry (EPSG:4326), for geometries within about km of it;
    farther ones come back as infinity. Geometries are clipped near the point before projecting, so this stays
    quick for big countries."""
    near = geoms[geoms.intersects(near_box(lat, lon, km))]
    out = pd.Series(np.inf, index=geoms.index)
    if len(near):
        clipped = near.clip(near_box(lat, lon, km)).to_crs(local_crs(lat, lon))
        out.loc[clipped.index] = clipped.distance(gpd.points_from_xy([0], [0])[0]) / 1000
    return out


@lru_cache(maxsize=1)
def admin1() -> gpd.GeoDataFrame:
    """Regions of every country in countries.py: country, region (ISO 3166-2), region_name, geometry.
    Each Natural Earth region belongs to one country: codes another country claims (Reunion's FR-RE, Svalbard's
    NO-21, the BQ islands under NL) are taken out of the country whose iso_a2 they carry."""
    a = gpd.read_file(f"zip://{ADMIN1.as_posix()}")
    claimed = {n for c in COUNTRIES.values() for n in c.ne}
    parts = []
    for c in COUNTRIES.values():
        g = (a[a["iso_3166_2"].isin(c.ne)] if c.ne else
             a[((a["iso_a2"] == c.code) & ~a["iso_3166_2"].isin(claimed)) | a["iso_3166_2"].isin(EXTRA_NE.get(c.code, ()))])
        parts.append(g.assign(country=c.code))
    r = pd.concat(parts, ignore_index=True)
    r = r.assign(region=r["iso_3166_2"], region_name=r["name_en"].fillna(r["name"]), gn=r["gn_a1_code"])
    # Natural Earth gives places with no ISO 3166-2 subdivision a placeholder ("TC-X03~", "AI-X00"): those
    # become one region for the whole country, named after it (code "TC", "Turks and Caicos Islands").
    ph = r["region"].isna() | r["region"].str.contains(r"~|-X\d", regex=True)
    r.loc[ph, "region"] = r.loc[ph, "country"]
    r.loc[ph, "region_name"] = r.loc[ph, "country"].map(lambda c: COUNTRIES[c].name)
    r["geometry"] = r.geometry.make_valid()
    return gpd.GeoDataFrame(r[["country", "region", "region_name", "gn", "geometry"]], crs=a.crs)


def from_geonames(country_code: pd.Series, admin1_code: pd.Series) -> pd.DataFrame:
    """region and region_name from a GeoNames admin1 code ("CA" + "08" -> CA-ON Ontario). Towns use this
    instead of their point: Natural Earth borders are too coarse for towns right on a provincial border
    (it put Pointe-à-la-Croix, Quebec, in New Brunswick). Codes it doesn't know come back empty."""
    m = admin1().drop_duplicates("gn").set_index("gn")[["region", "region_name"]]
    return m.reindex(country_code + "." + admin1_code).set_axis(country_code.index)


def assign(lat: pd.Series, lon: pd.Series) -> pd.DataFrame:
    """country, region, region_name and how it was found ("inside", "nearest", or None) for each point."""
    pts = gpd.GeoDataFrame(index=lat.index, geometry=gpd.points_from_xy(lon, lat), crs="EPSG:4326")
    reg = admin1()
    j = gpd.sjoin(pts, reg, how="left", predicate="within")
    j = j[~j.index.duplicated(keep="first")]
    out = j[["country", "region", "region_name"]].copy()
    out["how"] = out["region"].notna().map({True: "inside", False: None})
    miss = out["region"].isna()
    if miss.any():
        # Per CELL_DEG cell, in a projection centred on the cell, against the regions near it.
        m = pts.loc[miss]
        cell = (np.floor(lat[miss] / CELL_DEG).astype(int).astype(str) + ","
                + np.floor(lon[miss] / CELL_DEG).astype(int).astype(str))
        for _, idx in m.groupby(cell).groups.items():
            p = m.loc[idx]
            x0, y0, x1, y1 = p.total_bounds
            clat, clon = (y0 + y1) / 2, (x0 + x1) / 2
            area = near_box(y0, x0, MAX_KM).union(near_box(y1, x1, MAX_KM))
            r = reg[reg.intersects(area.envelope)]
            if not len(r):
                continue
            crs = local_crs(clat, clon)
            r = r.assign(geometry=r.geometry.clip(area.envelope)).to_crs(crs)
            near = gpd.sjoin_nearest(p.to_crs(crs), r, how="left", max_distance=MAX_KM * 1000, distance_col="km")
            near = near[~near.index.duplicated(keep="first")].dropna(subset=["region"])
            out.loc[near.index, ["country", "region", "region_name"]] = near[["country", "region", "region_name"]].to_numpy()
            out.loc[near.index, "how"] = "nearest"
    return out
