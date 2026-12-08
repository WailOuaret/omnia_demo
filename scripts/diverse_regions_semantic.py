#!/usr/bin/env python3
"""Structured RAG + Mistral for diverse_regions_v1 retained triples (parallel workers)."""
from __future__ import annotations

import json
import re
import time
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from threading import Lock

import pandas as pd

DEMO = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local")
CANON = Path(
    r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\manifests\canonical"
)
SEQ = DEMO / "campaigns" / "icde_sequential_demo_20261208_000448"
OLLAMA = "http://127.0.0.1:11434"
MODEL = "mistral:latest"
TOP_K = 2
WORKERS = 3
DIGEST = "6577803aa9a036369e481d648a2baebb381ebc6e897f2bb9a766a2aa7bfbc1cf"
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


def find_campaign() -> Path:
    camps = sorted((DEMO / "campaigns").glob("icde_diverse_regions_v1_*"), key=lambda p: p.name, reverse=True)
    if not camps:
        raise SystemExit("no campaign")
    return camps[0]


def load_train_index(ds: str):
    df = pd.read_csv(CANON / ds / "train.tsv", sep="\t", header=None, names=["Head", "Relation", "Tail"], dtype=str).drop_duplicates()
    by_rel = defaultdict(list)
    by_ent = defaultdict(list)
    for h, r, t in df.itertuples(index=False, name=None):
        trip = {"h": h, "r": r, "t": t}
        by_rel[r].append(trip)
        by_ent[h].append(trip)
        by_ent[t].append(trip)
    return by_rel, by_ent


def retrieve(by_rel, by_ent, h: str, r: str, t: str, k: int = TOP_K) -> list[dict]:
    scored = {}
    for trip in by_rel.get(r, []):
        key = (trip["h"], trip["r"], trip["t"])
        if key == (h, r, t):
            continue
        score = 3
        if trip["h"] == h or trip["t"] == t or trip["h"] == t or trip["t"] == h:
            score += 2
        if trip["r"] == r and (trip["h"] == h or trip["t"] == t):
            score += 2
        scored[key] = max(scored.get(key, 0), score)
    for trip in list(by_ent.get(h, [])) + list(by_ent.get(t, [])):
        key = (trip["h"], trip["r"], trip["t"])
        if key == (h, r, t):
            continue
        score = 2 + (3 if trip["r"] == r else 0)
        scored[key] = max(scored.get(key, 0), score)
    ranked = sorted(scored.items(), key=lambda x: (-x[1], x[0][0], x[0][1], x[0][2]))
    return [{"h": a, "r": b, "t": c} for (a, b, c), _ in ranked[:k]]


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


def load_reuse_maps(ds: str) -> dict[tuple, dict]:
    prior: dict[tuple, dict] = {}
    for tier in ("T1", "T2", "T3", "T4"):
        p = SEQ / ds / "semantic" / f"{tier}_records.jsonl"
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            o = json.loads(line)
            if o.get("status") == "ok" or o.get("verdict") in ("plausible", "implausible", "uncertain", "insufficient"):
                prior[key(o)] = o
    return prior


def eval_one(item, by_rel, by_ent):
    h, r, t = item["h"], item["r"], item["t"]
    ctx = retrieve(by_rel, by_ent, h, r, t)
    ctx_txt = "\n".join(f"({c['h']}, {c['r']}, {c['t']})" for c in ctx) or "(none)"
    prompt = PROMPT.format(context=ctx_txt, triple=f"({h}, {r}, {t})")
    try:
        raw, latency = ollama_generate(prompt)
        verdict, parsed = parse_score(raw)
        status = "ok" if verdict in ("plausible", "implausible", "uncertain") else "parse_error"
        if verdict == "uncertain":
            verdict = "insufficient"
    except Exception as exc:
        raw, latency, verdict, parsed, status = str(exc), 0.0, None, None, "error"
    return {
        "h": h,
        "r": r,
        "t": t,
        "verdict": verdict,
        "parsed_score": parsed,
        "status": status,
        "model": MODEL,
        "model_digest": DIGEST,
        "latency_s": latency,
        "retrieved_triples": ctx,
        "prompt": prompt,
        "raw": raw,
        "structural_decision": "retained",
        "transe_l2": item.get("transe_l2"),
        "prep_rank": item.get("prep_rank"),
        "provenance_class": item.get("provenance_class"),
        "reuse": False,
    }


