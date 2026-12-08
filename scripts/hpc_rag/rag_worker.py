#!/usr/bin/env python3
"""Ollama worker for prebuilt OMNIA RAG prompts (stdlib only; runs on an allocated GPU node).

Reads <camp>/<ds>/rag/prompts.jsonl, sends each prompt unchanged to the node-local Ollama
(/api/generate, temperature 0.1, stream false), and appends one JSON line per attempt to a file owned by
this job only: <camp>/<ds>/rag/results/<job_id>.jsonl. Re-running skips keys that already have an ok
attempt in any results file (idempotent resume). No shared output file, no verdict editing.
"""
import argparse
import json
import os
import re
import socket
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

SCORE = re.compile(r"Score:\s*(-?\d)", re.I)


def parse(raw):
    m = SCORE.search(raw or "")
    if not m:
        return "unparseable", None
    v = int(m.group(1))
    return {1: "plausible", 0: "implausible", -1: "uncertain"}.get(v, "unparseable"), v


def generate(host, model, prompt):
    body = json.dumps({"model": model, "prompt": prompt, "stream": False, "options": {"temperature": 0.1}}).encode()
    req = urllib.request.Request(host + "/api/generate", data=body, headers={"Content-Type": "application/json"}, method="POST")
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=300) as r:
        d = json.loads(r.read().decode())
    return d, time.time() - t0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--camp", required=True)
    ap.add_argument("--datasets", default="WD-singer,NELL23K")
    ap.add_argument("--host", required=True)
    ap.add_argument("--model", default="mistral:latest")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--retries", type=int, default=3)
    a = ap.parse_args()
    job = os.environ.get("SLURM_JOB_ID", "local") + "_" + socket.gethostname()
    tags = json.loads(urllib.request.urlopen(a.host + "/api/tags", timeout=30).read().decode())
    digest = next((m["digest"] for m in tags.get("models", []) if m["name"] == a.model), None)
    for ds in [x for x in a.datasets.split(",") if x]:
        rag = os.path.join(a.camp, ds, "rag")
        res_dir = os.path.join(rag, "results")
        os.makedirs(res_dir, exist_ok=True)
        done = set()
        for fn in os.listdir(res_dir):
            with open(os.path.join(res_dir, fn), encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        o = json.loads(line)
                        if o.get("status") == "ok":
                            done.add(tuple(o["key"]))
        items = [json.loads(l) for l in open(os.path.join(rag, "prompts.jsonl"), encoding="utf-8") if l.strip()]
        need = [x for x in items if tuple(x["key"]) not in done]
        print(ds, "total", len(items), "done", len(done), "need", len(need), flush=True)
        out = open(os.path.join(res_dir, job + ".jsonl"), "a", encoding="utf-8")
        lock = threading.Lock()
        t_start = time.time()
        n = [0]

        def run(it):
            for attempt in range(1, a.retries + 1):
                started = datetime.now(timezone.utc).isoformat()
                try:
                    d, lat = generate(a.host, a.model, it["prompt"])
                    raw = d.get("response", "")
                    verdict, score = parse(raw)
                    return {"key": it["key"], "status": "ok" if verdict != "unparseable" else "unparseable", "verdict": verdict if verdict != "unparseable" else None,
                            "parsed_score": score, "raw": raw, "latency_s": lat, "attempt": attempt, "started_at": started,
                            "eval_count": d.get("eval_count"), "prompt_eval_count": d.get("prompt_eval_count"),
                            "model": a.model, "model_digest": digest, "worker": job}
                except Exception as exc:  # bounded retry, then an explicit error record
                    err = str(exc)
                    time.sleep(2 * attempt)
            return {"key": it["key"], "status": "error", "verdict": None, "raw": err, "attempt": a.retries, "started_at": started, "model": a.model, "model_digest": digest, "worker": job}

        with ThreadPoolExecutor(max_workers=a.workers) as ex:
            for fut in as_completed([ex.submit(run, it) for it in need]):
                rec = fut.result()
                with lock:
                    out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    out.flush()
                    n[0] += 1
                    if n[0] % 50 == 0:
                        el = time.time() - t_start
                        print(ds, n[0], "/", len(need), "rate/min", round(60 * n[0] / el, 1), flush=True)
        out.close()
        print(ds, "finished", n[0], "in", round(time.time() - t_start, 1), "s", flush=True)


if __name__ == "__main__":
    main()
