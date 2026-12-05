#!/usr/bin/env python3
"""Import the demo_readiness_20261201 campaign artifacts for the local OMNIA+ICDE demo.

Reads (never writes) the executed campaign outputs and canonical split files, verifies them,
and writes a compact, versioned, server-side bundle for the demo backend:

    <out>/index.json                       catalog of datasets + capabilities
    <out>/IMPORT_REPORT.json / .md         inventory, schema classes, every integrity check
    <out>/datasets/<ds>/manifest.json      per-run manifest (hashes, configs, stage status, metric defs)
    <out>/datasets/<ds>/graph.npz          observed TRAIN graph only (int-encoded, CSR-ready)
    <out>/datasets/<ds>/labels.json        id -> readable label (with provenance + coverage)
    <out>/datasets/<ds>/candidates.parquet long table: arm x candidate (top-B + scoring pool)
    <out>/datasets/<ds>/llm_records.json   recorded LLM traces matched to candidate ids
    <out>/datasets/<ds>/evaluation.json    recorded + independently recomputed metrics
    <out>/datasets/<ds>/eval/reference.npz evaluation-only reference positives (never used by
                                           generation, evidence selection, RAG or adaptation)

Usage:
    python scripts/import_icde_artifacts.py --dry-run
    python scripts/import_icde_artifacts.py [--datasets WD-singer,NELL23K] [--force]

Nothing here trains a model, calls an LLM, or re-runs the campaign.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import shutil
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

import numpy as np
import pandas as pd

IMPORT_VERSION = "icde_import_v1"
FOLDERS = Path(os.environ.get("OMNIA_FOLDERS", r"C:\Users\wailo\Desktop\omnia folders"))
RESEARCH = FOLDERS / "omnia-research" / "omnia-plus-feedback-next"
CAMPAIGN = RESEARCH / "campaigns" / "demo_readiness_20261201"
RUNS = CAMPAIGN / "runs_full"
CANON = CAMPAIGN / "manifests" / "canonical"
INVENTORY_CSV = CAMPAIGN / "inventory" / "DATASET_INVENTORY.csv"
CODEX_ENT_LABELS = RESEARCH / "datasets" / "codex_s_labeled" / "entities_en.json"
CODEX_REL_LABELS = RESEARCH / "datasets" / "codex_s_labeled" / "relations_en.json"
DEFAULT_OUT = FOLDERS / "omnia-icde-local-data" / IMPORT_VERSION

ARMS = ["A0_cluster", "RULE_only", "V1_matched", "S7_adaptive"]
ARM_LABEL = {
    "A0_cluster": "OMNIA (clustering, L0)",
    "RULE_only": "Rules only (L1)",
    "V1_matched": "OMNIA+ (clustering + rules, matched budget)",
    "S7_adaptive": "OMNIA+ with feedback track (S7)",
}

# Order + family come from the campaign inventory (DacKGR sparse vs public full graphs).
DATASETS: List[Dict[str, str]] = [
    {"id": "WD-singer", "family": "DacKGR", "regime": "sparse"},
    {"id": "NELL23K", "family": "DacKGR", "regime": "sparse"},
    {"id": "FB15K-237-10", "family": "DacKGR", "regime": "sparse"},
    {"id": "FB15K-237-20", "family": "DacKGR", "regime": "sparse"},
    {"id": "FB15K-237-50", "family": "DacKGR", "regime": "sparse"},
    {"id": "FB15K-237", "family": "public", "regime": "full"},
    {"id": "CoDEx-S", "family": "public", "regime": "full"},
    {"id": "CoDEx-M", "family": "public", "regime": "full"},
    {"id": "WN18RR", "family": "public", "regime": "full"},
    {"id": "CoDEx-L", "family": "public", "regime": "full"},
]

# Hyper-parameters the campaign passed to baseline/corrected_transe.train_and_score
# (run_full_e2e_dataset.py defaults + run_v3 signature). Used ONLY to recompute the
# recorded config_fingerprint as a graph-identity check; nothing is trained here.
TRANSE_FP_PARAMS = {"embedding_dim": 50, "epochs": 40, "seed": 42, "lr": 0.05, "p_norm": 1}

METRIC_DEFINITIONS = {
    "hits_at_B": "Number of the B top-ranked candidates that are held-out reference positives "
    "(test triples whose head, tail and relation occur in the training graph, minus training "
    "triples). Unlabeled candidates are NOT negatives; this is not precision.",
    "recall_at_B": "hits_at_B / eligible reference positives (denominator = 'hidden').",
    "hidden": "Eligible reference denominator: transductive test triples not in the training graph.",
    "pool_reachable": "Reference positives present anywhere in the bounded scoring pool (P <= 10,000), "
    "recomputed from scoring_pool.csv. NOT the full generated union.",
    "generated_union": "Size of the full generated candidate union before the scoring-pool cap (recorded).",
    "transe_l2": "||h + r - t||_2 from the campaign TransE (pykeen, trained with L1 scoring, dim 50, "
    "40 epochs, seed 42). Lower = more plausible. Structural ranking signal, not a probability.",
    "transe_keep": "transe_l2 < recorded threshold (paper_grid policy, constructed negatives).",
    "llm_verdict": "Parsed 'Score:' token of mistral:latest: 1 plausible, 0 implausible, "
    "-1 insufficient evidence. An assessment, not proof.",
    "feedback_delta_topB": "S7 recorded residual re-ranker delta of reference hits in top-B on the "
    "fixed evaluation pool (simulated oracle on P_review). NOT TransE embedding adaptation.",
}


# ----------------------------------------------------------------------------- helpers

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def canonical_triple_id(dataset_version: str, h: str, r: str, t: str) -> str:
    """Stable, URL-safe id keyed by dataset version + raw ids (never display labels)."""
    raw = f"{dataset_version}\t{h}\t{r}\t{t}".encode("utf-8")
    return "t" + hashlib.sha256(raw).hexdigest()[:20]


def graph_fingerprint(rows: Sequence[Tuple[str, str, str]]) -> str:
    """Identical to baseline/corrected_transe.graph_fingerprint (sorted json rows)."""
    srt = sorted((str(h), str(r), str(t)) for h, r, t in rows)
    blob = json.dumps(srt, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


def config_fingerprint(gfp: str, embedding_dim: int, epochs: int, seed: int, lr: float, p_norm: int) -> str:
    payload = {
        "graph": gfp,
        "embedding_dim": embedding_dim,
        "epochs": epochs,
        "seed": seed,
        "lr": lr,
        "p_norm": p_norm,
        "model": "TransE",
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def read_hrt(path: Path) -> List[Tuple[str, str, str]]:
    """Read tab-separated Head Relation Tail rows; strips CR (canonical files are CRLF)."""
    rows: List[Tuple[str, str, str]] = []
    with path.open("r", encoding="utf-8", errors="replace", newline="") as f:
        for line in f:
            line = line.rstrip("\r\n")
            if not line.strip():
                continue
            parts = line.split("\t")
            if len(parts) < 3:
                parts = line.split()
            if len(parts) < 3:
                continue
            rows.append((parts[0].strip(), parts[1].strip(), parts[2].strip()))
    return rows


def dedup_keep_first(rows: Iterable[Tuple[str, str, str]]) -> List[Tuple[str, str, str]]:
    seen: Set[Tuple[str, str, str]] = set()
    out: List[Tuple[str, str, str]] = []
    for row in rows:
        if row in seen:
            continue
        seen.add(row)
        out.append(row)
    return out


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def to_float(x: Any) -> Optional[float]:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if np.isfinite(v) else None


def inventory_counts() -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    if not INVENTORY_CSV.exists():
        return out
    with INVENTORY_CSV.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            out[row["dataset"]] = row
    return out


NELL_RE = re.compile(r"^concept_([a-z]+)_(.+)$")


def nell_label(eid: str) -> Optional[str]:
    m = NELL_RE.match(eid)
    if not m:
        return None
    return f"{m.group(2).replace('_', ' ')} ({m.group(1)})"


def fb_relation_label(rid: str) -> str:
    parts = [p for p in rid.split("/") if p]
    return parts[-1].replace("_", " ") if parts else rid


# ----------------------------------------------------------------------------- per dataset

class Checks:
    def __init__(self) -> None:
        self.items: List[Dict[str, Any]] = []

    def add(self, name: str, status: str, detail: Any = "") -> None:
        assert status in {"PASS", "FAIL", "WARN", "INFO", "MISSING"}
        self.items.append({"check": name, "status": status, "detail": detail})

    def summary(self) -> Dict[str, int]:
        return dict(Counter(i["status"] for i in self.items))


def discover_sources(ds: str) -> Dict[str, Any]:
    run_dir = RUNS / ds
    canon_dir = CANON / ds
    files: Dict[str, Optional[Path]] = {
        "stage_status": run_dir / "STAGE_STATUS.json",
        "full_summary": run_dir / "FULL_E2E_SUMMARY.json",
        "llm_summary": run_dir / "llm" / "LLM_SUMMARY.json",
        "llm_traces": run_dir / "llm" / "llm_traces.jsonl",
        "train": canon_dir / "train.tsv",
        "valid": canon_dir / "valid.tsv",
        "test": canon_dir / "test.tsv",
    }
    for arm in ARMS:
        for name in ("result.json", "COMPLETE.json", "candidates.csv", "scoring_pool.csv"):
            files[f"{arm}/{name}"] = run_dir / "seed42" / arm / name
    present = {k: p for k, p in files.items() if p is not None and p.exists()}
    missing = sorted(k for k, p in files.items() if p is None or not p.exists())
    return {"run_dir": run_dir, "canon_dir": canon_dir, "files": files, "present": present, "missing": missing}


def classify_schema(path: Path) -> str:
    if path.suffix == ".csv":
        with path.open(encoding="utf-8") as f:
            header = f.readline().strip().split(",")
        if "transe_l2" in header and "calibrated_utility" in header:
            return "candidates_s7_kge(v3.1)"
        if "rule_id" in header and "type_score" in header and "source" in header:
            return "candidates_fusion_v1(v3.1)"
        if "rule_id" in header:
            return "candidates_rules(v3.1)"
        return "candidates_l0(v3.1)"
    if path.suffix == ".jsonl":
        return "llm_traces(ollama generate)"
    if path.suffix == ".tsv":
        return "hrt_tsv"
    if path.name in ("result.json", "COMPLETE.json"):
        return "run_v3_result(v3)"
    if path.name in ("STAGE_STATUS.json", "FULL_E2E_SUMMARY.json"):
        return "full_e2e_summary"
    if path.name == "LLM_SUMMARY.json":
        return "llm_summary"
    return "unknown"


TRIPLE_IN_PROMPT = re.compile(r"Triple: \((.+)\)\s*$", re.MULTILINE)


def parse_prompt_triple(prompt: str) -> Optional[Tuple[str, str, str]]:
    m = TRIPLE_IN_PROMPT.search(prompt or "")
    if not m:
        return None
    parts = [p.strip() for p in m.group(1).split(", ")]
    if len(parts) != 3:
        return None
    return parts[0], parts[1], parts[2]


VERDICT = {1: "plausible", 0: "implausible", -1: "insufficient_evidence"}


def _num_norm(x: str) -> str:
    """'07940552' -> '7940552' (pandas int parsing in the recorded LLM stage dropped leading zeros)."""
    if not x.isdigit():
        return x
    return x.lstrip("0") or "0"


def triples_match(prompt_triple: Optional[Tuple[str, str, str]], row: Optional[Tuple[str, str, str]]) -> str:
    if prompt_triple is None or row is None:
        return "no_match"
    if prompt_triple == row:
        return "exact"
    if tuple(_num_norm(x) for x in prompt_triple) == tuple(_num_norm(x) for x in row):
        return "leading_zeros_stripped_in_prompt"
    return "no_match"


def import_dataset(meta: Dict[str, str], out_root: Path, inv: Dict[str, Dict[str, Any]], dry_run: bool) -> Dict[str, Any]:
    ds = meta["id"]
    t0 = time.time()
    chk = Checks()
    src = discover_sources(ds)
    present: Dict[str, Path] = src["present"]
    artifacts = []
    for key, path in sorted(present.items()):
        artifacts.append(
            {
                "key": key,
                "path": str(path),
                "bytes": path.stat().st_size,
                "sha256": sha256_file(path),
                "schema": classify_schema(path),
            }
        )
    for key in src["missing"]:
        chk.add(f"artifact present: {key}", "MISSING", str(src["files"][key]))

    status = load_json(present["stage_status"]) if "stage_status" in present else None
    if status is None:
        chk.add("stage status file", "MISSING", "no STAGE_STATUS.json / FULL_E2E_SUMMARY.json — run incomplete")

    # ---- splits ---------------------------------------------------------------------
    splits_raw: Dict[str, List[Tuple[str, str, str]]] = {}
    for split in ("train", "valid", "test"):
        if split in present:
            splits_raw[split] = read_hrt(present[split])
    if "train" not in splits_raw:
        chk.add("observed training graph", "FAIL", "canonical train.tsv missing")
        return {"dataset": ds, "checks": chk.items, "status": "BLOCKED"}

    raw_counts = {k: len(v) for k, v in splits_raw.items()}
    dedup = {k: dedup_keep_first(v) for k, v in splits_raw.items()}
    dedup_counts = {k: len(v) for k, v in dedup.items()}
    inv_row = inv.get(ds) or {}
    inv_counts = {k: int(inv_row[k]) for k in ("train", "valid", "test") if inv_row.get(k)}
    if inv_counts:
        chk.add(
            "raw split rows == campaign inventory (screenshot counts)",
            "PASS" if all(raw_counts.get(k) == v for k, v in inv_counts.items()) else "FAIL",
            {"raw": raw_counts, "inventory": inv_counts},
        )
    recorded_counts = (((status or {}).get("stages") or {}).get("load_graph") or {}).get("counts")
    if recorded_counts:
        ok = (
            recorded_counts.get("train") == dedup_counts.get("train")
            and recorded_counts.get("dev") == dedup_counts.get("valid")
            and recorded_counts.get("test") == dedup_counts.get("test")
        )
        chk.add("deduplicated split counts == run load_graph counts", "PASS" if ok else "FAIL",
                {"dedup": dedup_counts, "recorded": recorded_counts})

    train = dedup["train"]
    observed: Set[Tuple[str, str, str]] = set(train)
    gfp = graph_fingerprint(train)
    dataset_version = f"{ds}@{gfp[:12]}"

    # Graph identity: recompute the recorded TransE config fingerprint from the local train graph.
    recorded_fp = None
    transe_meta: Dict[str, Any] = {}
    if status:
        transe_meta = (status["stages"].get("transe_train_or_load") or {}).get("transe") or {}
        recorded_fp = transe_meta.get("config_fingerprint")
    if recorded_fp:
        p = {k: transe_meta.get(k, v) for k, v in TRANSE_FP_PARAMS.items()}
        local_fp = config_fingerprint(gfp, int(p["embedding_dim"]), int(p["epochs"]), int(p["seed"]), float(p["lr"]), int(p["p_norm"]))
        chk.add("local train graph reproduces recorded TransE config_fingerprint", "PASS" if local_fp == recorded_fp else "FAIL",
                {"local": local_fp, "recorded": recorded_fp})
        graph_verified = local_fp == recorded_fp
    else:
        graph_verified = False
        chk.add("graph identity vs run", "WARN", "no recorded TransE fingerprint (TransE not run) — counts-only verification")

    ents = sorted({h for h, _, _ in train} | {t for _, _, t in train})
    rels = sorted({r for _, r, _ in train})
    e2i = {e: i for i, e in enumerate(ents)}
    r2i = {r: i for i, r in enumerate(rels)}
    rel_set = set(rels)
    ent_set = set(ents)

    # Eligible reference denominator (transductive test minus observed) — evaluation only.
    test = dedup.get("test", [])
    test_td = [x for x in test if x[0] in ent_set and x[2] in ent_set and x[1] in rel_set]
    hidden = set(test_td) - observed
    rec_hidden = None
    if status:
        rec_hidden = ((status["stages"].get("l0_original_clustering") or {}).get("detail") or {}).get("hidden")
    else:
        try:
            rec_hidden = load_json(present["V1_matched/result.json"])["split_counts"]["hidden_td"]
        except Exception:
            rec_hidden = None
    chk.add("recomputed eligible reference denominator == recorded hidden",
            "PASS" if rec_hidden == len(hidden) else "FAIL", {"recomputed": len(hidden), "recorded": rec_hidden})
    leak_dev = len(set(dedup.get("valid", [])) & observed)
    leak_test = len(set(test) & observed)
    chk.add("split leakage: valid∩train, test∩train", "PASS" if leak_dev == 0 and leak_test == 0 else "WARN",
            {"valid_in_train": leak_dev, "test_in_train": leak_test})

    # ---- arms -----------------------------------------------------------------------
    arm_meta: Dict[str, Any] = {}
    rows: List[Dict[str, Any]] = []
    topb_keys: Dict[str, List[Tuple[str, str, str]]] = {}
    pool_keys: Dict[str, Set[Tuple[str, str, str]]] = {}
    s7_struct: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
    for arm in ARMS:
        rpath = present.get(f"{arm}/result.json")
        cpath = present.get(f"{arm}/candidates.csv")
        ppath = present.get(f"{arm}/scoring_pool.csv")
        if not (rpath and cpath and ppath):
            arm_meta[arm] = {"status": "MISSING", "label": ARM_LABEL[arm]}
            continue
        res = load_json(rpath)
        cands = pd.read_csv(cpath, dtype={"Head": str, "Relation": str, "Tail": str}, keep_default_na=False)
        pool = pd.read_csv(ppath, dtype={"Head": str, "Relation": str, "Tail": str}, keep_default_na=False)
        ck = list(zip(cands["Head"], cands["Relation"], cands["Tail"]))
        pk = list(zip(pool["Head"], pool["Relation"], pool["Tail"]))
        topb_keys[arm] = ck
        pool_keys[arm] = set(pk)
        dup_c = len(ck) - len(set(ck))
        dup_p = len(pk) - len(set(pk))
        obs_c = sum(1 for k in ck if k in observed)
        obs_p = sum(1 for k in pk if k in observed)
        oov = sum(1 for h, r, t in pk if h not in ent_set or t not in ent_set or r not in rel_set)
        chk.add(f"{arm}: no duplicate candidates (top-B / pool)", "PASS" if dup_c == 0 and dup_p == 0 else "FAIL", {"topB": dup_c, "pool": dup_p})
        chk.add(f"{arm}: no observed (training) triple among candidates", "PASS" if obs_c == 0 and obs_p == 0 else "FAIL", {"topB": obs_c, "pool": obs_p})
        chk.add(f"{arm}: candidate ids in training vocabulary", "PASS" if oov == 0 else "WARN", {"out_of_vocab_pool_rows": oov})
        not_in_pool = sum(1 for k in ck if k not in pool_keys[arm])
        chk.add(f"{arm}: top-B ⊆ scoring pool", "PASS" if not_in_pool == 0 else "WARN", {"topB_not_in_pool": not_in_pool})
        hits = len(set(ck) & hidden)
        rec_hits = (res.get("hits_at_B") or {}).get("hits_at_B_count")
        chk.add(f"{arm}: recomputed hits@B == recorded", "PASS" if hits == rec_hits else "FAIL", {"recomputed": hits, "recorded": rec_hits})
        pool_reach = len(set(pk) & hidden)

        pool_rank = {k: i + 1 for i, k in enumerate(pk)}
        topb_rank = {k: i + 1 for i, k in enumerate(ck)}
        # one row per unique pool triple; top-B rows carry the arm's final ranking fields
        cand_by_key = {k: rec for k, rec in zip(ck, cands.to_dict("records"))}
        for k, prow in zip(pk, pool.to_dict("records")):
            rec = cand_by_key.get(k, prow)
            row = {
                "cid": canonical_triple_id(dataset_version, *k),
                "head": k[0],
                "relation": k[1],
                "tail": k[2],
                "arm": arm,
                "in_topB": k in topb_rank,
                "topB_rank": topb_rank.get(k, -1),
                "pool_rank": pool_rank[k],
                "sources": str(rec.get("sources", "")),
                "rule_id": str(rec.get("rule_id", "") or ""),
                "rule_confidence": to_float(rec.get("rule_confidence")),
                "rule_support": to_float(rec.get("rule_support")),
                "rt_freq": to_float(rec.get("rt_freq")),
                "pre_score": to_float(rec.get("pre_score")),
                "type_score": to_float(rec.get("type_score")),
                "rank_score": to_float(rec.get("rank_score")),
                "transe_l2": to_float(prow.get("transe_l2")),
                "kge_score": to_float(prow.get("kge_score")),
                "query_family": str(prow.get("query_family", "") or ""),
                "calibrated_utility": to_float(prow.get("calibrated_utility")),
            }
            rows.append(row)
            if arm == "S7_adaptive" and row["transe_l2"] is not None:
                elig = str(prow.get("eligible", "")).lower()
                s7_struct[k] = {"transe_l2": row["transe_l2"], "eligible": elig in ("true", "1", "1.0")}
        arm_meta[arm] = {
            "status": "PRESENT",
            "label": ARM_LABEL[arm],
            "run_id": res.get("run_id"),
            "config_hash": res.get("config_hash"),
            "config": res.get("config"),
            "version": res.get("version"),
            "created_utc": res.get("created_utc"),
            "timing_seconds": res.get("timing_seconds"),
            "split_counts": res.get("split_counts"),
            "generation": res.get("generation"),
            "hits_at_B": res.get("hits_at_B"),
            "hits_at_B_recomputed": hits,
            "pool_reachable_recomputed": pool_reach,
            "marginal_vs_L0_at_B": res.get("marginal_vs_L0_at_B"),
            "transe": {k: v for k, v in (res.get("transe") or {}).items() if k != "threshold"},
            "transe_threshold": {k: v for k, v in ((res.get("transe") or {}).get("threshold") or {}).items()
                                 if k not in ("calibration_ids", "label_provenance")},
            "feedback": res.get("feedback"),
            "n_topB": len(ck),
            "n_pool": len(pk),
        }

    # Structural (recorded) coverage of V1 top-B by the S7 TransE pool scores
    threshold = None
    if status:
        threshold = ((transe_meta.get("threshold") or {}).get("threshold"))
    if "V1_matched" in topb_keys:
        cov = sum(1 for k in topb_keys["V1_matched"] if k in s7_struct)
        chk.add("V1 top-B with recorded TransE score (via S7 pool, same checkpoint)", "INFO",
                {"scored": cov, "of": len(topb_keys["V1_matched"])})

    # ---- LLM traces -----------------------------------------------------------------
    llm_records: List[Dict[str, Any]] = []
    llm_summary = load_json(present["llm_summary"]) if "llm_summary" in present else None
    if "llm_traces" in present and "V1_matched" in topb_keys:
        v1 = topb_keys["V1_matched"]
        mismatches = 0
        normalized = 0
        with present["llm_traces"].open(encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                tr = json.loads(line)
                i = int(tr.get("i", -1))
                parsed_triple = parse_prompt_triple(tr.get("prompt", ""))
                row_triple = v1[i] if 0 <= i < len(v1) else None
                match = triples_match(parsed_triple, row_triple)
                if match == "no_match":
                    mismatches += 1
                    key = None  # never attach a trace to a candidate it does not describe
                else:
                    if match != "exact":
                        normalized += 1
                    key = row_triple
                p = tr.get("parsed")
                st = s7_struct.get(key) if key else None
                structural = None
                if st and threshold is not None:
                    structural = "pass" if (st["eligible"] and st["transe_l2"] < float(threshold)) else "fail"
                llm_records.append(
                    {
                        "cid": canonical_triple_id(dataset_version, *key) if key else None,
                        "head": key[0] if key else None,
                        "relation": key[1] if key else None,
                        "tail": key[2] if key else None,
                        "v1_rank": i + 1,
                        "status": tr.get("status") or ("error" if tr.get("error") else None),
                        "parsed_score": p,
                        "verdict": VERDICT.get(p, "malformed_or_abstain") if "error" not in tr else "error",
                        "raw": tr.get("raw"),
                        "error": tr.get("error"),
                        "latency_s": tr.get("latency_s"),
                        "model": tr.get("model") or (llm_summary or {}).get("model"),
                        "prompt": tr.get("prompt"),
                        "context_kind": "provenance identifiers only (no retrieved triples, no web lookup)",
                        "structural_status_at_recorded_run": structural or "not_scored",
                        "trace_match": match,
                        "prompt_identifier_note": (
                            "The recorded prompt shows numeric ids with leading zeros removed "
                            "(pandas int parsing in run_llm_stage); the LLM saw altered identifiers."
                            if match == "leading_zeros_stripped_in_prompt" else None
                        ),
                    }
                )
        chk.add("LLM trace triple == V1 candidates.csv row i", "PASS" if mismatches == 0 else "FAIL",
                {"mismatches": mismatches, "traces": len(llm_records), "matched_after_leading_zero_normalisation": normalized})
        if normalized:
            chk.add("LLM prompts used altered identifiers (leading zeros dropped)", "WARN",
                    {"count": normalized, "impact": "identifier strings in the recorded prompt differ from the KG ids"})
        bypass = sum(1 for r in llm_records if r["structural_status_at_recorded_run"] == "fail")
        chk.add("LLM inputs that the recorded structural filter would reject", "INFO" if bypass == 0 else "WARN",
                {"count": bypass, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; "
                 "the structural filter was not applied as a gate. Shown, never hidden."})
    elif "llm_traces" not in present:
        chk.add("LLM traces", "MISSING", "no llm/llm_traces.jsonl for this dataset")

    # ---- labels -----------------------------------------------------------------------
    ent_labels: Dict[str, str] = {}
    rel_labels: Dict[str, str] = {}
    label_source = "none available locally (canonical ids shown)"
    if any(e.startswith("Q") for e in ents[:50]) and CODEX_ENT_LABELS.exists():
        codex_e = load_json(CODEX_ENT_LABELS)
        codex_r = load_json(CODEX_REL_LABELS) if CODEX_REL_LABELS.exists() else {}
        for e in ents:
            lab = (codex_e.get(e) or {}).get("label")
            if lab:
                ent_labels[e] = lab
        for r in rels:
            lab = (codex_r.get(r) or {}).get("label")
            if lab:
                rel_labels[r] = lab
        label_source = "CoDEx entities_en.json / relations_en.json (Wikidata labels by Q/P id; display only)"
    elif ds == "NELL23K":
        for e in ents:
            lab = nell_label(e)
            if lab:
                ent_labels[e] = lab
        for r in rels:
            rel_labels[r] = r.split(":", 1)[-1]
        label_source = "derived by formatting the NELL concept id (display only)"
    elif ds.startswith("FB15K"):
        for r in rels:
            rel_labels[r] = fb_relation_label(r)
        label_source = "entity labels unavailable locally (Freebase MIDs shown); relation = last path segment"
    elif ds == "WN18RR":
        for r in rels:
            rel_labels[r] = r.strip("_").replace("_", " ")
        label_source = "synset labels unavailable locally (WordNet offsets shown); relation name formatted"
    coverage = {"entities": round(len(ent_labels) / max(1, len(ents)), 4), "relations": round(len(rel_labels) / max(1, len(rels)), 4)}
    dup_labels = sum(1 for _, c in Counter(ent_labels.values()).items() if c > 1)

    # ---- evaluation ---------------------------------------------------------------------
    llm_counts = Counter(r["verdict"] for r in llm_records)
    evaluation = {
        "dataset": ds,
        "dataset_version": dataset_version,
        "regime": meta["regime"],
        "family": meta["family"],
        "split_counts_raw": raw_counts,
        "split_counts_dedup": dedup_counts,
        "eligible_reference_positives": len(hidden),
        "budget_B": (status or {}).get("budget_B", 200),
        "scoring_pool_cap": (status or {}).get("scoring_pool_P", 10000),
        "llm_budget": (status or {}).get("llm_budget"),
        "review_budget_R": (status or {}).get("review_budget_R"),
        "arms": {
            arm: {
                k: arm_meta[arm].get(k)
                for k in ("status", "label", "run_id", "config_hash", "generation", "hits_at_B", "hits_at_B_recomputed",
                          "pool_reachable_recomputed", "marginal_vs_L0_at_B", "timing_seconds", "n_topB", "n_pool")
            }
            for arm in ARMS
        },
        "structural": {
            "status": "RECORDED" if transe_meta else "NOT_RUN",
            "n_scored": transe_meta.get("n_scored"),
            "n_kept": transe_meta.get("n_kept"),
            "threshold": threshold,
            "train_seconds": transe_meta.get("train_seconds"),
            "device": transe_meta.get("device"),
            "applies_to": "S7_adaptive scoring pool (10,000); V1/A0 rankings do not use TransE",
        },
        "semantic": {
            "status": (llm_summary or {}).get("status", "MISSING"),
            "attempted": (llm_summary or {}).get("attempted"),
            "ok_parsed": (llm_summary or {}).get("ok_parsed"),
            "abstain_or_malformed": (llm_summary or {}).get("abstain_or_malformed"),
            "fail": (llm_summary or {}).get("fail"),
            "verdict_counts": dict(llm_counts),
            "model": (llm_summary or {}).get("model"),
            "note": (llm_summary or {}).get("note"),
            "latency_measured": bool(llm_records),
        },
        "feedback_track_S7": (arm_meta.get("S7_adaptive") or {}).get("feedback"),
        "completed_at": (status or {}).get("completed_at"),
        "elapsed_s": (status or {}).get("elapsed_s"),
        "metric_definitions": METRIC_DEFINITIONS,
    }

    # ---- capabilities -------------------------------------------------------------------
    prepared = all(arm_meta.get(a, {}).get("status") == "PRESENT" for a in ("A0_cluster", "V1_matched"))
    capabilities = {
        "graph_available": True,
        "graph_verified_against_run": graph_verified,
        "prepared_replay": prepared,
        "live_candidate_generation": "available_bounded",  # resolved at runtime by the backend (research code present)
        "structural_outputs_recorded": bool(s7_struct),
        "structural_checkpoint_local": False,  # campaign pykeen checkpoints live on Panther cache/models/<ds>/
        "semantic_outputs_recorded": bool(llm_records),
        "feedback_track_recorded": bool((arm_meta.get("S7_adaptive") or {}).get("feedback")),
        "feedback_adaptation_live": False,  # resolved at runtime (kge_torch checkpoint required)
        "evaluation_available": prepared,
        "missing_artifacts": src["missing"],
    }

    manifest = {
        "import_version": IMPORT_VERSION,
        "dataset_id": ds,
        "dataset_version": dataset_version,
        "family": meta["family"],
        "regime": meta["regime"],
        "graph_sha256_sorted_train": gfp,
        "graph_verified_against_run": graph_verified,
        "split_counts_raw": raw_counts,
        "split_counts_dedup": dedup_counts,
        "split_counts_inventory": inv_counts,
        "eligible_reference_positives": len(hidden),
        "n_entities_train": len(ents),
        "n_relations_train": len(rels),
        "seed": 42,
        "budgets": {
            "candidate_budget_B": (status or {}).get("budget_B", 200),
            "scoring_pool_cap_P": (status or {}).get("scoring_pool_P", 10000),
            "llm_budget": (status or {}).get("llm_budget"),
            "review_budget_R": (status or {}).get("review_budget_R"),
            "transe_epochs": transe_meta.get("epochs") or (40 if status else None),
            "note": "Graph display caps are separate UI limits; they never change these budgets.",
        },
        "stage_status": {k: v.get("status") for k, v in ((status or {}).get("stages") or {}).items()},
        "demo_ready_flag_recorded": (status or {}).get("demo_ready"),
        "code": (status or {}).get("code") or {"runner": "scripts/run_v3.py::run_v3_arm (inferred; summary missing)"},
        "arms": arm_meta,
        "structural_model": {
            "kind": "pykeen TransE (baseline/corrected_transe.py)",
            "config_fingerprint": transe_meta.get("config_fingerprint"),
            "remote_checkpoint_path": transe_meta.get("cache_path"),
            "local_checkpoint": None,
            "embedding_dim": transe_meta.get("embedding_dim"),
            "epochs": transe_meta.get("epochs"),
            "lr": transe_meta.get("lr"),
            "train_scoring_norm_p": transe_meta.get("p_norm"),
            "filter_distance": "L2 (||h+r-t||_2), lower = more plausible",
            "threshold": threshold,
            "threshold_policy": (transe_meta.get("threshold") or {}).get("policy"),
            "threshold_negative_construction": (transe_meta.get("threshold") or {}).get("negative_construction")
            or "constructed_from_non_positives (corrected_transe default)",
        } if transe_meta else None,
        "semantic_model": {
            "model": (llm_summary or {}).get("model"),
            "host_recorded": (llm_summary or {}).get("host"),
            "budget": (llm_summary or {}).get("budget_declared"),
            "candidates_source_recorded": (llm_summary or {}).get("candidates_source"),
            "prompt_function": "baseline/llm_validation.plain_triple_prompt + provenance-identifier prefix (run_full_e2e_dataset.run_llm_stage)",
        } if llm_summary else None,
        "labels": {"source": label_source, "coverage": coverage, "duplicate_entity_labels": dup_labels},
        "capabilities": capabilities,
        "metric_definitions": METRIC_DEFINITIONS,
        "source_campaign": str(CAMPAIGN),
        "source_artifacts": artifacts,
        "checks_summary": chk.summary(),
        "imported_at": datetime.now(timezone.utc).isoformat(),
    }

    if dry_run:
        return {"dataset": ds, "manifest": manifest, "checks": chk.items, "elapsed_s": time.time() - t0, "written": False}

    # ---- write (atomic per dataset) -----------------------------------------------------
    ds_out = out_root / "datasets" / ds
    tmp = out_root / "datasets" / f".{ds}.partial"
    if tmp.exists():
        shutil.rmtree(tmp)
    (tmp / "eval").mkdir(parents=True)

    h_arr = np.fromiter((e2i[h] for h, _, _ in train), dtype=np.int32, count=len(train))
    r_arr = np.fromiter((r2i[r] for _, r, _ in train), dtype=np.int32, count=len(train))
    t_arr = np.fromiter((e2i[t] for _, _, t in train), dtype=np.int32, count=len(train))
    order = np.lexsort((t_arr, r_arr, h_arr))
    h_arr, r_arr, t_arr = h_arr[order], r_arr[order], t_arr[order]
    np.savez_compressed(
        tmp / "graph.npz",
        entities=np.array(ents, dtype=object).astype(str),
        relations=np.array(rels, dtype=object).astype(str),
        h=h_arr,
        r=r_arr,
        t=t_arr,
    )
    hid = sorted(hidden)
    np.savez_compressed(
        tmp / "eval" / "reference.npz",
        h=np.array([e2i[x[0]] for x in hid], dtype=np.int32),
        r=np.array([r2i[x[1]] for x in hid], dtype=np.int32),
        t=np.array([e2i[x[2]] for x in hid], dtype=np.int32),
        note=np.array(["EVALUATION ONLY: eligible held-out reference positives. Never used for generation, evidence, RAG or adaptation."]),
    )
    (tmp / "labels.json").write_text(
        json.dumps({"source": label_source, "coverage": coverage, "entities": ent_labels, "relations": rel_labels}, ensure_ascii=False),
        encoding="utf-8",
    )
    if rows:
        df = pd.DataFrame(rows)
        df.to_parquet(tmp / "candidates.parquet", index=False)
    (tmp / "llm_records.json").write_text(json.dumps(llm_records, indent=1, ensure_ascii=False), encoding="utf-8")
    (tmp / "evaluation.json").write_text(json.dumps(evaluation, indent=2, default=str), encoding="utf-8")
    written = {}
    for f in sorted(tmp.rglob("*")):
        if f.is_file():
            written[str(f.relative_to(tmp)).replace("\\", "/")] = {"bytes": f.stat().st_size, "sha256": sha256_file(f)}
    manifest["output_files"] = written
    manifest["checks"] = chk.items
    (tmp / "manifest.json").write_text(json.dumps(manifest, indent=2, default=str), encoding="utf-8")
    if ds_out.exists():
        shutil.rmtree(ds_out)
    tmp.rename(ds_out)
    return {"dataset": ds, "manifest": manifest, "checks": chk.items, "elapsed_s": time.time() - t0, "written": True}


# ----------------------------------------------------------------------------- report

def write_report(out_root: Path, results: List[Dict[str, Any]], dry_run: bool) -> Tuple[Path, Path]:
    report = {
        "import_version": IMPORT_VERSION,
        "dry_run": dry_run,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "campaign": str(CAMPAIGN),
        "datasets": [
            {
                "dataset": r["dataset"],
                "elapsed_s": round(r.get("elapsed_s", 0), 2),
                "written": r.get("written", False),
                "checks_summary": Counter(c["status"] for c in r["checks"]),
                "checks": r["checks"],
                "capabilities": (r.get("manifest") or {}).get("capabilities"),
                "dataset_version": (r.get("manifest") or {}).get("dataset_version"),
            }
            for r in results
        ],
    }
    out_root.mkdir(parents=True, exist_ok=True)
    jpath = out_root / ("IMPORT_DRY_RUN.json" if dry_run else "IMPORT_REPORT.json")
    jpath.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    lines = [f"# OMNIA+ICDE artifact import {'(dry run)' if dry_run else ''}", "",
             f"Campaign: `{CAMPAIGN}`", f"Generated: {report['generated_at']}", ""]
    for r in results:
        m = r.get("manifest") or {}
        lines.append(f"## {r['dataset']}  ({m.get('dataset_version', '?')})")
        lines.append("")
        lines.append("| Check | Status | Detail |")
        lines.append("|---|---|---|")
        for c in r["checks"]:
            detail = json.dumps(c["detail"], default=str) if not isinstance(c["detail"], str) else c["detail"]
            lines.append(f"| {c['check']} | {c['status']} | {detail[:300].replace('|', '/')} |")
        lines.append("")
    mpath = out_root / ("IMPORT_DRY_RUN.md" if dry_run else "IMPORT_REPORT.md")
    mpath.write_text("\n".join(lines), encoding="utf-8")
    return jpath, mpath


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--datasets", default="", help="comma list; default all ten")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--force", action="store_true", help="re-import even if source hashes are unchanged")
    args = ap.parse_args()

    if not RUNS.exists():
        print(f"campaign runs not found: {RUNS}", file=sys.stderr)
        return 2
    wanted = {d.strip() for d in args.datasets.split(",") if d.strip()}
    inv = inventory_counts()
    results = []
    for meta in DATASETS:
        if wanted and meta["id"] not in wanted:
            continue
        existing = args.out / "datasets" / meta["id"] / "manifest.json"
        if existing.exists() and not args.force and not args.dry_run:
            old = load_json(existing)
            src = discover_sources(meta["id"])
            same = all(
                a["sha256"] == sha256_file(Path(a["path"])) for a in old.get("source_artifacts", []) if Path(a["path"]).exists()
            ) and len(old.get("source_artifacts", [])) == len(src["present"])
            if same:
                print(f"[skip] {meta['id']}: unchanged sources (idempotent); use --force to rebuild")
                results.append({"dataset": meta["id"], "manifest": old, "checks": old.get("checks", []), "written": False})
                continue
        print(f"[import] {meta['id']} ...", flush=True)
        r = import_dataset(meta, args.out, inv, args.dry_run)
        print(f"         {meta['id']}: {dict(Counter(c['status'] for c in r['checks']))} in {r.get('elapsed_s', 0):.1f}s", flush=True)
        results.append(r)

    jpath, mpath = write_report(args.out, results, args.dry_run)
    if not args.dry_run:
        index = {
            "import_version": IMPORT_VERSION,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "campaign": str(CAMPAIGN),
            "datasets": [],
        }
        for meta in DATASETS:
            mf = args.out / "datasets" / meta["id"] / "manifest.json"
            if not mf.exists():
                index["datasets"].append({"id": meta["id"], "status": "NOT_IMPORTED", **meta})
                continue
            m = load_json(mf)
            index["datasets"].append(
                {
                    "id": meta["id"],
                    "family": meta["family"],
                    "regime": meta["regime"],
                    "dataset_version": m["dataset_version"],
                    "split_counts_raw": m["split_counts_raw"],
                    "split_counts_dedup": m["split_counts_dedup"],
                    "eligible_reference_positives": m["eligible_reference_positives"],
                    "n_entities_train": m["n_entities_train"],
                    "n_relations_train": m["n_relations_train"],
                    "capabilities": m["capabilities"],
                    "checks_summary": m.get("checks_summary"),
                    "status": "IMPORTED",
                }
            )
        (args.out / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")
    print(f"report: {jpath}\n        {mpath}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
