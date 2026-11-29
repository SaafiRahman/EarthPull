"""Simplified state/province shapes for the map-display mock-ups (mock/regions.json), keyed by the cards' region codes
(ISO 3166-2, e.g. US-SD). Mock only; the real build would make this in scripts/build-world.py.

    pipeline/.venv/Scripts/python.exe web/mock/build-mock-regions.py
"""
import json
import pathlib

import geopandas as gpd

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "pipeline/data/raw/naturalearth/ne_10m_admin_1_states_provinces.zip"
INDEX = ROOT / "web/public/data/index.json"
OUT = pathlib.Path(__file__).with_name("regions.json")

codes = set(json.loads(INDEX.read_text(encoding="utf-8"))["regions"].keys())
g = gpd.read_file(f"zip://{SRC}")[["iso_3166_2", "geometry"]]
g = g[g["iso_3166_2"].isin(codes)].copy()
g["geometry"] = g.geometry.simplify(0.04, preserve_topology=True)
g = g.rename(columns={"iso_3166_2": "code"})
OUT.write_text(g.to_json(drop_id=True), encoding="utf-8")
print(f"{len(g)} of {len(codes)} regions -> {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)")
