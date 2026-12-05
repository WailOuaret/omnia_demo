"""A15 (V3): local latencies of the archive-only service, measured on this machine (not production numbers).

Starts a fresh service on a spare port (cold start, first dataset loads included), then measures p50/p95 over
n >= 20 requests per operation for small and large datasets, and the service memory (RSS).

  python scripts/measure_icde_archive_performance.py [--port 8019] [--reps 20]
"""
from __future__ import annotations

import argparse
import json
import platform
import statistics
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "/api/icde/archive/v1"
DATASETS = ["WD-singer", "CoDEx-M", "FB15K-237", "CoDEx-L"]


def call(base, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + API + path, data=data, headers={"Content-Type": "application/json"}, method="POST" if body is not None else "GET")
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=300) as r:
        out = json.loads(r.read().decode())
    return out, (time.perf_counter() - t0) * 1000


def pct(xs, q):
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return round(xs[lo] + (xs[hi] - xs[lo]) * (k - lo), 2)


def summary(xs):
    return {"n": len(xs), "p50_ms": pct(xs, 0.5), "p95_ms": pct(xs, 0.95), "max_ms": round(max(xs), 2)}


def rss_mb(pid):
    try:
        import psutil

        return round(psutil.Process(pid).memory_info().rss / 1e6, 1)
    except Exception:
        return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8019)
    ap.add_argument("--reps", type=int, default=20)
    a = ap.parse_args()
    base = f"http://127.0.0.1:{a.port}"
    t0 = time.perf_counter()
    proc = subprocess.Popen([sys.executable, str(ROOT / "scripts" / "run_archive_server.py"), "--port", str(a.port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, cwd=str(ROOT))
    try:
        while True:
            try:
                h, _ = call(base, "/health")
                break
            except Exception:
                if time.perf_counter() - t0 > 120:
                    raise
                time.sleep(0.1)
        res = {
            "conditions": {"machine": platform.platform(), "python": platform.python_version(), "reps": a.reps, "service": "archive mode, loopback, CPU only, no model loaded",
                           "note": "local single-user measurements on this laptop; not production latencies"},
            "startup_to_health_ms": round((time.perf_counter() - t0) * 1000, 1),
            "archive_verify_seconds": h.get("verify_seconds"),
            "rss_mb_after_start": rss_mb(proc.pid),
            "datasets": {},
        }
        for ds in DATASETS:
            r = {}
            _, cold = call(base, f"/datasets/{ds}")
            r["first_open_ms_incl_integrity_check"] = round(cold, 1)
            sugg, _ = call(base, f"/datasets/{ds}/suggestions?limit=20")
            seeds = [x["id"] for x in sugg["items"]]
            ents, _ = call(base, f"/datasets/{ds}/entities?" + urllib.parse.urlencode({"q": "", "limit": 50}))
            pool = (seeds + [x["id"] for x in ents["items"]])
            queries = [s[:3] for s in pool][: a.reps]
            r["entity_search"] = summary([call(base, f"/datasets/{ds}/entities?" + urllib.parse.urlencode({"q": q, "limit": 10}))[1] for q in queries])
            for hops in (1, 2):
                r[f"neighbourhood_{hops}hop"] = summary([call(base, f"/datasets/{ds}/neighborhood", {"seeds": [s], "hops": hops})[1] for s in pool[: a.reps]])
            cand_t, rows = [], []
            for s in pool[: a.reps]:
                out, ms = call(base, f"/datasets/{ds}/candidates", {"entities": [s], "policy": "either", "population": "stored_pool", "limit": 50})
                cand_t.append(ms)
                rows += out["rows"][:2]
            r["archived_candidates_query"] = summary(cand_t)
            r["candidate_evidence_detail"] = summary([call(base, f"/datasets/{ds}/candidate?" + urllib.parse.urlencode({"h": x["head"], "r": x["relation"], "t": x["tail"]}))[1] for x in rows[: a.reps]]) if rows else None
            r["recorded_track_page"] = summary([call(base, f"/datasets/{ds}/recorded-validation?" + urllib.parse.urlencode({"track": "structural", "offset": i * 25}))[1] for i in range(a.reps)])
            res["datasets"][ds] = r
            print(ds, json.dumps(r))
        rec, _ = call(base, "/adaptation/records")
        d = rec["default"]
        res["adaptation_probe_page"] = summary([call(base, f"/adaptation/records/{d}/probes?sort=abs_delta&offset={i * 20}")[1] for i in range(a.reps)])
        res["evaluation_summary"] = summary([call(base, "/evaluation/summary")[1] for _ in range(a.reps)])
        res["rss_mb_end"] = rss_mb(proc.pid)
    finally:
        proc.terminate()
        proc.wait(timeout=30)
    out = ROOT / "icde_evidence" / "v3" / "performance_archive.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res, indent=2), encoding="utf-8")
    print("startup", res["startup_to_health_ms"], "ms; rss", res["rss_mb_after_start"], "->", res["rss_mb_end"], "MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
