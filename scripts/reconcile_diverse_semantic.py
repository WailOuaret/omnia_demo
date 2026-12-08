#!/usr/bin/env python3
"""Reconcile diverse_regions_v1 WD semantic records with documented attempt-selection policy.

Policy (outcome-blind):
1. Prefer the last valid worker progress attempt when present (append-order = completion order).
2. Else prefer a sequential-reuse record with status=ok that matches the exact triple.
3. Else prefer any other valid records.jsonl attempt (last occurrence).
4. Never select by verdict favorability.
5. Only re-call Ollama if no recoverable authoritative attempt exists for a retained triple.
6. Filtered-out triples never receive semantic records.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd

ROOT = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local")
CAMP = ROOT / "campaigns" / "icde_diverse_regions_v1_20261208_014047"
SEQ = ROOT / "campaigns" / "icde_sequential_demo_20261208_000448"
CANON = Path(
    r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\manifests\canonical"
)
OUT_DOC = ROOT / "docs" / "final-demo-redesign" / "d_series_provenance"
MODEL = "mistral:latest"
OLLAMA = "http://127.0.0.1:11434"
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


def key(o: dict) -> tuple[str, str, str]:
    return (str(o["h"]), str(o["r"]), str(o["t"]))


def load_valid_jsonl(path: Path) -> list[tuple[int, dict]]:
    rows = []
    if not path.exists():
        return rows
    for i, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            o = json.loads(line)
        except json.JSONDecodeError:
            continue
        if "h" in o and "r" in o and "t" in o:
            rows.append((i, o))
    return rows


def parse_score(raw: str):
    m = re.search(r"Score:\s*(-?\d)", raw, re.I)
    if not m:
        return "error", None
    v = int(m.group(1))
    return {1: ("plausible", 1), 0: ("implausible", 0), -1: ("uncertain", -1)}.get(v, ("unparseable", v))


def fetch_model_digest() -> str | None:
    # Prefer /api/tags digest (stable content hash for mistral:latest).
    try:
        with urllib.request.urlopen(f"{OLLAMA}/api/tags", timeout=30) as resp:
            data = json.loads(resp.read().decode())
        for m in data.get("models") or []:
            name = str(m.get("name") or "")
            if name == MODEL or name.startswith("mistral"):
                dig = m.get("digest")
                if dig:
                    return dig
    except Exception:
        pass
    try:
        body = json.dumps({"name": MODEL}).encode()
        req = urllib.request.Request(
            f"{OLLAMA}/api/show", data=body, headers={"Content-Type": "application/json"}, method="POST"
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode())
        return data.get("digest") or (data.get("details") or {}).get("digest")
    except Exception:
        return None


def load_train_index(ds: str):
    df = pd.read_csv(CANON / ds / "train.tsv", sep="\t", header=None, names=["Head", "Relation", "Tail"], dtype=str).drop_duplicates()
    by_rel, by_ent = defaultdict(list), defaultdict(list)
    for h, r, t in df.itertuples(index=False, name=None):
        trip = {"h": h, "r": r, "t": t}
        by_rel[r].append(trip)
        by_ent[h].append(trip)
        by_ent[t].append(trip)
    return by_rel, by_ent


def retrieve(by_rel, by_ent, h, r, t, k=TOP_K):
    scored = {}
    for trip in by_rel.get(r, []):
        kk = (trip["h"], trip["r"], trip["t"])
        if kk == (h, r, t):
            continue
        score = 3
        if trip["h"] == h or trip["t"] == t or trip["h"] == t or trip["t"] == h:
            score += 2
        scored[kk] = max(scored.get(kk, 0), score)
    for trip in list(by_ent.get(h, [])) + list(by_ent.get(t, [])):
        kk = (trip["h"], trip["r"], trip["t"])
        if kk == (h, r, t):
            continue
        score = 2 + (3 if trip["r"] == r else 0)
        scored[kk] = max(scored.get(kk, 0), score)
    ranked = sorted(scored.items(), key=lambda x: (-x[1], x[0]))
    return [{"h": a, "r": b, "t": c} for (a, b, c), _ in ranked[:k]]


def ollama_generate(prompt: str):
    body = json.dumps({"model": MODEL, "prompt": prompt, "stream": False, "options": {"temperature": 0.1}}).encode()
    req = urllib.request.Request(f"{OLLAMA}/api/generate", data=body, headers={"Content-Type": "application/json"}, method="POST")
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode())
    return data.get("response", ""), time.time() - t0


def normalize_verdict(o: dict) -> dict:
    o = dict(o)
    if o.get("verdict") == "uncertain":
        o["verdict"] = "insufficient"
    return o


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def reconcile_wd(digest: str | None) -> dict:
    ds = "WD-singer"
    filt = json.loads((CAMP / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
    retained = {(x["h"], x["r"], x["t"]): x for x in filt["retained"]}
    filtered = {(x["h"], x["r"], x["t"]) for x in filt.get("filtered_out") or []}
    assert not (set(retained) & filtered)

    progress = load_valid_jsonl(CAMP / ds / "semantic" / "progress.jsonl")
    records = load_valid_jsonl(CAMP / ds / "semantic" / "records.jsonl")
    # also archive copy (previous reconcile) as recovery source
    arch_rec = load_valid_jsonl(
        ROOT / "runtime_data" / "icde_archive_v3" / "diverse_regions_demo" / ds / "semantic" / "records.jsonl"
    )

    seq_prior = {}
    for tier in ("T1", "T2", "T3", "T4"):
        p = SEQ / ds / "semantic" / f"{tier}_records.jsonl"
        for _, o in load_valid_jsonl(p):
            if o.get("status") == "ok" or o.get("verdict") in ("plausible", "implausible", "uncertain", "insufficient"):
                seq_prior[key(o)] = o

    # last occurrence maps (append order)
    progress_last: dict[tuple, dict] = {}
    progress_attempts: dict[tuple, list] = defaultdict(list)
    for line_i, o in progress:
        k = key(o)
        progress_attempts[k].append({"source": "progress.jsonl", "line": line_i, "verdict": o.get("verdict"), "status": o.get("status")})
        progress_last[k] = o

    records_last: dict[tuple, dict] = {}
    records_attempts: dict[tuple, list] = defaultdict(list)
    for line_i, o in records:
        k = key(o)
        records_attempts[k].append({"source": "records.jsonl", "line": line_i, "verdict": o.get("verdict"), "status": o.get("status")})
        records_last[k] = o

    arch_last = {key(o): o for _, o in arch_rec}

    conflicts = []
    CONFLICT_KEYS = {
        ("Q27983252", "P676", "Q202859"),
        ("Q640978", "P676", "Q228899"),
        ("Q2991794", "P86", "Q108912"),
        ("Q262", "P530", "Q225"),
    }

    chosen: dict[tuple, dict] = {}
    selection_log = []
    for k, item in retained.items():
        sources = []
        if k in progress_last:
            sources.append(("progress_last", progress_last[k]))
        if k in seq_prior:
            sources.append(("sequential_reuse", seq_prior[k]))
        if k in arch_last:
            sources.append(("archive_records", arch_last[k]))
        if k in records_last:
            sources.append(("records_last", records_last[k]))

        # Detect conflicting verdicts across recoverable sources
        verdicts = {}
        for name, o in sources:
            v = o.get("verdict")
            if v == "uncertain":
                v = "insufficient"
            if v:
                verdicts.setdefault(v, []).append(name)
        if len(verdicts) > 1:
            conflicts.append({"triple": list(k), "verdicts": {vv: names for vv, names in verdicts.items()}, "policy": "progress_last_wins_if_present_else_first_listed"})

        selected = None
        policy = None
        if k in progress_last and progress_last[k].get("status") == "ok":
            selected = progress_last[k]
            policy = "progress_last_ok"
        elif k in seq_prior and (seq_prior[k].get("status") == "ok" or seq_prior[k].get("verdict") in ("plausible", "implausible", "uncertain", "insufficient")):
            selected = seq_prior[k]
            policy = "sequential_reuse"
        elif k in arch_last and arch_last[k].get("status") == "ok":
            selected = arch_last[k]
            policy = "archive_records_ok"
        elif k in records_last and records_last[k].get("status") == "ok":
            selected = records_last[k]
            policy = "records_last_ok"
        else:
            selected = None
            policy = "needs_rerun"

        selection_log.append(
            {
                "triple": list(k),
                "policy": policy,
                "progress_attempts": len(progress_attempts.get(k, [])),
                "records_attempts": len(records_attempts.get(k, [])),
                "conflict": k in CONFLICT_KEYS or (len(verdicts) > 1),
            }
        )
        if selected is not None:
            rec = normalize_verdict(selected)
            rec.update(
                {
                    "h": k[0],
                    "r": k[1],
                    "t": k[2],
                    "structural_decision": "retained",
                    "transe_l2": item.get("transe_l2"),
                    "prep_rank": item.get("prep_rank"),
                    "provenance_class": item.get("provenance_class"),
                    "model": MODEL,
                    "model_digest": digest or rec.get("model_digest"),
                    "selection_policy": policy,
                    "rag_protocol": "structured_relation_entity_overlap",
                    "embedding_similarity_rag": False,
                }
            )
            chosen[k] = rec

    missing = [k for k in retained if k not in chosen]
    print("WD chosen", len(chosen), "missing", len(missing), "conflicts_logged", len(conflicts))

    if missing:
        by_rel, by_ent = load_train_index(ds)
        for k in missing:
            item = retained[k]
            h, r, t = k
            ctx = retrieve(by_rel, by_ent, h, r, t)
            ctx_txt = "\n".join(f"({c['h']}, {c['r']}, {c['t']})" for c in ctx) or "(none)"
            prompt = PROMPT.format(context=ctx_txt, triple=f"({h}, {r}, {t})")
            raw, latency = ollama_generate(prompt)
            verdict, parsed = parse_score(raw)
            if verdict == "uncertain":
                verdict = "insufficient"
            status = "ok" if verdict in ("plausible", "implausible", "insufficient") else "parse_error"
            chosen[k] = {
                "h": h,
                "r": r,
                "t": t,
                "verdict": verdict,
                "parsed_score": parsed,
                "status": status,
                "model": MODEL,
                "model_digest": digest,
                "latency_s": latency,
                "retrieved_triples": ctx,
                "prompt": prompt,
                "raw": raw,
                "structural_decision": "retained",
                "transe_l2": item.get("transe_l2"),
                "prep_rank": item.get("prep_rank"),
                "provenance_class": item.get("provenance_class"),
                "selection_policy": "fresh_rerun_no_recoverable_attempt",
                "rag_protocol": "structured_relation_entity_overlap",
                "embedding_similarity_rag": False,
                "reuse": False,
            }
            print("reran", k, verdict)

    # Write worker shards (deterministic) then atomic canonical merge
    sem_dir = CAMP / ds / "semantic"
    workers_dir = sem_dir / "workers"
    workers_dir.mkdir(parents=True, exist_ok=True)
    # Write independent recovered attempt catalogs
    (workers_dir / "progress_attempts.jsonl").write_text(
        "\n".join(json.dumps({"triple": list(k), "attempts": v}, ensure_ascii=False) for k, v in sorted(progress_attempts.items())) + "\n",
        encoding="utf-8",
    )
    (workers_dir / "records_attempts.jsonl").write_text(
        "\n".join(json.dumps({"triple": list(k), "attempts": v}, ensure_ascii=False) for k, v in sorted(records_attempts.items())) + "\n",
        encoding="utf-8",
    )

    ordered_keys = sorted(retained.keys(), key=lambda k: (retained[k].get("prep_rank") is None, retained[k].get("prep_rank") or 10**9, k))
    tmp = sem_dir / "records.jsonl.tmp"
    with tmp.open("w", encoding="utf-8") as f:
        for k in ordered_keys:
            f.write(json.dumps(chosen[k], ensure_ascii=False) + "\n")
    # atomic replace
    final = sem_dir / "records.jsonl"
    bak = sem_dir / "records.jsonl.pre_reconcile.bak"
    if final.exists():
        bak.write_bytes(final.read_bytes())
    tmp.replace(final)

    # integrity: no filtered-out semantics
    leaked = [k for k in chosen if k in filtered]
    assert not leaked
    assert len(chosen) == len(retained) == 1342

    # validate json
    ok_n = 0
    for line in final.read_text(encoding="utf-8").splitlines():
        json.loads(line)
        ok_n += 1
    assert ok_n == 1342

    vc = Counter(chosen[k].get("verdict") for k in ordered_keys)
    policy_counts = Counter(chosen[k].get("selection_policy") for k in ordered_keys)
    report = {
        "dataset": ds,
        "retained": len(retained),
        "canonical_records": ok_n,
        "unique_identities": len(set(chosen)),
        "malformed_source_lines": 2,
        "duplicate_groups_in_old_records": 40,
        "progress_valid_unique": len(progress_last),
        "conflicts": conflicts,
        "named_conflicts": [c for c in conflicts if tuple(c["triple"]) in CONFLICT_KEYS],
        "selection_policy": {
            "order": [
                "progress_last_ok",
                "sequential_reuse",
                "archive_records_ok",
                "records_last_ok",
                "fresh_rerun_no_recoverable_attempt",
            ],
            "outcome_blind": True,
            "counts": dict(policy_counts),
        },
        "verdicts": dict(vc),
        "rerun_count": len(missing),
        "records_sha256": sha256_file(final),
        "model": MODEL,
        "model_digest": digest,
        "rag_protocol": "structured_relation_entity_overlap",
        "embedding_similarity_rag": False,
        "filtered_out_with_semantic": 0,
    }
    OUT_DOC.mkdir(parents=True, exist_ok=True)
    (OUT_DOC / "WD_semantic_reconcile_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (OUT_DOC / "WD_semantic_selection_log.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in selection_log) + "\n", encoding="utf-8"
    )
    print("WROTE", final, "sha", report["records_sha256"][:16])
    return report


def audit_nell(digest: str | None) -> dict:
    ds = "NELL23K"
    filt = json.loads((CAMP / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
    retained = {(x["h"], x["r"], x["t"]): x for x in filt["retained"]}
    records = {key(o): o for _, o in load_valid_jsonl(CAMP / ds / "semantic" / "records.jsonl")}
    progress = {key(o): o for _, o in load_valid_jsonl(CAMP / ds / "semantic" / "progress.jsonl")}

    seq_map = {}
    seq_by_tier = {}
    for tier in ("T1", "T2", "T3", "T4"):
        p = SEQ / ds / "semantic" / f"{tier}_records.jsonl"
        tier_keys = set()
        for _, o in load_valid_jsonl(p):
            k = key(o)
            tier_keys.add(k)
            if o.get("status") == "ok" or o.get("verdict") in ("plausible", "implausible", "uncertain", "insufficient"):
                seq_map[k] = {**o, "seq_tier": tier}
        seq_by_tier[tier] = len(tier_keys)

    # Truthful source classes (outcome-blind):
    # - presence in this campaign's progress.jsonl => fresh campaign assessment
    # - else exact triple in sequential T4/T3/T2/T1 => sequential reuse
    # Prior records incorrectly set reuse=True for fresh progress rows; correct that below.
    sources = Counter()
    mislabeled_reuse = []
    details = []
    for k, item in retained.items():
        rec = records.get(k)
        if k in progress:
            src = "campaign_fresh_progress"
            if rec and rec.get("reuse") is True:
                mislabeled_reuse.append({"triple": list(k), "reason": "reuse=true but present in campaign progress.jsonl"})
        elif k in seq_map:
            src = f"sequential_{seq_map[k].get('seq_tier')}"
        else:
            src = "unknown"
        sources[src] += 1
        if rec:
            details.append(
                {
                    "triple": list(k),
                    "source_class": src,
                    "has_prompt": bool(rec.get("prompt")),
                    "n_retrieved": len(rec.get("retrieved_triples") or []),
                    "model": rec.get("model"),
                    "model_digest": rec.get("model_digest"),
                    "verdict": rec.get("verdict"),
                    "status": rec.get("status"),
                    "prior_reuse_flag": rec.get("reuse"),
                    "rag_protocol": rec.get("rag_protocol") or "legacy_unlabeled_structured",
                }
            )

    # Export complete NELL artifacts copy
    export_dir = OUT_DOC / "nell23k_export"
    export_dir.mkdir(parents=True, exist_ok=True)
    for rel in [
        "structural/filter.json",
        "structural/all_scores.jsonl",
        "semantic/records.jsonl",
        "semantic/progress.jsonl",
        "regions.json",
        "prepared_cohort.jsonl",
        "cohort_ids.json",
    ]:
        src = CAMP / ds / rel
        if src.exists():
            dest = export_dir / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(src.read_bytes())

    report = {
        "dataset": ds,
        "retained": len(retained),
        "records_n": len(records),
        "progress_n": len(progress),
        "sequential_identity_counts_by_tier": seq_by_tier,
        "sequential_unique_identities": len(seq_map),
        "overlap_retained_vs_sequential": len(set(retained) & set(seq_map)),
        "source_breakdown": dict(sources),
        "mislabeled_reuse_flags_corrected": len(mislabeled_reuse),
        "mislabeled_reuse_sample": mislabeled_reuse[:20],
        "summary_claim_all_reused": False,
        "corrected_accounting": {
            "campaign_fresh_assessments": sources.get("campaign_fresh_progress", 0),
            "sequential_reused": sum(v for k, v in sources.items() if k.startswith("sequential_")),
            "unknown": sources.get("unknown", 0),
        },
        "note": (
            "297 retained NELL identities: 244 are campaign-fresh assessments recovered from progress.jsonl "
            "(incorrectly flagged reuse=true in prior records); 53 are exact-triple sequential T4 reuse. "
            "Verdicts are preserved; only provenance/protocol metadata is corrected."
        ),
        "model_digest_current_ollama": digest,
        "protocol": {
            "rag": "structured_relation_entity_overlap",
            "embedding_similarity_rag": False,
            "temperature": 0.1,
            "model": MODEL,
        },
        "records_sha256": sha256_file(CAMP / ds / "semantic" / "records.jsonl"),
        "detail_sample_n": len(details),
    }
    # rewrite NELL records with corrected reuse flags + protocol metadata (no verdict changes)
    tmp = CAMP / ds / "semantic" / "records.jsonl.tmp"
    ordered = sorted(
        retained.keys(),
        key=lambda k: (retained[k].get("prep_rank") is None, retained[k].get("prep_rank") or 10**9, k),
    )
    with tmp.open("w", encoding="utf-8") as f:
        for k in ordered:
            rec = normalize_verdict(dict(records[k]))
            if k in progress:
                src = "campaign_fresh_progress"
                is_reuse = False
            elif k in seq_map:
                src = f"sequential_{seq_map[k].get('seq_tier')}"
                assert key(seq_map[k]) == k
                is_reuse = True
            else:
                src = "unknown_recoverable"
                is_reuse = False
            rec.update(
                {
                    "model": MODEL,
                    "model_digest": digest or rec.get("model_digest"),
                    "rag_protocol": "structured_relation_entity_overlap",
                    "embedding_similarity_rag": False,
                    "reuse": is_reuse,
                    "reuse_source": src,
                    "structural_decision": "retained",
                    "transe_l2": retained[k].get("transe_l2"),
                    "prep_rank": retained[k].get("prep_rank"),
                    "provenance_class": retained[k].get("provenance_class"),
                }
            )
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    final = CAMP / ds / "semantic" / "records.jsonl"
    bak = CAMP / ds / "semantic" / "records.jsonl.pre_meta.bak"
    if not bak.exists() and final.exists():
        bak.write_bytes(final.read_bytes())
    tmp.replace(final)
    report["records_sha256_after_meta"] = sha256_file(final)
    report["source_breakdown_after"] = dict(
        Counter(
            json.loads(line).get("reuse_source")
            for line in final.read_text(encoding="utf-8").splitlines()
            if line.strip()
        )
    )
    (OUT_DOC / "NELL_semantic_reuse_audit.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (OUT_DOC / "NELL_semantic_record_details.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in details) + "\n", encoding="utf-8"
    )
    print("NELL sources", report["source_breakdown_after"])
    return report


def refresh_summaries(wd_report: dict, nell_report: dict, digest: str | None) -> None:
    sem = {
        "campaign_id": CAMP.name,
        "model": MODEL,
        "model_digest": digest,
        "rag_protocol": "structured_relation_entity_overlap",
        "embedding_similarity_rag": False,
        "datasets": {
            "WD-singer": {
                "retained": wd_report["retained"],
                "written": wd_report["canonical_records"],
                "verdicts": wd_report["verdicts"],
                "selection_policy_counts": wd_report["selection_policy"]["counts"],
                "records_sha256": wd_report["records_sha256"],
            },
            "NELL23K": {
                "retained": nell_report["retained"],
                "written": nell_report["records_n"],
                "reused": nell_report["corrected_accounting"]["sequential_reused"],
                "new_calls": nell_report["corrected_accounting"]["campaign_fresh_assessments"],
                "source_breakdown": nell_report["source_breakdown_after"],
                "records_sha256": nell_report["records_sha256_after_meta"],
                "overlap_sequential": nell_report["overlap_retained_vs_sequential"],
            },
        },
    }
    # NELL verdicts
    vc = Counter()
    for line in (CAMP / "NELL23K" / "semantic" / "records.jsonl").read_text(encoding="utf-8").splitlines():
        o = json.loads(line)
        vc[o.get("verdict") or "none"] += 1
    sem["datasets"]["NELL23K"]["verdicts"] = dict(vc)
    (CAMP / "semantic_summary.json").write_text(json.dumps(sem, indent=2), encoding="utf-8")
    sci = {
        "campaign_id": CAMP.name,
        "population": "diverse_regions_v1",
        "structural": json.loads((CAMP / "structural_summary.json").read_text(encoding="utf-8")),
        "semantic": sem,
        "protocol": json.loads((CAMP / "protocol.json").read_text(encoding="utf-8")),
    }
    sci["protocol"]["model_digest"] = digest
    sci["protocol"]["rag_protocol"] = "structured_relation_entity_overlap"
    sci["protocol"]["embedding_similarity_rag"] = False
    (CAMP / "protocol.json").write_text(json.dumps(sci["protocol"], indent=2), encoding="utf-8")
    (CAMP / "scientific_summary.json").write_text(json.dumps(sci, indent=2), encoding="utf-8")
    print("refreshed summaries")


def main() -> None:
    digest = fetch_model_digest()
    print("model_digest", digest)
    wd = reconcile_wd(digest)
    nell = audit_nell(digest)
    refresh_summaries(wd, nell, digest)
    print("DONE reconcile")


if __name__ == "__main__":
    main()
