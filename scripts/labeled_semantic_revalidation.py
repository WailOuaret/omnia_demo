#!/usr/bin/env python3
"""Labeled-prompt semantic revalidation campaign (preserves historical opaque-ID results).

Protocol:
- Canonical (h,r,t) IDs kept in records for reproducibility.
- Prompts use verified dataset labels in OMNIA Head/Relation/Tail format.
- Retrieval remains structured train-KG overlap (NOT embedding-similarity RAG).
- Evidence source: observed training triples only.
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

import pandas as pd

DEMO = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local")
CANON = Path(
    r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\manifests\canonical"
)
LABELS_ROOT = DEMO / "runtime_data" / "icde_import_v1" / "datasets"
PARENT_CAMP = DEMO / "campaigns" / "icde_diverse_regions_v1_20261208_014047"
OLLAMA = "http://127.0.0.1:11434"
MODEL = "mistral:latest"
TOP_K = 2
DIGEST = "6577803aa9a036369e481d648a2baebb381ebc6e897f2bb9a766a2aa7bfbc1cf"

PROMPT = """1. Use the following pieces of context to determine if the final triple present correct fact or not.
2. Is the triple correct: answer "1" if it is correct and "0" otherwise.
3. If you don't know the answer, just say that "-1"
4. Start the answer with 'Score:'
5. A triple represent a relation between the head entity and the tail entity
6. After the score, add one short sentence of justification.
7. Entity and relation names below are verified dataset labels for the candidate and retrieved training facts. Do not invent alternate meanings for identifiers.

Here similar triples to help you make a decision:
Context:
{context}
Here the triple to evaluate:
Triple: {triple}

