"""Tile screencast frames at given seconds into one image, for checking an animation at a glance.

    python scripts/contact-sheet.py <frames dir> <out.png> <t1> <t2> ... [--cols 3] [--width 640]
"""
import glob
import os
import sys

import cv2
import numpy as np

args = sys.argv[1:]
cols, width = 3, 640
if "--cols" in args:
    i = args.index("--cols"); cols = int(args[i + 1]); del args[i:i + 2]
if "--width" in args:
    i = args.index("--width"); width = int(args[i + 1]); del args[i:i + 2]
src, out, times = args[0], args[1], [float(t) for t in args[2:]]
files = sorted(glob.glob(os.path.join(src, "*.jpg")))
stamps = [float(os.path.basename(f).split("_")[1][:-4]) for f in files]
t0 = stamps[0]
tiles = []
for t in times:
    i = max([k for k, s in enumerate(stamps) if s - t0 <= t] or [0])
    img = cv2.imread(files[i])
    img = cv2.resize(img, (width, int(img.shape[0] * width / img.shape[1])))
    cv2.putText(img, f"{t:.1f}s", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 4)
    cv2.putText(img, f"{t:.1f}s", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 255), 2)
    tiles.append(img)
while len(tiles) % cols:
    tiles.append(np.zeros_like(tiles[0]))
rows = [np.hstack(tiles[r:r + cols]) for r in range(0, len(tiles), cols)]
cv2.imwrite(out, np.vstack(rows))
print(out)
