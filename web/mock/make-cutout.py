"""Cut the subject out of a card photo for the Breakout version (mock): removes a clear sky by colour, keeping only
sky connected to the top edge, with a soft edge. Writes a transparent PNG.

    python web/mock/make-cutout.py <photo.webp> <out.png>

Mock only. The real pipeline would make Breakout cutouts ahead of time with a background-removal model, checked by
hand (Breakout is a rare version, so there are few).
"""
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

src, out = sys.argv[1], sys.argv[2]
img = Image.open(src).convert("RGB")
a = np.asarray(img).astype(np.int16)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
# sky: clearly blue, and brighter blue than red
sky = (b > 110) & (b > r + 45) & (b > g + 15)
# keep only sky regions that touch the top edge (blue shadows on rock stay)
lab, n = ndimage.label(sky)
top = set(np.unique(lab[0, :])) - {0}
sky = np.isin(lab, list(top))
sky = ndimage.binary_opening(sky, iterations=1)
sky = ndimage.binary_fill_holes(sky)
alpha = Image.fromarray(((~sky) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
rgba = img.copy()
rgba.putalpha(alpha)
rgba.save(out)
print(out, img.size, f"sky {sky.mean():.0%}")
