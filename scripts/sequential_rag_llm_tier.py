#!/usr/bin/env python3
"""Gated semantic for a tier: reuse prior records; only call newly retained IDs."""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.request
from pathlib import Path

import pandas as pd

CAMP = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local\campaigns\icde_sequential_demo_20261208_000448")
CANON = Path(
    r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\manifests\canonical"
)
OLLAMA = "http://127.0.0.1:11434"
MODEL = "mistral:latest"
TOP_K = 2
PROMPT = """1. Use the following pieces of context to determine if the final triple present correct fact or not.
2. Is the triple correct: answer "1" if it is correct and "0" otherwise.
3. If you don't know the answer, just say that "-1"
4. Start the answer with 'Score:'
5. A triple represent a relation between the head entity and the tail entity
6. After the score, add one short sentence of justification.

Here similar triples to help you make a decision:
Context:
{context}
Here the triple to evaluate:
Triple: {triple}

Helpful Answer:"""


def load_train(ds: str) -> pd.DataFrame:
    return pd.read_csv(CANON / ds / "train.tsv", sep="\t", header=None, names=["Head", "Relation", "Tail"], dtype=str).drop_duplicates()


def retrieve(train: pd.DataFrame, h: str, r: str, t: str, k: int = TOP_K) -> list[dict]:
    scored = []
    for row in train.itertuples(index=False):
        hh, rr, tt = row.Head, row.Relation, row.Tail
        if (hh, rr, tt) == (h, r, t):
            continue
        score = 0
        if rr == r:
            score += 3
        if hh == h or tt == t or hh == t or tt == h:
            score += 2
        if rr == r and (hh == h or tt == t):
            score += 2
        if score <= 0:
            continue
        scored.append((score, {"h": hh, "r": rr, "t": tt}))
    scored.sort(key=lambda x: (-x[0], x[1]["h"], x[1]["r"], x[1]["t"]))
    out, seen = [], set()
    for _, trip in scored:
        key = (trip["h"], trip["r"], trip["t"])
        if key in seen:
            continue
        seen.add(key)
        out.append(trip)
        if len(out) >= k:
            break
    return out


def ollama_generate(prompt: str) -> tuple[str, float]:
    body = json.dumps({"model": MODEL, "prompt": prompt, "stream": False, "options": {"temperature": 0.1}}).encode()
    req = urllib.request.Request(f"{OLLAMA}/api/generate", data=body, headers={"Content-Type": "application/json"}, method="POST")
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode())
    return data.get("response", ""), time.time() - t0


def parse_score(raw: str) -> tuple[str, int | None]:
    m = re.search(r"Score:\s*(-?\d)", raw, re.I)
    if not m:
        return "error", None
    v = int(m.group(1))
    return {1: ("plausible", 1), 0: ("implausible", 0), -1: ("uncertain", -1)}.get(v, ("unparseable", v))


def key(o: dict) -> tuple:
    return (o["h"], o["r"], o["t"])


def load_prior(sem_dir: Path) -> dict[tuple, dict]:
    prior = {}
    for p in sorted(sem_dir.glob("*_records.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            o = json.loads(line)
            if o.get("status") == "ok" or o.get("verdict") in ("plausible", "implausible", "uncertain"):
                prior[key(o)] = o
    return prior


def run_tier(ds: str, tier: str) -> None:
    filt = json.loads((CAMP / ds / "structural" / f"{tier}_filter.json").read_text(encoding="utf-8"))
    retained = filt["retained"]
    if not retained:
        print(ds, tier, "no retained")
        return
    sem_dir = CAMP / ds / "semantic"
    sem_dir.mkdir(parents=True, exist_ok=True)
    prior = load_prior(sem_dir)
    train = load_train(ds)
    records = []
    new_calls = 0
    for item in retained:
        k = key(item)
        if k in prior:
            records.append(prior[k])
            continue
        h, r, t = item["h"], item["r"], item["t"]
        ctx = retrieve(train, h, r, t)
        context_txt = "\n".join(f"Head:{c['h']}\t Relation:{c['r']}\t Tail:{c['t']}" for c in ctx)
        triple = f"Head:{h}\t Relation:{r}\t Tail:{t}"
        prompt = PROMPT.format(context=context_txt or "(no retrieved train triples)", triple=triple)
        try:
            raw, latency = ollama_generate(prompt)
            verdict, score = parse_score(raw)
            status = "ok" if verdict in ("plausible", "implausible", "uncertain") else verdict
        except Exception as e:
            raw, latency, verdict, score, status = "", 0.0, "error", None, f"error:{e}"
        rec = {
            "h": h, "r": r, "t": t, "v1_rank": item.get("v1_rank"), "transe_l2": item.get("transe_l2"),
            "structural_decision": "retained", "retrieved_triples": ctx, "prompt": prompt, "raw": raw,
            "verdict": verdict, "parsed_score": score, "status": status, "latency_s": latency, "model": MODEL,
        }
        records.append(rec)
        prior[k] = rec
        new_calls += 1
        print(ds, tier, item.get("v1_rank"), verdict, f"{latency:.1f}s", "NEW")
        (sem_dir / f"{tier}_records.jsonl").write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in records) + "\n", encoding="utf-8")
    counts = {"plausible": 0, "implausible": 0, "uncertain": 0, "error": 0, "unparseable": 0}
    for r in records:
        counts[r["verdict"] if r["verdict"] in counts else "error"] += 1
    summary = {"dataset": ds, "tier": tier, "n_retained": len(records), "new_calls": new_calls, "counts": counts,
               "conservation_ok": len(records) == len(retained)}
    (sem_dir / f"{tier}_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    (CAMP / ds / "review_ready.jsonl").write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in records) + "\n", encoding="utf-8")
    print("summary", summary)


if __name__ == "__main__":
    tier = sys.argv[1] if len(sys.argv) > 1 else "T2"
    for ds in ("WD-singer", "NELL23K"):
        run_tier(ds, tier)
