"""Build the immutable OMNIA+ICDE V3 presentation archive from already-computed HPC outputs.

Preparation only. Nothing here runs OMNIA, rule mining, TransE, an LLM or any training. It
  * reads the sha-verified campaign import (icde_import_v1) and the archived HPC adaptation
    bundles already on this machine (read-only),
  * joins archived adaptation runs back to exact triples through the research canonical id
    (sha256 of the JSON list [h, r, t]) over the CoDEx-M labelled splits,
  * verifies recorded rule bodies against the training graph (indexed membership, no mining),
  * recomputes report arithmetic from archived files only (counts, hits, AP from recorded scores)
    and records any mismatch instead of fixing it,
  * writes archive_manifest.json, archive_coverage.json, archive_audit.csv,
    paper_results_matched.csv, GUIDED_CASES.json and adaptation records.

Usage: python scripts/build_icde_archive.py [--out DIR]
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import sys
import tarfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.icde_archive import paths  # noqa: E402
from backend.app.icde_archive.evidence import rule_paths, parse_rule_id  # noqa: E402
from backend.app.icde.dataset_store import DatasetStore  # noqa: E402  (numpy/pandas only)

DATASETS = ["WD-singer", "NELL23K", "FB15K-237-10", "FB15K-237-20", "FB15K-237-50", "FB15K-237", "CoDEx-S", "CoDEx-M", "WN18RR", "CoDEx-L"]
ARMS = ["A0_cluster", "V1_matched", "RULE_only", "S7_adaptive"]


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def canonical_triple_id(h: str, r: str, t: str) -> str:
    """Same definition as feedback_next/ids.py::canonical_triple_id (copied, not imported)."""
    payload = json.dumps([str(h).strip(), str(r).strip(), str(t).strip()], ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def average_precision(scores: np.ndarray, y: np.ndarray) -> float:
    o = np.argsort(-scores, kind="mergesort")
    yy = y[o]
    tp = np.cumsum(yy)
    k = np.arange(1, len(yy) + 1)
    return float((tp / k)[yy == 1].sum() / max(1, int(yy.sum())))


def rel(p: Path) -> str:
    """Path relative to the 'omnia folders' root, so no user-specific prefix leaks into exports."""
    try:
        return str(p.resolve().relative_to(paths.FOLDERS.resolve())).replace("\\", "/")
    except ValueError:
        return p.name


# ------------------------------------------------------------------ audit rows
AUDIT: List[Dict[str, Any]] = []


def audit(ds: str, check: str, status: str, detail: Any = "") -> None:
    AUDIT.append({"dataset": ds, "check": check, "status": status, "detail": json.dumps(detail, default=str) if not isinstance(detail, str) else detail})


# ------------------------------------------------------------------ per dataset
def dataset_section(ds: str) -> Tuple[Dict[str, Any], Dict[str, Any], List[Dict[str, Any]]]:
    root = paths.IMPORT_DIR / "datasets" / ds
    st = DatasetStore(ds, root)  # verifies every imported file against its manifest sha256
    m = st.manifest
    ev = st.evaluation
    df = st.candidates.copy()
    for c in ("in_topB",):
        df[c] = df[c].astype(bool)
    by_arm = {a: df[df["arm"] == a] for a in ARMS}
    present = {a: (ev.get("arms", {}).get(a, {}).get("status") == "PRESENT") for a in ARMS}

    # ---- generation records
    gen: Dict[str, Any] = {}
    for a in ARMS:
        x = by_arm[a]
        info = ev.get("arms", {}).get(a, {})
        gen[a] = {
            "status": info.get("status", "MISSING"),
            "run_id": info.get("run_id"),
            "config_hash": info.get("config_hash"),
            "n_topB": int(x["in_topB"].sum()) if len(x) else None,
            "n_pool": int(len(x)) if len(x) else None,
            "generated_union": (info.get("generation") or {}).get("generated_union"),
        }
        if len(x):
            dup = int(x.duplicated(["head", "relation", "tail"]).sum())
            audit(ds, f"{a}: no duplicate triples in stored pool", "PASS" if dup == 0 else "FAIL", {"duplicates": dup})
            ranks = x.loc[x["in_topB"], "topB_rank"].dropna().astype(int).sort_values().tolist()
            ok = ranks == list(range(1, len(ranks) + 1))
            audit(ds, f"{a}: top-B ranks are 1..B without gaps", "PASS" if ok else "FAIL", {"n": len(ranks)})
            hh = np.array([st.e2i.get(h, -1) for h in x["head"]])
            rr = np.array([st.r2i.get(r, -1) for r in x["relation"]])
            tt = np.array([st.e2i.get(t, -1) for t in x["tail"]])
            known = (hh >= 0) & (rr >= 0) & (tt >= 0)
            obs = int(st.has_many(hh[known], rr[known], tt[known]).sum()) if known.any() else 0
            audit(ds, f"{a}: no observed training triple among stored candidates", "PASS" if obs == 0 else "FAIL", {"observed": obs})
            audit(ds, f"{a}: candidate ids in training vocabulary", "PASS" if bool(known.all()) else "WARN", {"unknown": int((~known).sum())})

    # ---- structural (S7 pool, TransE distance recorded by the campaign)
    sm = m.get("structural_model") or {}
    thr = sm.get("threshold")
    s7 = by_arm["S7_adaptive"]
    scored = s7[s7["transe_l2"].notna()] if len(s7) else s7
    struct = {"state": "missing", "reason": "no S7 scoring pool in the campaign", "n_scored": 0}
    if len(scored):
        kept = int((scored["transe_l2"] < thr).sum()) if thr is not None else None  # research rule: eligible & transe_l2 < threshold
        rec_kept = None
        src = (m.get("source_artifacts") or {})
        # n_kept recorded by the run (S7 result.json), when the campaign copy is reachable
        s7_result = paths.CAMPAIGN / "runs_full" / ds / "seed42" / "S7_adaptive" / "result.json"
        if s7_result.exists():
            rec_kept = (json.loads(s7_result.read_text(encoding="utf-8")).get("transe") or {}).get("n_kept")
        struct = {
            "state": "recorded",
            "track": "S7_adaptive scoring pool (TransE distance recorded by the campaign)",
            "n_scored": int(len(scored)),
            "threshold": thr,
            "comparison": "research rule: transe_keep = eligible & (transe_l2 < threshold); lower distance = more plausible",
            "keep_decision_recorded": False,
            "keep_note": "the saved pool rows carry distances but not the run's keep flag, and applying the recorded rule to the saved rows does not reproduce the run's n_kept; the demo shows distance and threshold, never a keep/filter decision",
            "n_kept_from_threshold": kept,
            "n_kept_recorded": rec_kept,
            "checkpoint_fingerprint": sm.get("config_fingerprint"),
            "threshold_policy": sm.get("threshold_policy"),
        }
        audit(ds, "structural: rule applied to saved rows reproduces the run's n_kept", "PASS" if rec_kept is None or rec_kept == kept else "MISMATCH", {"from_saved_rows": kept, "recorded": rec_kept})
    else:
        audit(ds, "structural: S7 TransE scores recorded", "MISSING", "no S7_adaptive scoring pool")

    # ---- semantic (LLM traces, V1 top-40 in rank order, ungated)
    llm = st.llm_records
    sem_rows = list(llm.values()) if isinstance(llm, dict) else []
    sem = {"state": "missing", "reason": "no llm_traces.jsonl in the campaign", "n": 0}
    if sem_rows:
        verdicts: Dict[str, int] = {}
        mism = 0
        for r in sem_rows:
            verdicts[r.get("verdict") or "none"] = verdicts.get(r.get("verdict") or "none", 0) + 1
            p = r.get("prompt") or ""
            if "Triple: (" in p:
                inner = p.split("Triple: (", 1)[1].split(")", 1)[0]
                if [x.strip() for x in inner.split(",")] != [r["head"], r["relation"], r["tail"]]:
                    mism += 1
        sem = {
            "state": "recorded",
            "track": "LLM traces for the top-40 OMNIA+ (V1) candidates in rank order, not gated by TransE",
            "n": len(sem_rows),
            "model": sorted({r.get("model") for r in sem_rows if r.get("model")}),
            "verdicts": verdicts,
            "prompt_identifier_mismatch": mism,
            "retrieved_context_recorded": False,
            "context_note": "prompts carry provenance identifiers (sources, rule_id, confidence, rt_freq); no retrieved graph context was saved",
        }
        audit(ds, "semantic: prompt identifiers equal canonical triple", "PASS" if mism == 0 else "WARN", {"mismatches": mism})

    # ---- coverage / intersections on the exact triple keys
    def keys(frame: pd.DataFrame) -> set:
        return set(zip(frame["head"], frame["relation"], frame["tail"]))

    v1_top = by_arm["V1_matched"][by_arm["V1_matched"]["in_topB"]]
    a0_top = by_arm["A0_cluster"][by_arm["A0_cluster"]["in_topB"]]
    k_v1, k_a0 = keys(v1_top), keys(a0_top)
    k_struct = keys(scored) if len(scored) else set()
    k_sem = {(r["head"], r["relation"], r["tail"]) for r in sem_rows}

    # recorded rule bodies verified against the training graph (top-B rows with a rule id)
    l1_rows = v1_top[v1_top["rule_id"].fillna("").astype(str).str.len() > 0]
    verified, unverified, malformed = set(), 0, 0
    for row in l1_rows.itertuples(index=False):
        rp = parse_rule_id(str(row.rule_id))
        if rp is None:
            malformed += 1
            continue
        res = rule_paths(st, row.head, row.tail, rp["body"], limit=1)
        if res["total"] > 0:
            verified.add((row.head, row.relation, row.tail))
        else:
            unverified += 1
    audit(ds, "V1 top-B: recorded rule body has an observed 2-hop path in the training graph", "PASS" if unverified == 0 and malformed == 0 else "WARN",
          {"with_rule": int(len(l1_rows)), "verified": len(verified), "no_path": unverified, "malformed_rule_id": malformed})

    cov = {
        "dataset": ds,
        "dataset_version": st.version,
        "graph_sha256": m.get("graph_sha256_sorted_train"),
        "generation": {"A0_topB": len(k_a0), "V1_topB": len(k_v1), "A0_pool": gen["A0_cluster"]["n_pool"], "V1_pool": gen["V1_matched"]["n_pool"],
                       "generated_union_V1": gen["V1_matched"]["generated_union"], "note": "generated_union is run metadata; only the stored pool (≤ P) and top-B are enumerable"},
        "structural_scored": len(k_struct),
        "semantic_assessed": len(k_sem),
        "V1_topB_with_structural": len(k_v1 & k_struct),
        "V1_topB_with_semantic": len(k_v1 & k_sem),
        "A0_topB_with_structural": len(k_a0 & k_struct),
        "structural_and_semantic": len(k_struct & k_sem),
        "V1_topB_structural_and_semantic": len(k_v1 & k_struct & k_sem),
        "V1_topB_with_rule": int(len(l1_rows)),
        "V1_topB_rule_path_verified": len(verified),
        "complete_chain_same_candidate": sorted(["\t".join(k) for k in (k_v1 & k_struct & k_sem & verified)]),
    }

    # ---- guided candidates: chosen by available evidence only (never by reference labels)
    cases: List[Dict[str, Any]] = []
    def lab(e: str) -> Optional[str]:
        return st.entity_label(e)
    pool = v1_top.sort_values("topB_rank")
    for row in pool.itertuples(index=False):
        k = (row.head, row.relation, row.tail)
        if k in verified and k in k_sem and lab(row.head) and lab(row.tail):
            cases.append({"kind": "generation+rule+llm", "triple": list(k), "v1_rank": int(row.topB_rank), "labels": [lab(row.head), st.relation_label(row.relation), lab(row.tail)],
                          "has_structural": k in k_struct, "reason": "best-ranked OMNIA+ top-B candidate with a verified rule path, a recorded LLM trace and labelled endpoints"})
            break
    if len(scored):
        srow = scored.sort_values("topB_rank" if scored["topB_rank"].notna().any() else "pool_rank").iloc[0]
        cases.append({"kind": "structural-sample", "triple": [srow["head"], srow["relation"], srow["tail"]], "track": "S7_adaptive scoring pool",
                      "transe_l2": float(srow["transe_l2"]), "threshold": thr, "reason": "first row of the archived S7 structural sample (independent track)"})
    if k_v1 & k_struct & k_sem:
        k = sorted(k_v1 & k_struct & k_sem)[0]
        cases.append({"kind": "complete-chain", "triple": list(k), "reason": "same candidate has generation, recorded TransE and recorded LLM evidence"})

    # ---- evaluation, strict pairs (same dataset version, campaign, seed, B, P)
    arms_ev = ev.get("arms", {})
    def arm_metrics(a: str) -> Dict[str, Any]:
        x = arms_ev.get(a, {})
        hb = x.get("hits_at_B") or {}
        return {"status": x.get("status", "MISSING"), "run_id": x.get("run_id"), "config_hash": x.get("config_hash"),
                "hits_recorded": hb.get("hits_at_B_count"), "hits_recomputed": x.get("hits_at_B_recomputed"),
                "B": hb.get("B"), "eligible": hb.get("hidden"), "n_topB": x.get("n_topB")}
    a0, v1 = arm_metrics("A0_cluster"), arm_metrics("V1_matched")
    eligible = ev.get("eligible_reference_positives")
    pair_ok = (a0["status"] == "PRESENT" and v1["status"] == "PRESENT" and a0["B"] == v1["B"] == ev.get("budget_B")
               and a0["n_topB"] == v1["n_topB"] == ev.get("budget_B") and a0["eligible"] == v1["eligible"] == eligible)
    mism = [n for n, x in (("A0", a0), ("V1", v1)) if x["hits_recorded"] is not None and x["hits_recomputed"] is not None and x["hits_recorded"] != x["hits_recomputed"]]
    pair = {
        "dataset": ds, "dataset_version": st.version, "regime": m.get("regime"), "campaign": paths.CAMPAIGN.name, "seed": m.get("seed"),
        "B": ev.get("budget_B"), "P": ev.get("scoring_pool_cap"), "eligible": eligible,
        "A0_run": a0["run_id"], "V1_run": v1["run_id"],
        "A0_hits": a0["hits_recorded"] if pair_ok else None, "V1_hits": v1["hits_recorded"] if pair_ok else None,
        "A0_hits_recomputed": a0["hits_recomputed"], "V1_hits_recomputed": v1["hits_recomputed"],
        "status": ("matched" if pair_ok and not mism else "mismatch_recorded_vs_recomputed" if pair_ok else "incompatible_or_missing"),
    }
    if pair["status"] == "matched":
        pair["delta_hits"] = v1["hits_recorded"] - a0["hits_recorded"]
        pair["A0_recall"] = a0["hits_recorded"] / eligible if eligible else None
        pair["V1_recall"] = v1["hits_recorded"] / eligible if eligible else None
    audit(ds, "evaluation: A0 vs V1 strict pair (same version, seed, B, P, eligible)", "PASS" if pair["status"] == "matched" else "WARN", pair["status"])

    s7 = arms_ev.get("S7_adaptive", {})
    s7_track = {"state": "missing", "reason": "S7 artifacts missing in the campaign"}
    if s7.get("status") == "PRESENT":
        fb = s7.get("feedback") or {}
        s7_track = {"state": "recorded", "run_id": s7.get("run_id"), "oracle": "simulated labels (p_review_mix_v1)", "residual_status": fb.get("residual_status"),
                    "test_hits_topB_before": fb.get("test_hits_topB_before"), "test_hits_topB_after": fb.get("test_hits_topB_after"),
                    "regeneration": fb.get("regeneration"), "n_resolved": fb.get("n_resolved"),
                    "note": "graph regeneration with simulated oracle labels on a fixed evaluation pool; not embedding adaptation"}

    section = {
        "id": ds, "dataset_version": st.version, "regime": m.get("regime"), "family": m.get("family"),
        "graph_sha256": m.get("graph_sha256_sorted_train"), "split_counts_dedup": m.get("split_counts_dedup"),
        "eligible_reference_positives": eligible, "n_entities": m.get("n_entities_train"), "n_relations": m.get("n_relations_train"),
        "run": {"campaign": paths.CAMPAIGN.name, "seed": m.get("seed"), "B": ev.get("budget_B"), "P": ev.get("scoring_pool_cap")},
        "generation": gen, "structural": struct, "semantic": sem, "s7_track": s7_track,
        "missing_artifacts": (m.get("capabilities") or {}).get("missing_artifacts", []),
        "label_coverage": {"entities": len(st.ent_labels), "relations": len(st.rel_labels), "of_entities": st.nE, "of_relations": st.nR, "source": st.label_source},
        "import_manifest_sha256": sha256_file(root / "manifest.json"),
    }
    return section, cov, [pair] + [{"_cases": cases}]


# ------------------------------------------------------------------ adaptation records
def load_codex_m_id_map() -> Dict[str, Tuple[str, str, str, int]]:
    out: Dict[str, Tuple[str, str, str, int]] = {}
    for name, y in (("valid.tsv", 1), ("valid_negatives.tsv", 0), ("test.tsv", 1), ("test_negatives.tsv", 0)):
        p = paths.CODEX_M_LABELED / name
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if len(parts) >= 3:
                out[canonical_triple_id(*parts[:3])] = (parts[0], parts[1], parts[2], y)
    return out


def write_record(out_dir: Path, rec_id: str, summary: Dict[str, Any], events: List[Dict[str, Any]], z: Dict[str, np.ndarray],
                 idmap: Dict[str, Tuple[str, str, str, int]], meta: Dict[str, Any]) -> Dict[str, Any]:
    rdir = out_dir / rec_id
    rdir.mkdir(parents=True, exist_ok=True)
    ids = [str(x) for x in z["ids"]]
    s0, s1, y = np.asarray(z["scores0"], float), np.asarray(z["scores1"], float), np.asarray(z["y"], int)
    rank0 = np.empty(len(s0), int); rank0[np.argsort(-s0, kind="mergesort")] = np.arange(1, len(s0) + 1)
    rank1 = np.empty(len(s1), int); rank1[np.argsort(-s1, kind="mergesort")] = np.arange(1, len(s1) + 1)
    trip = [idmap.get(i) for i in ids]
    probes = pd.DataFrame({
        "canonical_id": ids,
        "head": [t[0] if t else None for t in trip], "relation": [t[1] if t else None for t in trip], "tail": [t[2] if t else None for t in trip],
        "label": y, "score_before": s0, "score_after": s1, "rank_before": rank0, "rank_after": rank1,
    })
    rid = [str(x) for x in z.get("review_ids", [])]
    ry = list(np.asarray(z.get("review_y", []), int))
    dec = {e.get("canonical_id"): e.get("decision") for e in events}
    rt = [idmap.get(i) for i in rid]
    review = pd.DataFrame({"canonical_id": rid, "head": [t[0] if t else None for t in rt], "relation": [t[1] if t else None for t in rt],
                           "tail": [t[2] if t else None for t in rt], "label": ry, "decision": [dec.get(i) for i in rid]})
    review.to_parquet(rdir / "review.parquet", index=False)
    ap0, ap1 = average_precision(s0, y), average_precision(s1, y)
    rec0, rec1 = summary.get("pr_auc_0_unreviewed"), summary.get("pr_auc_1_unreviewed")
    overlap = len(set(ids) & set(rid))
    d = s1 - s0
    fin = np.isfinite(d)
    stats = {
        "n_valid": int(fin.sum()),
        "mean_delta": float(d[fin].mean()) if fin.any() else None,
        "mean_delta_positives": float(d[fin & (y == 1)].mean()) if (fin & (y == 1)).any() else None,
        "mean_delta_negatives": float(d[fin & (y == 0)].mean()) if (fin & (y == 0)).any() else None,
        "pearson_before_after": float(np.corrcoef(s0[fin], s1[fin])[0, 1]) if fin.sum() > 2 and np.std(s0[fin]) > 0 and np.std(s1[fin]) > 0 else None,
        "n_unchanged": int((d[fin] == 0).sum()),
        "n_rank_improved": int((rank1 < rank0).sum()), "n_rank_worse": int((rank1 > rank0).sum()),
        "max_abs_delta": float(np.abs(d[fin]).max()) if fin.any() else None,
    }
    probes["delta"] = d
    probes.to_parquet(rdir / "probes.parquet", index=False)
    rec = {
        "id": rec_id, "level": "candidate", "dataset": "CoDEx-M", **meta,
        "budget": summary.get("budget"), "seed": summary.get("seed"),
        "mode_requested": summary.get("mode_requested"), "mode_honest": summary.get("mode_honest") or (summary.get("update") or {}).get("mode"),
        "update_status": (summary.get("update") or {}).get("status"), "optimizer": summary.get("optimizer"),
        "start_checkpoint_sha256": summary.get("start_sha256") or summary.get("start_checkpoint_sha256"),
        "n_accept": summary.get("n_accept"), "n_reject": summary.get("n_reject"),
        "eval": {"split": meta.get("eval_split"), "n": int(len(ids)), "n_positive": int(y.sum()),
                 "ap_before": rec0, "ap_after": rec1, "delta_ap_pp": (100.0 * (rec1 - rec0)) if rec0 is not None and rec1 is not None else None,
                 "ap_before_recomputed": ap0, "ap_after_recomputed": ap1,
                 "ap_check": bool(rec0 is not None and abs(ap0 - rec0) < 1e-6 and rec1 is not None and abs(ap1 - rec1) < 1e-6),
                 "ap_max_abs_diff": max(abs(ap0 - rec0), abs(ap1 - rec1)) if rec0 is not None and rec1 is not None else None},
        "probe_stats": stats,
        "probes_mapped_to_triples": int(sum(t is not None for t in trip)), "review_mapped_to_triples": int(sum(t is not None for t in rt)),
        "review_probe_overlap": overlap,
        "score_convention": "TransE plausibility score recorded by the run; higher = more plausible (AP recomputed from these scores equals the recorded AP)",
        "forgetting": summary.get("forgetting"), "roles": summary.get("roles"),
        "files": {"probes": f"adaptation/{rec_id}/probes.parquet", "review": f"adaptation/{rec_id}/review.parquet"},
    }
    audit("CoDEx-M", f"adaptation {rec_id}: AP recomputed from recorded scores equals recorded AP", "PASS" if rec["eval"]["ap_check"] else "FAIL",
          {"ap0": [rec0, ap0], "ap1": [rec1, ap1]})
    audit("CoDEx-M", f"adaptation {rec_id}: reviewed triples disjoint from probe set", "PASS" if overlap == 0 else "FAIL", {"overlap": overlap})
    return rec


def adaptation_records(out: Path) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    idmap = load_codex_m_id_map()
    recs: List[Dict[str, Any]] = []
    missing: List[Dict[str, Any]] = []
    adir = out / "adaptation"
    adir.mkdir(parents=True, exist_ok=True)
    # 1. corrected disjoint-roles protocol, 30 HPC runs (candidate level)
    tgz = paths.ICDE_EVIDENCE / "results" / "icde_corrected_runs.tgz"
    if tgz.exists():
        with tarfile.open(tgz, "r:gz") as tf:
            members = {m.name: m for m in tf.getmembers() if m.isfile()}
            run_dirs = sorted({n.rsplit("/", 1)[0] for n in members if n.endswith("/summary.json")})
            for rd in run_dirs:
                def read(name: str) -> bytes:
                    return tf.extractfile(members[f"{rd}/{name}"]).read()
                summary = json.loads(read("summary.json"))
                events = json.loads(read("feedback_events.json"))
                z = dict(np.load(io.BytesIO(read("scores.npz")), allow_pickle=True))
                parts = rd.split("/")
                seed, mode, bud = parts[4], parts[6], parts[8]
                rec_id = f"corrected-{seed}-{mode}-{bud}".replace("_", "-")
                meta = {"family": "icde_corrected_disjoint_roles", "protocol": summary.get("protocol"), "source": f"{rel(tgz)}::{rd}",
                        "source_sha256": sha256_bytes(read("summary.json")), "eval_split": "official CoDEx-M test (positives + negatives), retrospective",
                        "caveat": summary.get("caveat"), "review_source": "labelled CoDEx-M review pool (simulated reviewer from benchmark labels)"}
                recs.append(write_record(adir, rec_id, summary, events, z, idmap, meta))
    else:
        missing.append({"artifact": "icde_corrected_runs.tgz", "expected": rel(tgz)})
    # 2. historical transe_feedback_repro_v2 seed 42 (candidate level)
    for mode in ("distill", "rejected_only"):
        b = paths.ICDE_EVIDENCE / "results" / "historical_seed42_npz" / mode
        if (b / "summary.json").exists():
            summary = json.loads((b / "summary.json").read_text(encoding="utf-8"))
            events = json.loads((b / "feedback_events.json").read_text(encoding="utf-8"))
            z = dict(np.load(b / "scores.npz", allow_pickle=True))
            rec_id = f"historical-v2-seed42-{mode}".replace("_", "-")
            meta = {"family": "transe_feedback_repro_v2 (historical)", "protocol": summary.get("protocol"), "source": rel(b),
                    "source_sha256": sha256_file(b / "summary.json"), "eval_split": "CoDEx-M test (positives + negatives)",
                    "caveat": "older protocol; start checkpoint differs from the corrected protocol", "review_source": "labelled CoDEx-M review pool"}
            recs.append(write_record(adir, rec_id, summary, events, z, idmap, meta))
    # 3. V5 calibrated_signed selection lock (aggregate only)
    lock_p = paths.V5_LOCK
    if lock_p.exists():
        lock = json.loads(lock_p.read_text(encoding="utf-8"))
        agg = lock.get("aggregation") or {}
        recs.append({
            "id": "v5-lock-calibrated-signed", "level": "aggregate", "dataset": "CoDEx-M", "family": "feedback_update_v4 calibrated_signed (V5 selection lock)",
            "protocol": "dev selection over review seeds 42-44", "source": rel(lock_p), "source_sha256": sha256_file(lock_p),
            "start_checkpoint_sha256": lock.get("ckpt_sha256"), "config": lock.get("v4_config"), "calibration": lock.get("calib"),
            "chosen_method": lock.get("chosen_method"), "gate": lock.get("gate"), "passed_gate": lock.get("passed_gate"),
            "methods": {k: {"n_review_seeds": v.get("n"), "review_seeds": v.get("review_seeds"), "mean_delta_ap_pp": v.get("mean_delta_ap_pp"),
                            "mean_dc200": v.get("mean_dc200"), "mean_dc500": v.get("mean_dc500"), "mean_dc1000": v.get("mean_dc1000")} for k, v in agg.items()},
            "eval": {"split": "D_dev (labelled CoDEx-M valid, ICDE roles)", "delta_ap_pp": (agg.get("calibrated_signed") or {}).get("mean_delta_ap_pp")},
            "candidate_level_available": False,
            "missing_reason": "per-triple scores of the V5 runs are not on this machine (runs_pointers only)",
        })
        missing.append({"artifact": "V5 calibrated_signed per-run scores (reviewed batch, probe scores before/after)", "expected": "HPC runs referenced by V5 MATCHED_ROWS_POINTER.json / runs_pointers",
                        "why": "candidate-level playback of the selected objective"})
    v5b = paths.V5B_TGZ
    if v5b.exists():
        with tarfile.open(v5b, "r:gz") as tf:
            for mem in tf.getmembers():
                if mem.isfile() and "/analysis/TRANSFER_" in mem.name:
                    t = json.loads(tf.extractfile(mem).read())
                    name = mem.name.rsplit("/", 1)[1].replace(".json", "")
                    recs.append({"id": f"v5-{name.lower().replace('_', '-')}", "level": "aggregate", "dataset": "CoDEx-M",
                                 "family": "feedback_update_v4 calibrated_signed (V5 transfer analysis)", "source": f"{rel(v5b)}::{mem.name}",
                                 "source_sha256": sha256_bytes(tf.extractfile(mem).read()), "method": t.get("method"),
                                 "eval": {"split": "D_dev", "delta_ap_pp": t.get("delta_ap_pp")}, "transfer": t.get("transfer"),
                                 "candidate_level_available": False, "missing_reason": "aggregate file only"})
    missing.append({"artifact": "paper's earlier retrospective +2.09 pp adaptation result", "expected": "unknown run directory", "why": "the paper cites it; no source record was found locally"})
    return recs, missing


# ------------------------------------------------------------------ main
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(paths.ARCHIVE_DIR))
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    sections, coverage, pairs, cases = [], {}, [], {}
    for ds in DATASETS:
        try:
            sec, cov, rest = dataset_section(ds)
        except Exception as exc:  # recorded, not hidden
            audit(ds, "dataset import verified", "FAIL", f"{type(exc).__name__}: {exc}")
            sections.append({"id": ds, "integrity": "FAILED", "error": str(exc)})
            continue
        sections.append(sec)
        coverage[ds] = cov
        pairs.append(rest[0])
        cases[ds] = rest[1]["_cases"]
        print(ds, "ok", json.dumps({k: cov[k] for k in ("V1_topB_with_structural", "V1_topB_with_semantic", "V1_topB_rule_path_verified")}))
    recs, missing = adaptation_records(out)
    # dataset-level missing artifacts
    for s in sections:
        for f in s.get("missing_artifacts", []) or []:
            missing.append({"artifact": f"{s['id']}: {f}", "expected": f"{paths.CAMPAIGN.name}/runs_full/{s['id']}/...", "why": "campaign run incomplete for this stage"})
        if s.get("structural", {}).get("state") == "recorded":
            n_v1 = coverage[s["id"]]["V1_topB_with_structural"]
            if n_v1 < 200:
                missing.append({"artifact": f"{s['id']}: TransE scores for OMNIA+ top-B candidates", "expected": "a structural run scoring the V1 top-B (not produced by the campaign)",
                                "why": f"only {n_v1}/200 V1 top-B triples are in the S7 scoring pool"})

    (out / "adaptation" / "records.json").write_text(json.dumps(recs, indent=1, default=str), encoding="utf-8")
    (out / "archive_coverage.json").write_text(json.dumps(coverage, indent=1), encoding="utf-8")
    (out / "GUIDED_CASES.json").write_text(json.dumps({"selection_rule": "available evidence only (no reference labels)", "cases": cases,
                                                       "scenario2_default_record": "corrected-seed42-distill-bud-100"}, indent=1), encoding="utf-8")
    with open(out / "paper_results_matched.csv", "w", newline="", encoding="utf-8") as f:
        cols = ["dataset", "dataset_version", "regime", "campaign", "seed", "B", "P", "eligible", "A0_run", "V1_run", "A0_hits", "V1_hits",
                "A0_hits_recomputed", "V1_hits_recomputed", "delta_hits", "A0_recall", "V1_recall", "status"]
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for p in pairs:
            w.writerow({c: p.get(c) for c in cols})
    (out / "missing_hpc_artifacts.json").write_text(json.dumps(missing, indent=1), encoding="utf-8")
    with open(out / "archive_audit.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["dataset", "check", "status", "detail"])
        w.writeheader()
        w.writerows(AUDIT)
    # manifest last: hashes every archive file it lists
    files = {}
    for p in sorted(out.rglob("*")):
        if p.is_file() and p.name != "archive_manifest.json":
            files[str(p.relative_to(out)).replace("\\", "/")] = {"sha256": sha256_file(p), "bytes": p.stat().st_size}
    archive_id = sha256_bytes(json.dumps(files, sort_keys=True).encode())[:16]
    manifest = {
        "archive_id": archive_id, "archive_version": "icde_archive_v3", "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source_kind": "HPC_ARCHIVE", "campaign": paths.CAMPAIGN.name, "import_version": paths.IMPORT_DIR.name,
        "policy": "recorded results only; no model execution at presentation time",
        "datasets": sections, "adaptation_records": [{"id": r["id"], "level": r["level"], "family": r["family"]} for r in recs],
        "files": files, "audit_summary": {s: sum(1 for x in AUDIT if x["status"] == s) for s in ("PASS", "WARN", "MISMATCH", "FAIL", "MISSING")},
        "build_seconds": round(time.time() - t0, 1),
    }
    (out / "archive_manifest.json").write_text(json.dumps(manifest, indent=1, default=str), encoding="utf-8")
    print("archive", archive_id, manifest["audit_summary"], "records", len(recs), "missing", len(missing), f"{manifest['build_seconds']} s")
    return 1 if manifest["audit_summary"]["FAIL"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
