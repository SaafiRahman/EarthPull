"""Keep every request to Wikimedia's APIs under its rate limit (World Data Run, 2026-12-03).

Wikimedia's 2026 limits (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits): a bot with a proper
User-Agent may make 200 requests a minute across all its sites together (Wikidata and Wikipedia APIs, REST,
page views), with no more than 3 at once. The North America steps each had their own thread pools (page views ran
10 workers) and simply retried on 429; at world scale, with several countries at once, that burns the budget and
makes steps give up. So every request to a Wikimedia host goes through one pacing gate, shared by all the step
processes of the machine through a small locked file (data/raw/wmthrottle_state.json):

  PTP_RATE         set by run.py for world runs; unset = no pacing (North America runs)
  PTP_TOTAL_RATE   API requests a minute for the whole machine (default 180)
  PTP_PHOTO_TOTAL  photo files a minute for the whole machine (default 300; the 2 lanes are the real limit)
  PTP_LANES        API requests in flight at once per process (default 3)
  PTP_PHOTO_LANES  photo downloads in flight at once for the whole machine (default 2, the Robot policy's limit)

Media rules (https://wikitech.wikimedia.org/wiki/Robot_policy, "Media API rules", read 2026-12-05): "Always keep a
total concurrency of at most 2, and limit your total download speed to 25 Mbps"; only standard thumbnail sizes.
Until 2026-12-05 the photo steps had up to 12 downloads in flight (3 countries x 4 threads), which is the likely
cause of the 429s below. Every 429 is now logged in data/logs/wmthrottle_429.log.

Photo files (upload.wikimedia.org, thumb.wikimedia.org) have their own budget: the API limit page covers API calls
only. Tested 2026-12-04 on top of the running world run: 1,500 photo thumbnails at 300 a minute for 5 minutes, 94%
cache misses, all 200, no 429; with the run's own photos ~480 a minute in all, hence 450 (developer's go). Held
for hours at 450 (2026-12-05, three countries downloading at once) photos drew 429s (Retry-After 11 s) and settled
at ~300 a minute anyway. By 06:00 three countries downloading for hours got only ~135 a minute in all, with 15% of
even a gentle probe answered 429: the short tests had used up a burst allowance, and the sustained limit for
thumbnails is nearer 150-200 a minute. At 180, two countries still got only ~100 a minute and a probe still saw 15% 429s (06:15): after hours at
450 Wikimedia seems to hold us to less, although yesterday 3 x 60 a minute ran without 429s. Default 120; try
raising it again (PTP_PHOTO_TOTAL) once photos have run clean for a while. 12:40: with the Robot policy's 2 lanes
enforced, back to 300 a minute as a cap, watching data/logs/wmthrottle_429.log. Until
2026-12-05 each country had a fixed share (180 or 450 / --jobs), which left most of the budget idle.

Installed by countries.py, which every step imports. query.wikidata.org (its own limits), QLever, the dump mirror
and AWS are not paced here.
"""
import json
import msvcrt
import os
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

HOSTS = ("wikipedia.org", "www.wikidata.org", "commons.wikimedia.org", "wikimedia.org", "upload.wikimedia.org",
         "meta.wikimedia.org")
SKIP = ("query.wikidata.org", "dumps.wikimedia.org")
# Commons serves thumbnails from thumb.wikimedia.org now (the imageinfo thumburl), originals from upload.wikimedia.org.
# 2026-12-04: matching upload only left every thumbnail on the API budget, so the photo budget never applied.
PHOTOS = ("upload.wikimedia.org", "thumb.wikimedia.org")
# One budget for the whole machine, shared by every step process through a small locked file (2026-12-05): a fixed
# share per country left most of it idle, e.g. Germany downloading photos at 150 a minute while nothing else did.
TOTAL = {"api": float(os.environ.get("PTP_TOTAL_RATE") or 180), "photo": float(os.environ.get("PTP_PHOTO_TOTAL") or 300),
         # Small originals come unscaled from upload.wikimedia.org (~11% of photos), which refused about one request
         # every 3-4 minutes at ~30 a minute (2026-12-05 13:00) while thumb.wikimedia.org refused none: own pace.
         "upload": float(os.environ.get("PTP_UPLOAD_TOTAL") or 20)}
