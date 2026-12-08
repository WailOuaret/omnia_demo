"""Final audit (2026-12-08): Semantic Validation records of the demo cohort (embedding-similarity RAG + Mistral).

For WD-singer and NELL23K, over EVERY recorded prompt/answer:
  1. prompt labels equal the dataset's verified labels (head, relation, tail) and the query has the OMNIA format;
  2. every retrieved context fact is an observed training triple, its text carries that triple's labels, and the
     prompt contains exactly the retrieved texts and the query (nothing else differs from the shared template);
  3. the verdict is the parse of the answer ("Score: 1" plausible, "0" implausible, "-1" uncertain);
  4. the served records (runtime embedding_rag_demo) equal the campaign results; the cohort verdict served by the
     API equals the record for every retained candidate; filtered-out candidates have no verdict;
  5. the served semantic record carries no confidence/probability number (only the parsed Score, which the UI hides).
Usage: python scripts/final_audit_semantic.py --out <dir>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.icde_archive import paths  # noqa: E402
from backend.app.icde_archive.evidence import observed  # noqa: E402
from backend.app.icde_archive.store import Archive, _el, _rl  # noqa: E402

CAMP = ROOT / "campaigns" / "icde_embedding_rag_v1_20261208"
RT = ROOT / "runtime_data" / "icde_archive_v3" / "embedding_rag_demo"
SCORE = re.compile(r"Score:\s*(-?1|0)\b")


def parse(ans: str):
    m = SCORE.search(ans or "")
    if not m:
        return None
    return {"1": "plausible", "0": "implausible", "-1": "uncertain"}[m.group(1)]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    out = Path(ap.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)
    arch = Archive(paths.ARCHIVE_DIR, paths.IMPORT_DIR)
    protocol = json.loads((CAMP / "protocol.json").read_text(encoding="utf-8"))
    report = {"protocol": protocol, "datasets": {}}
    for ds in ("WD-singer", "NELL23K"):
        st = arch.store(ds)
        prompts = {json.dumps(x["key"], separators=(",", ":")): x for x in map(json.loads, (CAMP / ds / "rag" / "prompts.jsonl").read_text(encoding="utf-8").splitlines()) if x}
        results = {}
        for f in sorted((CAMP / ds / "rag" / "results").glob("*.jsonl")):
            for ln in f.read_text(encoding="utf-8").splitlines():
                if ln.strip():
                    o = json.loads(ln)
                    k = json.dumps(o["key"], separators=(",", ":"))
                    if o.get("status") == "ok" or k not in results:
                        results[k] = o
        served = json.loads((RT / ds / "semantic_by_key.json").read_text(encoding="utf-8"))
        label_bad, retr_bad, prompt_bad, parse_bad, served_bad, conf_keys, ws_only = [], [], [], [], [], set(), []
        templates = Counter()
        n_retr = 0
        for k, p in prompts.items():
            h, r, t = p["key"]
            want = {"head": _el(st, h), "relation": _rl(st, r), "tail": _el(st, t)}
            for part in ("head", "relation", "tail"):
                if want[part] is not None and p["labels"].get(part) != want[part]:
                    label_bad.append({"key": p["key"], "part": part, "prompt": p["labels"].get(part), "dataset": want[part]})
            # an entity without a verified label is shown to the LLM by its id (reported by the campaign as label_gaps)
            lab = {part: p["labels"].get(part) or {"head": h, "relation": r, "tail": t}[part] for part in ("head", "relation", "tail")}
            q = f"Head:{lab['head']}\t Relation:{lab['relation']}\t Tail:{lab['tail']}"
            if p["query"] != q:
                prompt_bad.append({"key": p["key"], "why": "query format"})
            texts = []
            for x in p["retrieved"]:
                n_retr += 1
                a, b, c = x["triple"]
                if observed(st, a, b, c) is not True:
                    retr_bad.append({"key": p["key"], "retrieved": x["triple"], "why": "not an observed training triple"})
                la, lb, lc = _el(st, a) or a, _rl(st, b) or b, _el(st, c) or c
                full = f"Head: {la}\nRelation: {lb}\nTail: {lc}"
                if x["text"] != full:
                    if " ".join(x["text"].split()) == " ".join(full.split()):
                        ws_only.append({"key": p["key"], "retrieved": x["triple"], "text": x["text"]})
                    else:
                        retr_bad.append({"key": p["key"], "retrieved": x["triple"], "why": "text does not carry the triple's labels", "text": x["text"], "expected": full})
                texts.append(x["text"])
                if list(x["triple"]) == list(p["key"]):
                    retr_bad.append({"key": p["key"], "why": "the candidate itself was retrieved"})
            if p["query"] not in p["prompt"] or any(repr(tx)[1:-1] not in p["prompt"] and tx.replace("\n", "\\n") not in p["prompt"] for tx in texts):
                prompt_bad.append({"key": p["key"], "why": "prompt does not contain the query and the retrieved texts"})
            skel = p["prompt"]
            skel = skel.replace(p["query"], "{triple}")
            skel = re.sub(r"Context: \[.*\]", "Context: {context}", skel, flags=re.S)
            templates[hashlib.sha256(skel.encode()).hexdigest()[:16]] += 1
            res = results.get(k)
            if res is None:
                parse_bad.append({"key": p["key"], "why": "no result record"})
                continue
            v = parse(res.get("raw") or "") if res.get("status") == "ok" else None
            if res.get("status") == "ok" and v != res.get("verdict"):
                parse_bad.append({"key": p["key"], "verdict": res.get("verdict"), "parsed_from_answer": v})
            sv = served.get(k)
            if sv is None or sv.get("verdict") != res.get("verdict") or (sv.get("answer") or "").strip() != (res.get("raw") or "").strip() or sv.get("prompt") != p["prompt"]:
                served_bad.append({"key": p["key"], "why": "served record differs from campaign record"})
            if sv:
                for kk in sv:
                    if re.search(r"conf|prob|certainty", kk, re.I):
                        conf_keys.add(kk)
        # API: cohort verdict equals the record for every retained candidate; none for filtered-out
        rows = arch._diverse_cohort.get(ds) or []
        api_bad = []
        for row in rows:
            rec = served.get(row["key"])
            if row.get("decision") == "retained":
                want = rec.get("verdict") if rec and rec.get("status") == "ok" else None
                if row.get("verdict") != want:
                    api_bad.append({"key": row["key"], "api": row.get("verdict"), "record": want})
            elif row.get("verdict") is not None:
                api_bad.append({"key": row["key"], "why": "filtered-out candidate carries a verdict"})
        verdicts = Counter((results.get(k) or {}).get("verdict") for k in prompts)
        statuses = Counter((results.get(k) or {}).get("status") for k in prompts)
        # example: one served semantic payload (as the inspector receives it)
        ex_key = next((k for k, p in prompts.items() if {"Q414", "Q31"} <= set(p["key"])), next(iter(prompts)))
        h, r, t = json.loads(ex_key)
        sem_payload = arch.semantic_for(ds, ex_key)
        d = {
            "prompts": len(prompts), "results": len(results), "served_records": len(served),
            "statuses": dict(statuses), "verdicts": dict(verdicts),
            "label_mismatches": label_bad[:20], "n_label_mismatches": len(label_bad),
            "label_gaps_reported": sum(1 for p in prompts.values() if p.get("label_gaps")),
            "retrieved_facts": n_retr,
            "retrieved_whitespace_only_differences": ws_only[:30], "n_retrieved_whitespace_only": len(ws_only),
            "whitespace_note": "upstream SemanticChunker (defaults) re-joined a few documents whose head label ends a 'sentence' (e.g. 'Jr.', '!', '?'): a newline became a space; the labels and the fact are unchanged",
            "retrieved_problems": retr_bad[:20], "n_retrieved_problems": len(retr_bad),
            "prompt_problems": prompt_bad[:20], "n_prompt_problems": len(prompt_bad),
            "distinct_prompt_templates": dict(templates),
            "verdict_parse_problems": parse_bad[:20], "n_verdict_parse_problems": len(parse_bad),
            "served_vs_campaign_problems": served_bad[:20], "n_served_vs_campaign_problems": len(served_bad),
            "api_cohort_verdict_problems": api_bad[:20], "n_api_cohort_verdict_problems": len(api_bad),
            "confidence_like_fields_served": sorted(conf_keys),
            "example": {"key": [h, r, t], "labels": prompts[ex_key]["labels"], "retrieved": prompts[ex_key]["retrieved"], "verdict": sem_payload.get("verdict"),
                        "answer": sem_payload.get("raw"), "served_fields": sorted(sem_payload.keys())},
        }
        d["status"] = "PASS" if not (label_bad or retr_bad or prompt_bad or parse_bad or served_bad or api_bad) and len(templates) == 1 else "FAIL"
        report["datasets"][ds] = d
        print(ds, d["status"], "prompts", len(prompts), "verdicts", dict(verdicts), "label", len(label_bad), "retr", len(retr_bad), "ws-only", len(ws_only), "prompt", len(prompt_bad),
              "parse", len(parse_bad), "served", len(served_bad), "api", len(api_bad), "templates", len(templates), "conf fields", sorted(conf_keys), "gaps", d["label_gaps_reported"])
    (out / "semantic_validation_audit.json").write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