Helpful Answer:"""


def stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")


def load_labels(ds: str) -> tuple[dict[str, str | None], dict[str, str | None]]:
    p = LABELS_ROOT / ds / "labels.json"
    if not p.exists():
        return {}, {}
    lab = json.loads(p.read_text(encoding="utf-8"))
    return lab.get("entities") or {}, lab.get("relations") or {}


def fmt_labeled(h: str, r: str, t: str, ents: dict, rels: dict) -> str:
    """OMNIA-style triple line using verified labels; fall back to id if label missing."""
    hl = ents.get(h) or h
    rl = rels.get(r) or r
    tl = ents.get(t) or t
    return f"Head:{hl}\t Relation:{rl}\t Tail:{tl}"


def load_train_index(ds: str):
    df = pd.read_csv(CANON / ds / "train.tsv", sep="\t", header=None, names=["Head", "Relation", "Tail"], dtype=str).drop_duplicates()
    by_rel: dict[str, list] = defaultdict(list)
    by_ent: dict[str, list] = defaultdict(list)
    for h, r, t in df.itertuples(index=False, name=None):
        trip = {"h": h, "r": r, "t": t}
        by_rel[r].append(trip)
        by_ent[h].append(trip)
        by_ent[t].append(trip)
    return by_rel, by_ent


def retrieve(by_rel, by_ent, h: str, r: str, t: str, k: int = TOP_K) -> list[dict]:
    scored: dict[tuple, int] = {}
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


def eval_one(item, by_rel, by_ent, ents, rels):
    h, r, t = item["h"], item["r"], item["t"]
    ctx = retrieve(by_rel, by_ent, h, r, t)
    ctx_txt = "\n".join(fmt_labeled(c["h"], c["r"], c["t"], ents, rels) for c in ctx) or "(none)"
    triple_txt = fmt_labeled(h, r, t, ents, rels)
    prompt = PROMPT.format(context=ctx_txt, triple=triple_txt)
    missing = [x for x, lab in ((h, ents.get(h)), (t, ents.get(t)), (r, rels.get(r))) if not lab]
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
        "labels": {"head": ents.get(h), "relation": rels.get(r), "tail": ents.get(t)},
        "label_gaps": missing,
        "prompt_triple_labeled": triple_txt,
        "verdict": verdict,
        "parsed_score": parsed,
        "status": status,
        "model": MODEL,
        "model_digest": DIGEST,
        "latency_s": latency,
        "retrieved_triples": ctx,
        "retrieved_triples_labeled": [fmt_labeled(c["h"], c["r"], c["t"], ents, rels) for c in ctx],
        "prompt": prompt,
        "raw": raw,
        "structural_decision": "retained",
        "transe_l2": item.get("transe_l2"),
        "prep_rank": item.get("prep_rank"),
        "provenance_class": item.get("provenance_class"),
        "reuse": False,
        "rag_protocol": "structured_relation_entity_overlap",
        "embedding_similarity_rag": False,
        "prompt_protocol": "verified_dataset_labels_omnia_head_relation_tail",
        "parent_campaign": PARENT_CAMP.name,
        "selection_policy": "labeled_revalidation_v1",
    }


def load_retained(ds: str) -> list[dict]:
    filt = json.loads((PARENT_CAMP / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
    return list(filt["retained"])


def select_items(retained: list[dict], mode: str, keys: list[tuple[str, str, str]] | None) -> list[dict]:
    if mode == "keys":
        want = set(keys or [])
        return [x for x in retained if (x["h"], x["r"], x["t"]) in want]
    if mode == "sample":
        # diverse sample: Argentina + spaced ranks across provenance classes
        special = [("Q414", "P530", "Q31")]
        by_prov: dict[str, list] = defaultdict(list)
        for x in retained:
            by_prov[str(x.get("provenance_class") or "unknown")].append(x)
        picked = []
        seen = set()
        for h, r, t in special:
            for x in retained:
                if (x["h"], x["r"], x["t"]) == (h, r, t):
                    picked.append(x)
                    seen.add((h, r, t))
                    break
        for _, rows in by_prov.items():
            step = max(1, len(rows) // 8)
            for i in range(0, len(rows), step):
                x = rows[i]
                k = (x["h"], x["r"], x["t"])
                if k not in seen:
                    picked.append(x)
                    seen.add(k)
                if len(picked) >= 40:
                    break
            if len(picked) >= 40:
                break
        return picked[:40]
    return retained


def run_dataset(camp: Path, ds: str, items: list[dict], workers: int) -> dict:
    sem_dir = camp / ds / "semantic"
    sem_dir.mkdir(parents=True, exist_ok=True)
    out_path = sem_dir / "records.jsonl"
    done: dict[tuple, dict] = {}
    if out_path.exists():
        for line in out_path.open(encoding="utf-8"):
            if not line.strip():
                continue
            o = json.loads(line)
            if o.get("status") == "ok":
                done[key(o)] = o
    need = [x for x in items if key(x) not in done]
    ents, rels = load_labels(ds)
    by_rel, by_ent = load_train_index(ds)
    print(ds, "already", len(done), "need", len(need), flush=True)
    lock = Lock()
    new_ok = 0
    with out_path.open("a", encoding="utf-8") as out_f:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = {ex.submit(eval_one, item, by_rel, by_ent, ents, rels): item for item in need}
            for fut in as_completed(futs):
                rec = fut.result()
                with lock:
                    out_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    out_f.flush()
                    if rec.get("status") == "ok":
                        new_ok += 1
                        done[key(rec)] = rec
                    print(ds, rec.get("status"), rec["h"], rec["r"], rec["t"], rec.get("verdict"), flush=True)
    # rewrite clean unique file
    all_rows = list(done.values())
    # also include non-ok from append file for audit
    if out_path.exists():
        latest: dict[tuple, dict] = {}
        for line in out_path.open(encoding="utf-8"):
            if not line.strip():
                continue
            o = json.loads(line)
            latest[key(o)] = o
        all_rows = list(latest.values())
        out_path.write_text("\n".join(json.dumps(o, ensure_ascii=False) for o in all_rows) + ("\n" if all_rows else ""), encoding="utf-8")
    counts = defaultdict(int)
    for o in all_rows:
        counts[o.get("verdict") or o.get("status")] += 1
    summary = {"dataset": ds, "n": len(all_rows), "counts": dict(counts), "new_ok": new_ok}
    (sem_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def write_protocol(camp: Path, mode: str) -> None:
    protocol = {
        "campaign": camp.name,
        "parent_campaign": PARENT_CAMP.name,
        "purpose": "Correct opaque Wikidata-id prompts that caused identifier hallucinations (e.g. P530/Q31).",
        "prompt_protocol": "verified_dataset_labels_omnia_head_relation_tail",
        "rag_protocol": "structured_relation_entity_overlap",
        "embedding_similarity_rag": False,
        "embedding_similarity_note": "Original OMNIA uses HuggingFaceEmbeddings+FAISS similarity RAG. This campaign keeps the demo's structured train-overlap retriever and only corrects label grounding in prompts/context.",
        "evidence_source": "canonical train.tsv only (observed KG)",
        "model": MODEL,
        "model_digest": DIGEST,
        "temperature": 0.1,
        "top_k": TOP_K,
        "mode": mode,
        "built_at": datetime.now(timezone.utc).isoformat(),
    }
    (camp / "protocol.json").write_text(json.dumps(protocol, indent=2), encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["smoke", "sample", "full", "keys"], default="smoke")
    ap.add_argument("--datasets", default="WD-singer,NELL23K")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--camp", default="")
    ap.add_argument("--key", action="append", default=[], help="h|r|t for keys mode")
    args = ap.parse_args()

    camp = Path(args.camp) if args.camp else DEMO / "campaigns" / f"icde_labeled_semantic_v1_{stamp()}"
    camp.mkdir(parents=True, exist_ok=True)
    write_protocol(camp, args.mode)
    # structural symlink/copy pointers for retained set identity
    for ds in args.datasets.split(","):
        ds = ds.strip()
        if not ds:
            continue
        (camp / ds).mkdir(parents=True, exist_ok=True)
        src_struct = PARENT_CAMP / ds / "structural"
        dst_struct = camp / ds / "structural"
        if not dst_struct.exists():
            # copy lightweight filter only
            dst_struct.mkdir(parents=True, exist_ok=True)
            for name in ("filter.json", "summary.json"):
                p = src_struct / name
                if p.exists():
                    (dst_struct / name).write_bytes(p.read_bytes())

    keys = []
    for k in args.key:
        parts = k.split("|")
        if len(parts) == 3:
            keys.append(tuple(parts))
    if args.mode == "smoke" and not keys:
        keys = [("Q414", "P530", "Q31")]
        mode = "keys"
    else:
        mode = args.mode

    summaries = []
    for ds in args.datasets.split(","):
        ds = ds.strip()
        if not ds:
            continue
        retained = load_retained(ds)
        if mode == "keys" and ds != "WD-singer" and keys and keys[0][0].startswith("Q"):
            # WD-only smoke keys
            if args.mode == "smoke":
                continue
        items = select_items(retained, mode, keys if mode == "keys" else None)
        if not items:
            print(ds, "no items", flush=True)
            continue
        summaries.append(run_dataset(camp, ds, items, args.workers))

    (camp / "run_summary.json").write_text(json.dumps({"summaries": summaries}, indent=2), encoding="utf-8")
    print("CAMPAIGN", camp)
    print(json.dumps(summaries, indent=2))


if __name__ == "__main__":
    main()