STATE = Path(os.environ.get("PTP_THROTTLE_FILE") or Path(__file__).parent / "data" / "raw" / "wmthrottle_state.json")
_lock = threading.Lock()
_lanes = {"api": threading.BoundedSemaphore(int(os.environ.get("PTP_LANES", "3"))),
          "photo": threading.BoundedSemaphore(6)}


SLOTS = [STATE.with_name(f"wmthrottle_photo_slot{i}.lock") for i in range(int(os.environ.get("PTP_PHOTO_LANES") or 2))]
LOG429 = Path(__file__).parent / "data" / "logs" / "wmthrottle_429.log"


def _photo_slot():
    """Hold one of the machine's photo slots (a locked byte in a small file) for the length of one download."""
    STATE.parent.mkdir(parents=True, exist_ok=True)
    while True:
        for path in SLOTS:
            f = open(path, "a+b")
            try:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                return f
            except OSError:
                f.close()
        time.sleep(0.02)


def _free(f):
    f.seek(0)
    msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
    f.close()


def _reserve(kind: str, gap: float, pause: float = 0.0) -> float:
    """Take the next free slot of this kind for all processes; returns how long to wait for it. pause > 0: push
    every process's next slot of this kind back by pause seconds (after a 429)."""
    with _lock:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        with open(STATE, "a+b") as f:
            for _ in range(600):  # another process holds the lock for a millisecond at a time
                try:
                    f.seek(0)
                    msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    time.sleep(0.01)
            try:
                f.seek(0)
                try:
                    st = json.loads(f.read() or b"{}")
                except ValueError:
                    st = {}
                now = time.time()
                if pause:
                    st[kind], wait = max(st.get(kind, 0.0), now + pause), 0.0
                else:
                    slot = max(now, st.get(kind, 0.0))
                    st[kind], wait = slot + gap, slot - now
                f.seek(0)
                f.truncate()
                f.write(json.dumps(st).encode())
                f.flush()
            finally:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
    return wait


def _paced(host: str) -> bool:
    return not host.endswith(SKIP) and host.endswith(HOSTS)


def install():
    if float(os.environ.get("PTP_RATE") or 0) <= 0 or getattr(requests.Session, "_ptp_paced", False):
        return  # no PTP_RATE: not a world run (North America runs are not paced)
    gaps = {k: 60.0 / v for k, v in TOTAL.items()}
    original = requests.Session.request

    def request(self, method, url, *a, **kw):
        host = urlparse(url).hostname or ""
        if not _paced(host):
            return original(self, method, url, *a, **kw)
        kind = ("upload" if host == "upload.wikimedia.org" else "photo") if host in PHOTOS else "api"
        wait = _reserve(kind, gaps[kind])
        if wait > 0:
            time.sleep(wait)
        if kind in ("photo", "upload"):  # both share the machine's 2 media slots
            slot = _photo_slot()
            try:
                r = original(self, method, url, *a, **kw)
            finally:
                _free(slot)
        else:
            with _lanes[kind]:
                r = original(self, method, url, *a, **kw)
        if r.status_code == 429:
            try:
                with open(LOG429, "a", encoding="utf-8") as f:
                    f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {kind} {host} retry-after={r.headers.get('Retry-After')}\n")
            except OSError:
                pass
            # over the limit anyway: every process waits before its next request of this kind
            _reserve(kind, 0, pause=min(300, float(r.headers.get("Retry-After") or 0) or 30))
        return r

    requests.Session.request = request
    requests.Session._ptp_paced = True