def run_dataset(camp: Path, ds: str) -> dict:
    filt = json.loads((camp / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
    retained = filt["retained"]
    print(ds, "retained", len(retained), flush=True)
    sem_dir = camp / ds / "semantic"
    sem_dir.mkdir(parents=True, exist_ok=True)
    prior = load_reuse_maps(ds)
    out_path = sem_dir / "records.jsonl"
    # resume from partial append file
    done: dict[tuple, dict] = {}
    if out_path.exists():
        for line in out_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            o = json.loads(line)
            if o.get("status") == "ok":
                done[key(o)] = o
                prior[key(o)] = o

    by_rel, by_ent = load_train_index(ds)
    need = []
    reused_rows = []
    for item in retained:
        k = key(item)
        if k in prior and prior[k].get("status") == "ok":
            rec = dict(prior[k])
            if rec.get("verdict") == "uncertain":
                rec["verdict"] = "insufficient"
            rec.update(
                {
                    "structural_decision": "retained",
                    "transe_l2": item.get("transe_l2"),
                    "prep_rank": item.get("prep_rank"),
                    "provenance_class": item.get("provenance_class"),
                    "reuse": True,
                }
            )
            reused_rows.append(rec)
        else:
            need.append(item)

    print(ds, "reuse", len(reused_rows), "need", len(need), flush=True)
    new_rows = []
    # append new results as they complete (resume-safe)
    with out_path.open("a", encoding="utf-8") as out_f:
        # first ensure reused are present once (rewrite clean file)
        pass

    # rewrite clean ordered file at end; during run append only new
    progress_path = sem_dir / "progress.jsonl"
    write_lock = Lock()
    with progress_path.open("a", encoding="utf-8") as prog, ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = {ex.submit(eval_one, item, by_rel, by_ent): item for item in need}
        done_n = 0
        for fut in as_completed(futs):
            rec = fut.result()
            new_rows.append(rec)
            line = json.dumps(rec, ensure_ascii=False) + "\n"
            with write_lock:
                prog.write(line)
                prog.flush()
            done_n += 1
            if done_n % 10 == 0 or done_n == len(need):
                print(f"  {ds} new {done_n}/{len(need)}", flush=True)

    # merge: prefer progress/new over prior for same key
    by_k = {key(r): r for r in reused_rows}
    for r in new_rows:
        by_k[key(r)] = r
    # also fold any progress from previous crash
    if progress_path.exists():
        for line in progress_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            o = json.loads(line)
            if o.get("status") == "ok":
                by_k[key(o)] = o

    ordered = []
    with out_path.open("w", encoding="utf-8") as out_f:
        for item in retained:
            k = key(item)
            rec = by_k.get(k)
            if rec is None:
                continue
            ordered.append(rec)
            out_f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    vc: dict[str, int] = {}
    for rec in ordered:
        v = rec.get("verdict") or "none"
        vc[v] = vc.get(v, 0) + 1
    return {"retained": len(retained), "written": len(ordered), "new_calls": len(need), "reused": len(reused_rows), "verdicts": vc}


def main() -> None:
    camp = find_campaign()
    print("campaign", camp, flush=True)
    summary = {"campaign_id": camp.name, "model": MODEL, "model_digest": DIGEST, "workers": WORKERS, "datasets": {}}
    for ds in ("WD-singer", "NELL23K"):
        summary["datasets"][ds] = run_dataset(camp, ds)
        print(ds, summary["datasets"][ds], flush=True)
    (camp / "semantic_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    sci = {
        "campaign_id": camp.name,
        "population": "diverse_regions_v1",
        "structural": json.loads((camp / "structural_summary.json").read_text(encoding="utf-8")),
        "semantic": summary,
        "protocol": json.loads((camp / "protocol.json").read_text(encoding="utf-8")),
    }
    (camp / "scientific_summary.json").write_text(json.dumps(sci, indent=2), encoding="utf-8")
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
