"""Download Wikimedia's monthly page-view dump files for the fame window (pageviews.py START..END).

One file per month with every article's views by real users (`pageviews-YYYYMM-user.bz2`, 4-5.5 GB each, ~60 GB
for 12 months), from https://dumps.wikimedia.org/other/pageview_complete/monthly/. Bulk Data Plan step 1
(vault/Bulk Data Plan.md): 12 downloads instead of one API call per article. pageview_dumps.py reads them.

Two downloads at a time (dumps.wikimedia.org asks for no more than a few connections), resumed with HTTP ranges,
so a dropped connection or a stopped run picks up where it was. A finished file is checked against the server's size.

    python pipeline/download_pageview_dumps.py
Output: data/raw/pageview_dumps/pageviews-YYYYMM-user.bz2
"""
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

from pageviews import MONTHS, UA

ROOT = Path(__file__).parent
OUT = ROOT / "data" / "raw" / "pageview_dumps"
# dumps.wikimedia.org gave ~0.2 MB/s per connection (2026-12-03: ~40 h for the year); the Academic Computer Club
# Umea mirror, one of Wikimedia's listed mirrors, gave ~4 MB/s. Wikimedia itself is the fallback.
MIRRORS = ["https://ftp.acc.umu.se/mirror/wikimedia.org", "https://dumps.wikimedia.org"]
PATH = "/other/pageview_complete/monthly/{y}/{y}-{m}/pageviews-{y}{m}-user.bz2"


def fetch(month: str) -> str:
    rel = PATH.format(y=month[:4], m=month[4:])
    path = OUT / rel.rsplit("/", 1)[1]
    part = path.with_suffix(".bz2.part")
    for attempt in range(30):
        url = MIRRORS[0 if attempt < 20 else 1] + rel
        try:
            size = int(requests.head(url, headers=UA, timeout=60).headers["Content-Length"])
            if path.exists() and path.stat().st_size == size:
                return f"{path.name}: done"
            have = part.stat().st_size if part.exists() else 0
            if have < size:
                with requests.get(url, headers={**UA, "Range": f"bytes={have}-"}, stream=True, timeout=120) as r:
                    r.raise_for_status()
                    with open(part, "ab") as f:
                        for chunk in r.iter_content(4 << 20):
                            f.write(chunk)
            if part.stat().st_size == size:
                part.rename(path)
                print(f"{path.name}: {size / 1e9:.2f} GB", flush=True)
                return f"{path.name}: done"
        except (requests.RequestException, KeyError) as e:
            print(f"{path.name}: {type(e).__name__}, retry {attempt + 1} in 60 s", flush=True)
            time.sleep(60)
    return f"{path.name}: FAILED"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(2) as pool:
        for res in pool.map(fetch, MONTHS):
            print(res, flush=True)


if __name__ == "__main__":
    main()
