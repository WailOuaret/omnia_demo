"""A15: measure actual local API latencies (p50/p95) and backend memory for small and large datasets.

Talks to a running ICDE backend over HTTP (default http://127.0.0.1:8011). Reports what was measured on this
machine only; these are not production latencies. Writes icde_evidence/performance.json.

Usage: python scripts/measure_icde_performance.py [--base URL] [--reps 20]
"""
from __future__ import annotations

import argparse
import json
import platform
import statistics
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "/api/icde/v1"
DATASETS = ["WD-singer", "CoDEx-M", "FB15K-237", "CoDEx-L"]


def call(base: str, path: str, body=None, timeout=600):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + API + path, data=data, headers={"Content-Type": "application/json"}, method="POST" if body is not None else "GET")
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        out = json.loads(r.read().decode())
    return out, (time.perf_counter() - t0) * 1000.0


def pct(xs, q):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return round(xs[lo] + (xs[hi] - xs[lo]) * (k - lo), 2)


def summary(xs):
    return {"n": len(xs), "p50_ms": pct(xs, 0.5), "p95_ms": pct(xs, 0.95), "max_ms": round(max(xs), 2) if xs else None}


def wait_job(base, jid, timeout=900):
    t0 = time.time()
    while time.time() - t0 < timeout:
        j, _ = call(base, f"/jobs/{jid}")
        if j["state"] not in ("queued", "running"):
            return j
        time.sleep(0.2)
    raise TimeoutError(jid)


def backend_rss_mb(port: int):
    try:
        import psutil
    except ImportError:
        return None
    for c in psutil.net_connections(kind="tcp"):
        if c.laddr and c.laddr.port == port and c.status == "LISTEN" and c.pid:
            return round(psutil.Process(c.pid).memory_info().rss / 1e6, 1)
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8011")
    ap.add_argument("--reps", type=int, default=20)
    a = ap.parse_args()
    port = int(a.base.rsplit(":", 1)[1])
    res = {
        "conditions": {
            "machine": platform.platform(),
            "python": platform.python_version(),
            "processor": platform.processor(),
            "backend": a.base,
            "reps": a.reps,
            "note": "local single-user measurements on this machine; first call per dataset includes loading and integrity verification",
        },
        "rss_mb_start": backend_rss_mb(port),
        "datasets": {},
    }
    for ds in DATASETS:
        r = {}
        _, cold = call(a.base, f"/datasets/{ds}")
        r["first_load_ms"] = round(cold, 1)
        sugg, _ = call(a.base, f"/datasets/{ds}/suggestions?limit=20")
        seeds = [x["id"] for x in sugg["items"]][: a.reps] or []
        ents, _ = call(a.base, f"/datasets/{ds}/entities?q=&limit=50")
        hubs = [x["id"] for x in ents["items"]]
        # entity search (typed prefixes)
        qs = [s[:3] for s in seeds] + ["a", "the", "Q1", "mus"]
        t = []
        for q in qs[: a.reps]:
            _, ms = call(a.base, f"/datasets/{ds}/entities?q={urllib.request.quote(q)}&limit=20")
            t.append(ms)
        r["entity_search"] = summary(t)
        # neighbourhoods at default caps
        for hops in (1, 2):
            t = []
            for s in (seeds + hubs)[: a.reps]:
                _, ms = call(a.base, f"/datasets/{ds}/neighborhood", {"seeds": [s], "hops": hops})
                t.append(ms)
            r[f"neighbourhood_{hops}hop_default_caps"] = summary(t)
        # prepared replay for a seed scope
        t = []
        for s in seeds[: a.reps]:
            _, ms = call(a.base, f"/datasets/{ds}/candidates/replay", {"entities": [s], "policy": "head", "limit": 500})
            t.append(ms)
        r["prepared_replay"] = summary(t)
        # live scoped runs (new parameters each time so no dedupe): first includes the global rule index
        t, first = [], None
        for i, s in enumerate(seeds[: min(a.reps, 8)]):
            t0 = time.perf_counter()
            j, _ = call(a.base, f"/datasets/{ds}/candidates/live", {"entities": [s], "policy": "head"})
            done = wait_job(a.base, j["id"])
            ms = (time.perf_counter() - t0) * 1000.0
            if done["state"] != "succeeded":
                r["live_error"] = done.get("error") or done["state"]
                break
            if i == 0:
                first = ms
            else:
                t.append(ms)
        r["live_scoped_first_ms"] = round(first, 1) if first else None
        r["live_scoped_warm"] = summary(t)
        res["datasets"][ds] = r
        print(ds, json.dumps(r))
    res["rss_mb_end"] = backend_rss_mb(port)
    out = ROOT / "icde_evidence" / "performance.json"
    out.write_text(json.dumps(res, indent=2), encoding="utf-8")
    print("rss start/end MB:", res["rss_mb_start"], res["rss_mb_end"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
