"""Measure the completion-summary queries against a running archive service (read-only, no model execution).

  python scripts/measure_comparison_summary.py http://127.0.0.1:8011 icde_evidence/simple_release/summary_performance.json

Regions are built from the service's own observed neighbourhoods (no hand-picked ids beyond the seed entity).
Timings are local loopback with one uvicorn worker: not a production capacity claim.
"""
from __future__ import annotations

import json
import platform
import statistics
import sys
import time
import urllib.request

BASE = sys.argv[1].rstrip("/") + "/api/icde/archive/v1"
OUT = sys.argv[2]
REPS = 15


def call(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, headers={"Content-Type": "application/json"} if data else {})
    t = time.perf_counter()
    with urllib.request.urlopen(req, timeout=120) as r:
        raw = r.read()
    return (time.perf_counter() - t) * 1000, len(raw), json.loads(raw)


def stats(ms):
    s = sorted(ms)
    return {"n": len(s), "p50_ms": round(statistics.median(s), 1), "p95_ms": round(s[max(0, int(0.95 * len(s)) - 1)], 1), "max_ms": round(s[-1], 1)}


def region(ds, seed, hops, cap):
    nb = call(f"/datasets/{ds}/neighborhood", {"seeds": [seed], "hops": hops, "node_cap": cap, "edge_cap": min(400, cap * 2)})[2]
    return [n["id"] for n in nb["nodes"]]


res = {}
cases = [
    ("WD-singer 1 entity, head, top-ranked", "WD-singer", ["Q259379"], "head", "global_topB"),
    ("WD-singer 5-entity neighbourhood, either, stored", "WD-singer", region("WD-singer", "Q259379", 1, 60), "either", "stored_pool"),
    ("CoDEx-M 60-entity neighbourhood, either, top-ranked", "CoDEx-M", region("CoDEx-M", "Q1860", 1, 60), "either", "global_topB"),
    ("CoDEx-L 200-entity neighbourhood, either, stored (max region)", "CoDEx-L", region("CoDEx-L", "Q30", 2, 200), "either", "stored_pool"),
]
for name, ds, ents, policy, pop in cases:
    for tab in ("added", "omnia_plus_only"):
        body = {"entities": ents, "policy": policy, "relations": [], "population": pop, "tab": tab, "offset": 0, "limit": 20}
        cold, size, v = call(f"/datasets/{ds}/comparison-summary", body)
        warm = [call(f"/datasets/{ds}/comparison-summary", body)[0] for _ in range(REPS)]
        res[f"{name} · tab {tab}"] = {
            "entities": len(ents), "cold_ms": round(cold, 1), "warm": stats(warm), "payload_bytes": size,
            "counts": {"A0": v["methods"]["A0"]["total"], "V1": v["methods"]["V1"]["total"], **v["sets"]}, "rows_total": v["rows"]["total"],
        }
health = call("/health")[2]
doc = {"measured_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "service": sys.argv[1], "archive_id": health.get("archive_id"),
       "machine": {"platform": platform.platform(), "python": platform.python_version(), "processor": platform.processor()},
       "note": "local loopback, one uvicorn worker; summary counts are exact set operations over the imported population; not a production capacity claim",
       "results": res}
open(OUT, "w", encoding="utf-8").write(json.dumps(doc, indent=1))
for k, v in res.items():
    print(f"{k:85s} n={v['entities']:>3} cold={v['cold_ms']:>7} p50={v['warm']['p50_ms']:>6} p95={v['warm']['p95_ms']:>6}  {v['counts']}")
