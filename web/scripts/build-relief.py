"""Cut Natural Earth II shaded relief into map tiles for the zoomed-out globe (web/public/relief/{z}/{x}/{y}.webp).

The globe's world file (build-world.py) is only land, lakes and borders, which looked plain (developer, 2026-11-28).
This adds colour and texture: forests, deserts, ice and mountain shading. 512 px Web Mercator tiles, zoom 0-4 (341
files); the source image is 10,800 px wide, so zoom 4 (8,192 px) already uses all its detail and MapLibre enlarges
zoom 4 for closer views until the detailed map takes over at zoom 7.

Source: Natural Earth II with shaded relief and water, 1:50m (public domain),
https://naciscdn.org/naturalearth/50m/raster/NE2_50M_SR_W.zip, kept zipped in pipeline/data/raw/naturalearth/.
The tiles are git-ignored (rebuild with this script); at launch they go on Cloudflare R2 with the card images.

    pipeline/.venv/Scripts/python web/scripts/build-relief.py
"""
import io
import math
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None  # the source is 58 megapixels, a known file

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "pipeline" / "data" / "raw" / "naturalearth" / "NE2_50M_SR_W.zip"
OUT = ROOT / "web" / "public" / "relief"
TILE = 512
MAX_Z = 4
MAX_LAT = 85.0511287798  # Web Mercator's edge


def load() -> Image.Image:
    with zipfile.ZipFile(SRC) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".tif"))
        return Image.open(io.BytesIO(z.read(name))).convert("RGB")


def main() -> None:
    src = load()
    print(f"source {src.width} x {src.height}")
    total = 0
    for z in range(MAX_Z + 1):
        n = 2 ** z
        width = TILE * n
        # Resample the plate carree image to this zoom's width first (good filtering), then remap rows to Mercator
        eq = np.asarray(src.resize((width, width // 2), Image.LANCZOS))
        h = eq.shape[0]
        # Mercator row -> latitude -> row in the plate carree image
        y = (np.arange(width) + 0.5) / width
        lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y))))
        rows = np.clip(((90 - lat) / 180 * h).astype(int), 0, h - 1)
        merc = eq[rows]  # width x width x 3
        for ty in range(n):
            for tx in range(n):
                tile = merc[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]
                d = OUT / str(z) / str(tx)
                d.mkdir(parents=True, exist_ok=True)
                Image.fromarray(tile).save(d / f"{ty}.webp", "WEBP", quality=80, method=6)
                total += 1
        size = sum(f.stat().st_size for f in (OUT / str(z)).rglob("*.webp"))
        print(f"zoom {z}: {n * n} tiles, {size / 1048576:.1f} MB")
    print(f"{total} tiles in {OUT}")


if __name__ == "__main__":
    main()
