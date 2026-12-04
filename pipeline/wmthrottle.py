"""Keep every request to Wikimedia's APIs under its rate limit (World Data Run, 2026-12-03).

Wikimedia's 2026 limits (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits): a bot with a proper
User-Agent may make 200 requests a minute across all its sites together (Wikidata and Wikipedia APIs, REST,
page views), with no more than 3 at once. The North America steps each had their own thread pools (page views ran
10 workers) and simply retried on 429; at world scale, with several countries at once, that burns the budget and
makes steps give up. So every request to a Wikimedia host goes through one pacing gate per process:

  PTP_RATE   requests a minute for this process (run.py sets 180 / --jobs for world runs); unset = no pacing
  PTP_LANES  requests in flight at once for this process (default 3)

Installed by countries.py, which every step imports. query.wikidata.org (its own limits), QLever, the dump mirror
and AWS are not paced here.
"""
import os
import threading
import time
from urllib.parse import urlparse

import requests

HOSTS = ("wikipedia.org", "www.wikidata.org", "commons.wikimedia.org", "wikimedia.org", "upload.wikimedia.org",
         "meta.wikimedia.org")
SKIP = ("query.wikidata.org", "dumps.wikimedia.org")
_lock = threading.Lock()
_next = [0.0]
_lanes = threading.BoundedSemaphore(int(os.environ.get("PTP_LANES", "3")))


def _paced(host: str) -> bool:
    return not host.endswith(SKIP) and host.endswith(HOSTS)


def install():
    rate = float(os.environ.get("PTP_RATE") or 0)
    if rate <= 0 or getattr(requests.Session, "_ptp_paced", False):
        return
    gap = 60.0 / rate
    original = requests.Session.request

    def request(self, method, url, *a, **kw):
        if not _paced(urlparse(url).hostname or ""):
            return original(self, method, url, *a, **kw)
        with _lock:
            now = time.monotonic()
            wait = _next[0] - now
            _next[0] = max(now, _next[0]) + gap
        if wait > 0:
            time.sleep(wait)
        with _lanes:
            r = original(self, method, url, *a, **kw)
        if r.status_code == 429:  # over the limit anyway: everyone in this process waits
            pause = min(300, float(r.headers.get("Retry-After") or 0) or 30)
            with _lock:
                _next[0] = max(_next[0], time.monotonic() + pause)
        return r

    requests.Session.request = request
    requests.Session._ptp_paced = True
