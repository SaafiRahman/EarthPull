"""Zip the finished card pool (pipeline/data/export/) into backups/card-pool-YYYY-MM-DD.zip.

The live game only needs these files, and pipeline/data/ is not in git, so this zip is what to keep somewhere safe
(a cloud drive or an external disk) in case this PC is lost. Decided 2026-11-28 instead of a clean-machine test.
Photos and mini-maps are already compressed, so they are stored as they are; JSON is compressed.

    pipeline/.venv/Scripts/python pipeline/backup_export.py
"""
import datetime
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "pipeline" / "data" / "export"
OUT = ROOT / "backups" / f"card-pool-{datetime.date.today().isoformat()}.zip"
STORED = {".webp", ".png", ".jpg", ".jpeg"}


def main() -> None:
    OUT.parent.mkdir(exist_ok=True)
    files = sorted(p for p in SRC.rglob("*") if p.is_file())
    with zipfile.ZipFile(OUT, "w", allowZip64=True) as z:
        for i, p in enumerate(files, 1):
            kind = zipfile.ZIP_STORED if p.suffix.lower() in STORED else zipfile.ZIP_DEFLATED
            z.write(p, Path("export") / p.relative_to(SRC), compress_type=kind)
            if i % 10000 == 0:
                print(f"{i:,} / {len(files):,}", flush=True)
    # Check the zip reads back and holds every file
    with zipfile.ZipFile(OUT) as z:
        bad = z.testzip()
        count = len(z.namelist())
    print(f"{OUT}: {count:,} files, {OUT.stat().st_size / 1073741824:.2f} GB, "
          f"{'all files check out' if bad is None and count == len(files) else f'PROBLEM: first bad file {bad}, {count} of {len(files)}'}")


if __name__ == "__main__":
    main()
