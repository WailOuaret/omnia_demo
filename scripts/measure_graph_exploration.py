"""Measure archive graph-exploration latency against a running archive service (no model execution).

  python scripts/measure_graph_exploration.py http://127.0.0.1:8011 icde_evidence/graph_release/graph_performance.json
"""
from __future__ import annotations

import json
import platform
import statistics
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = sys.argv[1].rstrip("/") + "/api/icde/archive/v1"
OUT = sys.argv[2]
REPS = 25


def call(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, headers={"Content-Type": "application/json"} if data else {})
    t = time.perf_counter()
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read()
    return (time.perf_counter() - t) * 1000, len(raw), json.loads(raw)


def stats(ms):
    s = sorted(ms)
    return {"n": len(s), "p50_ms": round(statistics.median(s), 1), "p95_ms": round(s[max(0, int(0.95 * len(s)) - 1)], 1), "max_ms": round(s[-1], 1)}


def bench(name, path, body, out):
    cold, size, _ = call(path, body)
    warm = [call(path, body)[0] for _ in range(REPS)]
    out[name] = {"cold_ms": round(cold, 1), "warm": stats(warm), "payload_bytes": size, "request": body if body else path}


res = {}
_, _, nb = call("/datasets/CoDEx-M/neighborhood", {"seeds": ["Q1860"]})
vis_n = [n["id"] for n in nb["nodes"]]
vis_e = [[e["source"], e["relation"], e["target"]] for e in nb["edges"]]
bench("search_entities CoDEx-L 'united'", "/datasets/CoDEx-L/entities?q=united&limit=20", None, res)
bench("neighborhood 1-hop CoDEx-M English (60/120)", "/datasets/CoDEx-M/neighborhood", {"seeds": ["Q1860"]}, res)
bench("neighborhood 2-hop WD-singer UK (60/120)", "/datasets/WD-singer/neighborhood", {"seeds": ["Q145"], "hops": 2}, res)
bench("neighborhood 2-hop CoDEx-L US (200/400 max cap)", "/datasets/CoDEx-L/neighborhood", {"seeds": ["Q30"], "hops": 2, "node_cap": 200, "edge_cap": 400}, res)
bench("expansion-preview CoDEx-M English (hub, 4,024 triples)", "/datasets/CoDEx-M/expansion-preview", {"node": "Q1860", "visible_nodes": vis_n, "visible_edges": vis_e}, res)
bench("expansion page 48 CoDEx-M English P1412 in", "/datasets/CoDEx-M/expansion", {"node": "Q1860", "groups": [{"relation": "P1412", "direction": "in"}], "limit": 48, "visible_nodes": vis_n, "visible_edges": vis_e}, res)
bench("expansion-preview CoDEx-L US (hub, 16,838 triples)", "/datasets/CoDEx-L/expansion-preview", {"node": "Q30"}, res)
bench("incidence-counts 60 nodes CoDEx-M", "/datasets/CoDEx-M/incidence-counts", {"nodes": vis_n, "visible_edges": vis_e}, res)
bench("candidate-overlay WD-singer K=10", "/datasets/WD-singer/candidate-overlay", {"entities": ["Q259379"], "policy": "either", "k": 10}, res)

# bounded concurrency: 8 simulated visitors, each running a short exploration sequence 5 times
def visitor(i):
    ms, errors = [], 0
    for _ in range(5):
        for path, body in (("/datasets/CoDEx-M/neighborhood", {"seeds": ["Q1860"]}),
                           ("/datasets/CoDEx-M/expansion-preview", {"node": "Q1860"}),
                           ("/datasets/CoDEx-M/expansion", {"node": "Q1860", "groups": [{"relation": "P1412", "direction": "in"}], "limit": 24}),
                           ("/datasets/WD-singer/candidate-overlay", {"entities": ["Q259379"], "policy": "either", "k": 10})):
            try:
                ms.append(call(path, body)[0])
            except Exception:
                errors += 1
    return ms, errors

t0 = time.perf_counter()
with ThreadPoolExecutor(8) as ex:
    out = list(ex.map(visitor, range(8)))
allms = [m for ms, _ in out for m in ms]
res["concurrency 8 visitors x 20 requests"] = {"wall_s": round(time.perf_counter() - t0, 2), "requests": len(allms), "errors": sum(e for _, e in out), **stats(allms)}
health = call("/health")[2]
doc = {"measured_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "service": sys.argv[1], "archive_id": health.get("archive_id"),
       "machine": {"platform": platform.platform(), "python": platform.python_version(), "processor": platform.processor()},
       "note": "local loopback, one uvicorn worker, warmed caches unless 'cold_ms'; not a production capacity claim", "results": res}
open(OUT, "w", encoding="utf-8").write(json.dumps(doc, indent=1))
for k, v in res.items():
    print(f"{k:60s} {v.get('warm', v)}")
