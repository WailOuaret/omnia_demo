#!/usr/bin/env python3
"""Gated T1 semantic validation: retrieve train-only context, call local Ollama mistral."""
from __future__ import annotations

import json
import re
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
    p = CANON / ds / "train.tsv"
    return pd.read_csv(p, sep="\t", header=None, names=["Head", "Relation", "Tail"], dtype=str).drop_duplicates()


def retrieve(train: pd.DataFrame, h: str, r: str, t: str, k: int = TOP_K) -> list[dict]:
    """Train-only retrieval: prioritize same-relation neighbors, then shared endpoints.
    Documented as OMNIA+-demo adaptation of upstream RAG (deterministic structured retrieval).
    """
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
    # diversify a bit
    out = []
    seen = set()
    for _, trip in scored:
        key = (trip["h"], trip["r"], trip["t"])
        if key in seen:
            continue
        seen.add(key)
        out.append(trip)
        if len(out) >= k:
            break
    return out


def fmt_triple(h, r, t) -> str:
    return f"Head:{h}\t Relation:{r}\t Tail:{t}"


def ollama_generate(prompt: str) -> tuple[str, float]:
    body = json.dumps({"model": MODEL, "prompt": prompt, "stream": False, "options": {"temperature": 0.1}}).encode()
    req = urllib.request.Request(
        f"{OLLAMA}/api/generate",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode())
    return data.get("response", ""), time.time() - t0


def parse_score(raw: str) -> tuple[str, int | None]:
    m = re.search(r"Score:\s*(-?\d)", raw, re.I)
    if not m:
        return "error", None
    v = int(m.group(1))
    if v == 1:
        return "plausible", 1
    if v == 0:
        return "implausible", 0
    if v == -1:
        return "uncertain", -1
    return "unparseable", v


def model_digest() -> str | None:
    try:
        with urllib.request.urlopen(f"{OLLAMA}/api/tags", timeout=10) as resp:
            tags = json.loads(resp.read().decode())
        for m in tags.get("models", []):
            if m.get("name") == MODEL or m.get("model") == MODEL:
                return m.get("digest") or m.get("details", {}).get("parent_model")
    except Exception:
        return None
    return None


def main() -> None:
    digest = model_digest()
    print("model", MODEL, "digest", digest)
    # smoke
    smoke, _ = ollama_generate("Reply with exactly: Score: -1\n")
    print("smoke", smoke[:80].replace("\n", " "))

    for ds in ("WD-singer", "NELL23K"):
        filt = json.loads((CAMP / ds / "structural" / "T1_filter.json").read_text(encoding="utf-8"))
        retained = filt["retained"]
        train = load_train(ds)
        # build simple index manifest
        sem_dir = CAMP / ds / "semantic"
        sem_dir.mkdir(parents=True, exist_ok=True)
        idx_meta = {
            "dataset": ds,
            "corpus": "canonical train.tsv only",
            "n_train": int(len(train)),
            "retrieval": "structured_endpoint_relation_priority",
            "top_k": TOP_K,
            "note": "OMNIA+-demo adaptation of upstream prep_llm RAG; not LangChain SemanticChunker/FAISS",
            "model": MODEL,
            "model_digest": digest,
            "filter_run": "T1_filter.json",
            "tau": filt["tau"],
        }
        (sem_dir / "index_manifest.json").write_text(json.dumps(idx_meta, indent=2), encoding="utf-8")
        records = []
        for item in retained:
            h, r, t = item["h"], item["r"], item["t"]
            ctx = retrieve(train, h, r, t, TOP_K)
            context_txt = "\n".join(fmt_triple(c["h"], c["r"], c["t"]) for c in ctx)
            triple = fmt_triple(h, r, t)
            prompt = PROMPT.format(context=context_txt or "(no retrieved train triples)", triple=triple)
            try:
                raw, latency = ollama_generate(prompt)
                verdict, score = parse_score(raw)
                status = "ok" if verdict in ("plausible", "implausible", "uncertain") else verdict
            except Exception as e:
                raw, latency, verdict, score, status = "", 0.0, "error", None, f"error:{e}"
            rec = {
                "h": h,
                "r": r,
                "t": t,
                "v1_rank": item.get("v1_rank"),
                "transe_l2": item.get("transe_l2"),
                "structural_decision": "retained",
                "retrieved_triples": ctx,
                "prompt": prompt,
                "raw": raw,
                "verdict": verdict,
                "parsed_score": score,
                "status": status,
                "latency_s": latency,
                "model": MODEL,
                "model_digest": digest,
            }
            records.append(rec)
            print(ds, item.get("v1_rank"), verdict, f"{latency:.1f}s")
            (sem_dir / "T1_records.jsonl").write_text(
                "\n".join(json.dumps(x, ensure_ascii=False) for x in records) + "\n", encoding="utf-8"
            )
        # partitions
        counts = {"plausible": 0, "implausible": 0, "uncertain": 0, "error": 0, "unparseable": 0}
        for r in records:
            key = r["verdict"] if r["verdict"] in counts else "error"
            counts[key] = counts.get(key, 0) + 1
        assert len(records) == filt["counts"]["retained"]
        summary = {
            "dataset": ds,
            "tier": "T1",
            "n_retained": len(records),
            "counts": counts,
            "conservation_ok": sum(counts.values()) == len(records),
        }
        (sem_dir / "T1_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        # review_ready
        (CAMP / ds / "review_ready.jsonl").write_text(
            "\n".join(json.dumps(x, ensure_ascii=False) for x in records) + "\n", encoding="utf-8"
        )
        print("summary", summary)


if __name__ == "__main__":
    main()
