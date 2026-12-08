"""Read-only access to the V3 archive (manifest, imported campaign outputs, recorded tracks).

Policy: indexed reads and filtering of archived rows only. No candidate generation, no ranking, no
model inference. Ranks shown are the archived global ranks; ordering is by those ranks.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

import numpy as np
import pandas as pd

from . import graph, limits, paths
from .evidence import cluster_groups, cluster_support, observed, parse_rule_id, rule_paths
from backend.app.icde.dataset_store import DatasetCorrupted, DatasetStore  # numpy/pandas only

ARMS_COMPARED = ("A0_cluster", "V1_matched")
ARM_SHORT = {"A0_cluster": "A0", "V1_matched": "V1", "RULE_only": "RULE", "S7_adaptive": "S7"}


class ArchiveUnavailable(RuntimeError):
    pass


def _sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def triple_key(h: str, r: str, t: str) -> str:
    return json.dumps([h, r, t], ensure_ascii=False, separators=(",", ":"))


def _num(x: Any) -> Optional[float]:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if np.isfinite(v) else None


def _int(x: Any) -> Optional[int]:
    """Archived ranks; the campaign writes -1 for "no rank", which is returned as None (never shown as a rank)."""
    v = _num(x)
    return int(v) if v is not None and v >= 1 else None


def _el(st, e: str) -> Optional[str]:
    v = st.entity_label(e)
    return v.strip() if isinstance(v, str) and v.strip() else None


def _rl(st, r: str) -> Optional[str]:
    v = st.relation_label(r)
    return v.strip() if isinstance(v, str) and v.strip() else None


class Archive:
    """Archive manifest + lazily loaded, sha-verified dataset stores."""

    def __init__(self, root: Path = paths.ARCHIVE_DIR, import_dir: Path = paths.IMPORT_DIR):
        self.root = root
        self.import_dir = import_dir
        self._lock = threading.Lock()
        self._stores: Dict[str, DatasetStore] = {}
        self._frames: Dict[str, Dict[str, Any]] = {}
        self.problems: List[str] = []
        t0 = time.time()
        mp = root / "archive_manifest.json"
        if not mp.exists():
            raise ArchiveUnavailable(f"archive manifest missing: build it with scripts/build_icde_archive.py ({mp.name})")
        try:
            self.manifest = json.loads(mp.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ArchiveUnavailable(f"archive manifest is not valid JSON: {exc}") from exc
        # verify every archive file once at startup (small files; datasets are verified on first load)
        for name, meta in (self.manifest.get("files") or {}).items():
            p = root / name
            if not p.exists():
                self.problems.append(f"missing archive file {name}")
            elif _sha256(p) != meta.get("sha256"):
                self.problems.append(f"archive file changed since build: {name}")
        self.sections = {d["id"]: d for d in self.manifest.get("datasets", [])}
        self.coverage = self._json("archive_coverage.json", {})
        self.cases = self._json("GUIDED_CASES.json", {})
        self.records = self._json("adaptation/records.json", [])
        self.missing = self._json("missing_hpc_artifacts.json", [])
        self._supp_structural: Dict[str, Dict[str, Any]] = {}
        self._sequential: Dict[str, Dict[str, Any]] = {}
        self._sequential_semantic: Dict[str, Dict[str, Any]] = {}
        self._sequential_cohort: Dict[str, List[Dict[str, Any]]] = {}
        self._sequential_meta: Dict[str, Any] = {}
        self._diverse: Dict[str, Dict[str, Any]] = {}
        self._diverse_semantic: Dict[str, Dict[str, Any]] = {}
        self._diverse_cohort: Dict[str, List[Dict[str, Any]]] = {}
        self._diverse_regions: Dict[str, List[Dict[str, Any]]] = {}
        self._diverse_meta: Dict[str, Any] = {}
        self._labeled_semantic: Dict[str, Dict[str, Any]] = {}
        self._labeled_meta: Dict[str, Any] = {}
        self._rag_semantic: Dict[str, Dict[str, Any]] = {}
        self._rag_meta: Dict[str, Any] = {}
        self._load_supplementary_structural()
        self._load_sequential_demo()
        self._load_diverse_regions()
        self._load_labeled_semantic()
        self._load_embedding_rag()
        self._apply_embedding_rag_partition()
        self.verify_seconds = round(time.time() - t0, 2)

    def _load_supplementary_structural(self) -> None:
        """Optional supplementary V1 top-200 TransE layer (historical S7 still wins on exact overlap)."""
        meta = (self.manifest.get("supplementary") or {})
        dirname = meta.get("dirname") or "supplementary_structural"
        idx_path = self.root / dirname / "index.json"
        if not idx_path.exists():
            return
        try:
            index = json.loads(idx_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            self.problems.append("malformed supplementary_structural/index.json")
            return
        for ds in (index.get("datasets") or {}):
            by_key_path = self.root / dirname / ds / "by_key.json"
            if not by_key_path.exists():
                self.problems.append(f"missing supplementary index for {ds}")
                continue
            try:
                self._supp_structural[ds] = json.loads(by_key_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                self.problems.append(f"malformed supplementary by_key for {ds}")

    def _load_sequential_demo(self) -> None:
        """Optional sequential T1–T4 campaign layer (WD-singer / NELL23K)."""
        meta = (self.manifest.get("sequential") or {})
        dirname = meta.get("dirname") or "sequential_demo"
        idx_path = self.root / dirname / "index.json"
        if not idx_path.exists():
            return
        try:
            index = json.loads(idx_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            self.problems.append("malformed sequential_demo/index.json")
            return
        self._sequential_meta = index
        for ds in (index.get("datasets") or {}):
            by_key_path = self.root / dirname / ds / "by_key.json"
            sem_path = self.root / dirname / ds / "semantic_by_key_T4.json"
            cohort_path = self.root / dirname / ds / "T4_cohort.jsonl"
            if not by_key_path.exists():
                self.problems.append(f"missing sequential by_key for {ds}")
                continue
            try:
                self._sequential[ds] = json.loads(by_key_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                self.problems.append(f"malformed sequential by_key for {ds}")
                continue
            if sem_path.exists():
                try:
                    self._sequential_semantic[ds] = json.loads(sem_path.read_text(encoding="utf-8"))
                except json.JSONDecodeError:
                    self.problems.append(f"malformed sequential semantic_by_key for {ds}")
            if cohort_path.exists():
                rows: List[Dict[str, Any]] = []
                with cohort_path.open(encoding="utf-8") as f:
                    for line in f:
                        rows.append(json.loads(line))
                self._sequential_cohort[ds] = rows

    def _load_diverse_regions(self) -> None:
        """Optional diverse_regions_v1 campaign layer (WD-singer / NELL23K)."""
        meta = (self.manifest.get("diverse_regions") or {})
        dirname = meta.get("dirname") or "diverse_regions_demo"
        idx_path = self.root / dirname / "index.json"
        if not idx_path.exists():
            return
        try:
            index = json.loads(idx_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            self.problems.append("malformed diverse_regions_demo/index.json")
            return
        self._diverse_meta = index
        for ds in (index.get("datasets") or {}):
            by_key_path = self.root / dirname / ds / "by_key.json"
            sem_path = self.root / dirname / ds / "semantic_by_key.json"
            cohort_path = self.root / dirname / ds / "cohort.jsonl"
            if not by_key_path.exists():
                self.problems.append(f"missing diverse_regions by_key for {ds}")
                continue
            try:
                self._diverse[ds] = json.loads(by_key_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                self.problems.append(f"malformed diverse_regions by_key for {ds}")
                continue
            if sem_path.exists():
                try:
                    self._diverse_semantic[ds] = json.loads(sem_path.read_text(encoding="utf-8"))
                except json.JSONDecodeError:
                    self.problems.append(f"malformed diverse_regions semantic_by_key for {ds}")
            if cohort_path.exists():
                rows: List[Dict[str, Any]] = []
                with cohort_path.open(encoding="utf-8") as f:
                    for line in f:
                        rows.append(json.loads(line))
                self._diverse_cohort[ds] = rows
            regions_path = self.root / dirname / ds / "regions.json"
            if regions_path.exists():
                try:
                    raw = json.loads(regions_path.read_text(encoding="utf-8"))
                    if isinstance(raw, dict) and isinstance(raw.get("regions"), list):
                        self._diverse_regions[ds] = list(raw["regions"])
                    elif isinstance(raw, list):
                        self._diverse_regions[ds] = list(raw)
                    else:
                        self._diverse_regions[ds] = []
                        self.problems.append(f"unexpected diverse_regions regions.json shape for {ds}")
                except json.JSONDecodeError:
                    self.problems.append(f"malformed diverse_regions regions.json for {ds}")

    def _load_labeled_semantic(self) -> None:
        """Optional labeled-prompt semantic revalidation layer (preserves historical diverse_regions)."""
        meta = (self.manifest.get("labeled_semantic") or {})
        dirname = meta.get("dirname") or "labeled_semantic_demo"
        idx_path = self.root / dirname / "index.json"
        if not idx_path.exists():
            return
        try:
            index = json.loads(idx_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            self.problems.append("malformed labeled_semantic_demo/index.json")
            return
        self._labeled_meta = index
        for ds in (index.get("datasets") or {}):
            sem_path = self.root / dirname / ds / "semantic_by_key.json"
            if not sem_path.exists():
                self.problems.append(f"missing labeled_semantic semantic_by_key for {ds}")
                continue
            try:
                self._labeled_semantic[ds] = json.loads(sem_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                self.problems.append(f"malformed labeled_semantic semantic_by_key for {ds}")

    def _load_embedding_rag(self) -> None:
        """Optional OMNIA embedding-similarity RAG layer (manuscript protocol); takes priority when present."""
        meta = (self.manifest.get("embedding_rag") or {})
        if not meta:
            return
        dirname = meta.get("dirname") or "embedding_rag_demo"
        idx_path = self.root / dirname / "index.json"
        if not idx_path.exists():
            self.problems.append("manifest names embedding_rag but its index.json is missing")
            return
        try:
            index = json.loads(idx_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            self.problems.append("malformed embedding_rag_demo/index.json")
            return
        self._rag_meta = index
        for ds in (index.get("datasets") or {}):
            sem_path = self.root / dirname / ds / "semantic_by_key.json"
            try:
                self._rag_semantic[ds] = json.loads(sem_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                self.problems.append(f"missing or malformed embedding_rag semantic_by_key for {ds}")

    def _apply_embedding_rag_partition(self) -> None:
        """Make list counts, filters, graph overlays and the inspector read the same semantic partition.

        For every retained candidate of a dataset covered by the embedding-RAG layer, the cohort verdict is the
        layer's verdict (or None when it has no valid record). Filtered-out candidates never get a verdict.
        """
        for ds, sem in self._rag_semantic.items():
            for row in self._diverse_cohort.get(ds) or []:
                if row.get("decision") != "retained":
                    continue
                rec = sem.get(row["key"])
                row["verdict"] = rec.get("verdict") if rec and rec.get("status") == "ok" else None
                row["semantic_layer"] = "embedding_rag"

    def _json(self, name: str, default: Any) -> Any:
        p = self.root / name
        try:
            return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default
        except json.JSONDecodeError:
            self.problems.append(f"malformed {name}")
            return default

    @property
    def archive_id(self) -> str:
        return self.manifest.get("archive_id", "")

    # ------------------------------------------------------------------ datasets
    def dataset_ids(self) -> List[str]:
        return list(self.sections)

    def import_problems(self, ds: str) -> List[str]:
        """Cheap integrity check used by the catalog: import manifest unchanged since the archive build."""
        sec = self.sections.get(ds) or {}
        mf = self.import_dir / "datasets" / ds / "manifest.json"
        if not mf.exists():
            return ["import manifest missing"]
        try:
            json.loads(mf.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return ["import manifest is not valid JSON"]
        if sec.get("import_manifest_sha256") and _sha256(mf) != sec["import_manifest_sha256"]:
            return ["import manifest changed since the archive was built"]
        return []

    def store(self, ds: str) -> DatasetStore:
        if ds not in self.sections:
            raise KeyError(ds)
        with self._lock:
            if ds in self._stores:
                return self._stores[ds]
        probs = self.import_problems(ds)
        if probs:
            raise DatasetCorrupted(ds, probs)
        st = DatasetStore(ds, self.import_dir / "datasets" / ds)  # full sha256 verification of every imported file
        with self._lock:
            self._stores[ds] = st
        return st

    def frames(self, ds: str) -> Dict[str, Any]:
        """Per-dataset indexes over archived rows (built once, read-only)."""
        with self._lock:
            if ds in self._frames:
                return self._frames[ds]
        st = self.store(ds)
        df = st.candidates
        cmp = df[df["arm"].isin(ARMS_COMPARED)].copy()
        cmp["key"] = [triple_key(h, r, t) for h, r, t in zip(cmp["head"], cmp["relation"], cmp["tail"])]
        s7 = df[(df["arm"] == "S7_adaptive") & df["transe_l2"].notna()]
        s7_by_key = {triple_key(h, r, t): row for h, r, t, row in zip(s7["head"], s7["relation"], s7["tail"], s7.to_dict("records"))}
        llm = {triple_key(v["head"], v["relation"], v["tail"]): v for v in (st.llm_records or {}).values()}
        out = {"cmp": cmp, "s7": s7, "s7_by_key": s7_by_key, "llm_by_key": llm,
               "file_sha": (st.manifest.get("output_files") or {}).get("candidates.parquet", {}).get("sha256")}
        with self._lock:
            self._frames[ds] = out
        return out

    # ------------------------------------------------------------------ recorded validation joins
    def structural_for(self, ds: str, key: str) -> Dict[str, Any]:
        sec = self.sections.get(ds, {}).get("structural") or {}
        # Diverse-regions assessments take priority for their own keys (new demo population).
        div = (self._diverse.get(ds) or {}).get(key)
        if div is not None:
            d = _num(div.get("transe_l2"))
            thr = _num(div.get("tau"))
            decision = div.get("decision")
            kept = decision == "retained"
            return {
                "state": "recorded",
                "track": "diverse_regions_v1 (frozen Panther TransE + paper_grid tau; d < tau)",
                "run_id": (self._diverse_meta or {}).get("campaign"),
                "transe_l2": d,
                "threshold": thr,
                "distance_below_threshold": (d < thr) if d is not None and thr is not None else None,
                "keep_decision": "keep" if kept else "remove" if decision == "filtered_out" else None,
                "keep_decision_recorded": decision in ("retained", "filtered_out"),
                "keep_note": "diverse_regions_v1 filtering decision; keep rule is eligible AND finite AND d < tau",
                "s7_topB_rank": None,
                "s7_pool_rank": None,
                "checkpoint_fingerprint": None,
                "source": "diverse_regions",
                "candidate_rank": _int(div.get("prep_rank")),
                "filtering_decision": decision,
                "provenance_class": div.get("provenance_class"),
            }
        # Sequential campaign assessments (new filter decisions) take priority for their own keys.
        seq = (self._sequential.get(ds) or {}).get(key)
        if seq is not None:
            d = _num(seq.get("transe_l2"))
            thr = _num(seq.get("tau"))
            decision = seq.get("decision")
            kept = decision == "retained"
            return {
                "state": "recorded",
                "track": "sequential_demo T4 (frozen Panther TransE + paper_grid tau)",
                "run_id": (self._sequential_meta or {}).get("campaign"),
                "transe_l2": d,
                "threshold": thr,
                "distance_below_threshold": (d < thr) if d is not None and thr is not None else None,
                "keep_decision": "keep" if kept else "remove" if decision == "filtered_out" else None,
                "keep_decision_recorded": decision in ("retained", "filtered_out"),
                "keep_note": "new sequential filtering decision; not a recovered historical keep label",
                "s7_topB_rank": None,
                "s7_pool_rank": None,
                "checkpoint_fingerprint": None,
                "source": "sequential",
                "candidate_rank": _int(seq.get("v1_rank")),
                "filtering_decision": decision,
            }
        # Historical S7 pool wins on exact triple identity.
        if sec.get("state") == "recorded":
            row = self.frames(ds)["s7_by_key"].get(key)
            if row is not None:
                thr = sec.get("threshold")
                d = _num(row.get("transe_l2"))
                return {
                    "state": "recorded", "track": "S7_adaptive scoring pool", "run_id": (self.sections[ds]["generation"].get("S7_adaptive") or {}).get("run_id"),
                    "transe_l2": d, "threshold": thr, "distance_below_threshold": (d < thr) if d is not None and thr is not None else None,
                    "keep_decision": None, "keep_decision_recorded": False, "keep_note": sec.get("keep_note"),
                    "s7_topB_rank": _int(row.get("topB_rank")), "s7_pool_rank": _int(row.get("pool_rank")),
                    "checkpoint_fingerprint": sec.get("checkpoint_fingerprint"),
                    "source": "historical_s7",
                }
        # Supplementary frozen Panther scoring for V1 top-200 (fills missing rows only).
        supp = (self._supp_structural.get(ds) or {}).get(key)
        if supp is not None:
            d = _num(supp.get("transe_l2"))
            thr = _num(supp.get("threshold_reference"))
            if thr is None:
                thr = sec.get("threshold")
            return {
                "state": "recorded",
                "track": "supplementary V1 top-200 (frozen Panther TransE)",
                "run_id": supp.get("scoring_campaign"),
                "transe_l2": d,
                "threshold": thr,
                "distance_below_threshold": (d < thr) if d is not None and thr is not None else None,
                "keep_decision": None,
                "keep_decision_recorded": False,
                "keep_note": "supplementary distance; historical filtering decision was not re-derived",
                "s7_topB_rank": None,
                "s7_pool_rank": None,
                "checkpoint_fingerprint": supp.get("checkpoint_sha256"),
                "source": "supplementary",
                "candidate_rank": _int(supp.get("candidate_rank")),
                "historical_filtering_decision": None,
            }
        if sec.get("state") != "recorded" and ds not in self._supp_structural and ds not in self._sequential:
            return {"state": "missing", "reason": sec.get("reason", "no recorded structural track for this dataset")}
        return {"state": "not_recorded", "reason": "no recorded TransE distance for this exact triple in the historical S7 pool, supplementary V1 top-200 layer, or sequential demo layer"}

    def semantic_for(self, ds: str, key: str) -> Dict[str, Any]:
        # OMNIA embedding-similarity RAG (manuscript protocol) takes priority over every older layer.
        if ds in self._rag_semantic:
            rag = self._rag_semantic[ds].get(key)
            if rag is None:
                return {"state": "not_recorded", "reason": "no embedding-RAG semantic record for this exact triple (only structurally retained candidates are validated)"}
            valid = rag.get("status") == "ok" and rag.get("verdict") in ("plausible", "implausible", "uncertain")
            return {
                "state": "recorded" if valid else "failed",
                "track": "OMNIA embedding-similarity RAG (all-mpnet-base-v2 + FAISS, k=2) + Mistral",
                "verdict": rag.get("verdict") if valid else None,
                "parsed_score": rag.get("parsed_score"),
                "status": rag.get("status"),
                "error": None if valid else "the recorded response has no parseable Score",
                "model": rag.get("model"),
                "model_digest": rag.get("model_digest"),
                "v1_rank": None,
                "latency_s": rag.get("latency_s"),
                "prompt": rag.get("prompt") or "",
                "raw": rag.get("answer"),
                "prompt_triple": None,
                "identifier_mismatch": False,
                "retrieved_context_recorded": bool(rag.get("retrieved_triples")),
                "retrieved_triples": rag.get("retrieved_triples") or [],
                "retrieved_similarity_l2": rag.get("retrieved_l2") or [],
                "context_note": "Observed training triples retrieved by embedding similarity (the two nearest facts), as in OMNIA.",
                "label_gaps": rag.get("label_gaps") or [],
                "source": "embedding_rag",
            }
        # Labeled-prompt revalidation takes priority over historical opaque-id diverse_regions records.
        lab_sem = (self._labeled_semantic.get(ds) or {}).get(key)
        if lab_sem is not None:
            verdict = lab_sem.get("verdict")
            valid = verdict in ("plausible", "implausible", "insufficient", "uncertain")
            retrieved = lab_sem.get("retrieved_triples") or []
            return {
                "state": "recorded" if valid else "failed",
                "track": "labeled_semantic_v1 structured train overlap + verified labels + Mistral",
                "verdict": verdict if valid else None,
                "parsed_score": lab_sem.get("parsed_score"),
                "status": lab_sem.get("status"),
                "error": None if valid else "invalid labeled_semantic verdict",
                "model": lab_sem.get("model"),
                "v1_rank": lab_sem.get("prep_rank"),
                "latency_s": None,
                "prompt": lab_sem.get("prompt") or "",
                "raw": lab_sem.get("answer"),
                "prompt_triple": None,
                "identifier_mismatch": False,
                "retrieved_context_recorded": bool(retrieved),
                "retrieved_triples": retrieved,
                "context_note": (
                    "Observed training triples retrieved by structured relation–entity overlap "
                    "(not embedding-similarity RAG); prompts use verified dataset labels."
                    if retrieved
                    else "no retrieved triples recorded for this call"
                ),
                "source": "labeled_semantic",
            }
        # Diverse-regions gated structured-RAG+Mistral records (historical opaque-id prompts).
        div_sem = (self._diverse_semantic.get(ds) or {}).get(key)
        if div_sem is not None:
            verdict = div_sem.get("verdict")
            valid = verdict in ("plausible", "implausible", "insufficient", "uncertain")
            retrieved = div_sem.get("retrieved_triples") or []
            return {
                "state": "recorded" if valid else "failed",
                "track": "diverse_regions_v1 gated structured RAG + Mistral (structurally retained only)",
                "verdict": verdict if valid else None,
                "parsed_score": div_sem.get("parsed_score"),
                "status": div_sem.get("status"),
                "error": None if valid else "invalid diverse_regions verdict",
                "model": div_sem.get("model"),
                "v1_rank": div_sem.get("prep_rank"),
                "latency_s": None,
                "prompt": div_sem.get("prompt") or "",
                "raw": div_sem.get("answer"),
                "prompt_triple": None,
                "identifier_mismatch": False,
                "retrieved_context_recorded": bool(retrieved),
                "retrieved_triples": retrieved,
                "context_note": (
                    "Retrieved training triples via structured relation–entity overlap "
                    "(not embedding-similarity RAG); historical prompt used opaque identifiers."
                    if retrieved
                    else "no retrieved triples recorded for this call"
                ),
                "source": "diverse_regions",
            }
        # Sequential gated RAG+Mistral records (retained only) take priority.
        seq_sem = (self._sequential_semantic.get(ds) or {}).get(key)
        if seq_sem is not None:
            verdict = seq_sem.get("verdict")
            valid = verdict in ("plausible", "implausible", "insufficient", "uncertain")
            retrieved = seq_sem.get("retrieved_triples") or []
            return {
                "state": "recorded" if valid else "failed",
                "track": "sequential_demo gated RAG + Mistral (structurally retained only)",
                "verdict": verdict if valid else None,
                "parsed_score": seq_sem.get("parsed_score"),
                "status": seq_sem.get("status"),
                "error": None if valid else "invalid sequential verdict",
                "model": seq_sem.get("model"),
                "v1_rank": seq_sem.get("v1_rank"),
                "latency_s": None,
                "prompt": seq_sem.get("prompt") or "",
                "raw": seq_sem.get("answer"),
                "prompt_triple": None,
                "identifier_mismatch": False,
                "retrieved_context_recorded": bool(retrieved),
                "retrieved_triples": retrieved,
                "context_note": (
                    "Retrieved training triples via structured relation–entity overlap "
                    "(not embedding-similarity RAG)."
                    if retrieved
                    else "no retrieved triples recorded for this call"
                ),
                "source": "sequential",
            }
        sec = self.sections.get(ds, {}).get("semantic") or {}
        # Filtered-out sequential candidates have no semantic stage by design.
        seq = (self._sequential.get(ds) or {}).get(key)
        if seq is not None and seq.get("decision") == "filtered_out":
            return {
                "state": "not_recorded",
                "reason": "structurally filtered out in the sequential campaign; not sent to semantic validation",
                "source": "sequential",
            }
        if sec.get("state") != "recorded":
            return {"state": "missing", "reason": sec.get("reason", "no recorded LLM traces for this dataset")}
        rec = self.frames(ds)["llm_by_key"].get(key)
        if rec is None:
            return {"state": "not_recorded", "reason": "the campaign sent only the top-40 OMNIA+ candidates to the LLM; this triple is not among them"}
        prompt = rec.get("prompt") or ""
        prompt_triple = None
        if "Triple: (" in prompt:
            prompt_triple = [x.strip() for x in prompt.split("Triple: (", 1)[1].split(")", 1)[0].split(",")]
        canonical = [rec["head"], rec["relation"], rec["tail"]]
        valid = rec.get("status") == "ok" and rec.get("verdict") in ("plausible", "implausible", "insufficient", "uncertain")
        return {
            "state": "recorded" if valid else "failed", "track": "LLM top-40 OMNIA+ (rank order, ungated)",
            "verdict": rec.get("verdict") if valid else None, "parsed_score": rec.get("parsed_score"), "status": rec.get("status"),
            "error": rec.get("error"), "model": rec.get("model"), "v1_rank": rec.get("v1_rank"), "latency_s": rec.get("latency_s"),
            "prompt": prompt, "raw": rec.get("raw"),
            "prompt_triple": prompt_triple, "identifier_mismatch": bool(prompt_triple and prompt_triple != canonical),
            "retrieved_context_recorded": False,
            "context_note": "the prompt carried provenance identifiers (sources, rule id, confidence, rt_freq) only; no retrieved graph context was saved",
        }

    # ------------------------------------------------------------------ candidate rows
    def _arm(self, row: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if row is None:
            return None
        return {"in_topB": bool(row["in_topB"]), "topB_rank": _int(row.get("topB_rank")), "pool_rank": _int(row.get("pool_rank")),
                "rank_score": _num(row.get("rank_score")), "sources": row.get("sources") or None}

    def _row_payload(self, ds: str, st: DatasetStore, key: str, per_arm: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
        h, r, t = json.loads(key)
        a0, v1 = self._arm(per_arm.get("A0_cluster")), self._arm(per_arm.get("V1_matched"))
        a_top, v_top = bool(a0 and a0["in_topB"]), bool(v1 and v1["in_topB"])
        membership = "both" if a_top and v_top else "omnia" if a_top else "omniaPlus" if v_top else "outside_topB"
        src = set()
        for x in per_arm.values():
            src |= {s for s in str(x.get("sources") or "").split("|") if s}
        rule_row = per_arm.get("V1_matched") or per_arm.get("A0_cluster") or {}
        rp = parse_rule_id(str(rule_row.get("rule_id") or "")) if rule_row.get("rule_id") else None
        rule = None
        if rp:
            rule = {**rp, "confidence": _num(rule_row.get("rule_confidence")), "support": _num(rule_row.get("rule_support")), "recorded": True}
        elif rule_row.get("rule_id"):
            rule = {"id": rule_row.get("rule_id"), "malformed": True, "recorded": True}
        return {
            "key": key, "head": h, "relation": r, "tail": t,
            "labels": {"head": _el(st, h), "relation": _rl(st, r), "tail": _el(st, t)},
            "arms": {"A0": a0, "V1": v1}, "membership": membership,
            "source_support": {"l0": "L0_omnia" in src, "l1": "L1_rule" in src, "tokens": sorted(src)},
            "rule": rule, "rt_freq": _num(rule_row.get("rt_freq")),
            "structural": self.structural_for(ds, key), "semantic": self.semantic_for(ds, key),
        }

    def _scope_rows(self, ds: str, entities: Iterable[str], policy: str, relations: Optional[Iterable[str]], population: str):
        st = self.store(ds)
        fr = self.frames(ds)
        cmp: pd.DataFrame = fr["cmp"]
        ents = sorted({str(e) for e in entities})
        rels = sorted({str(r) for r in (relations or [])})
        es = set(ents)
        hm, tm = cmp["head"].isin(es), cmp["tail"].isin(es)
        mask = hm if policy == "head" else (hm & tm) if policy == "both" else (hm | tm)
        if rels:
            mask &= cmp["relation"].isin(set(rels))
        sel = cmp[mask]
        if population == "global_topB":
            top_keys = set(sel.loc[sel["in_topB"], "key"])
            sel = sel[sel["key"].isin(top_keys)]
        per: Dict[str, Dict[str, Dict[str, Any]]] = {}
        for rec in sel.to_dict("records"):
            per.setdefault(rec["key"], {})[rec["arm"]] = rec
        return st, fr, ents, rels, sel, per

    def _passes(self, ds: str, st, fr, k: str, mem: str, arms: Dict[str, Dict[str, Any]], membership: Optional[str], arm: str,
                has_transe: Optional[bool], has_llm: Optional[bool], qn: Optional[str]) -> bool:
        if membership and mem != membership:
            return False
        if arm == "A0" and "A0_cluster" not in arms:
            return False
        if arm == "V1" and "V1_matched" not in arms:
            return False
        if arm == "RULE":
            src = set()
            for x in arms.values():
                src |= {s for s in str(x.get("sources") or "").split("|") if s}
            if "L1_rule" not in src and not any(x.get("rule_id") for x in arms.values()):
                return False
        # Structural filter includes supplementary / sequential distances, not only historical S7.
        has_struct = (
            k in fr["s7_by_key"]
            or k in (self._supp_structural.get(ds) or {})
            or k in (self._sequential.get(ds) or {})
        )
        if has_transe is True and not has_struct:
            return False
        if has_transe is False and has_struct:
            return False
        # Semantic filter requires a valid verdict; a failed LLM call is not “has_llm”.
        llm = fr["llm_by_key"].get(k)
        seq_sem = (self._sequential_semantic.get(ds) or {}).get(k)
        valid_llm = bool(
            (llm and llm.get("status") == "ok" and llm.get("verdict") in ("plausible", "implausible", "insufficient", "uncertain"))
            or (seq_sem and seq_sem.get("verdict") in ("plausible", "implausible", "insufficient", "uncertain"))
        )
        if has_llm is True and not valid_llm:
            return False
        if has_llm is False and valid_llm:
            return False
        if qn:
            h, r, t = json.loads(k)
            hay = " ".join([h, r, t, _el(st, h) or "", _rl(st, r) or "", _el(st, t) or ""]).lower()
            if qn not in hay:
                return False
        return True

    @staticmethod
    def _membership(arms: Dict[str, Dict[str, Any]]) -> str:
        a, v = arms.get("A0_cluster"), arms.get("V1_matched")
        at, vt = bool(a is not None and a["in_topB"]), bool(v is not None and v["in_topB"])
        return "both" if at and vt else "omnia" if at else "omniaPlus" if vt else "outside_topB"

    def overlay(self, ds: str, entities: Iterable[str], policy: str, relations: Optional[Iterable[str]], population: str,
                method: str, k: int, membership: Optional[str] = None, arm: Optional[str] = None,
                has_transe: Optional[bool] = None, has_llm: Optional[bool] = None, q: Optional[str] = None,
                list_partition: Optional[str] = None, mix: Optional[str] = None) -> Dict[str, Any]:
        """Rows to draw: for each method, its first k archived GLOBAL top-B ranks inside the frozen scope
        (after the explicit server filters), then the union by exact triple. Independent of the table page,
        its size and its order. Never re-ranked; rows outside a method's top-B are never drawn for it."""
        if population == "diverse_regions_v1" and ds in self._diverse_cohort:
            return self._overlay_diverse(ds, entities, policy, relations, k, has_transe, has_llm, q, list_partition=list_partition, mix=mix)
        if population == "sequential_T4" and ds in self._sequential_cohort:
            return self._overlay_sequential(ds, entities, policy, relations, k, has_transe, has_llm, q)
        st, fr, ents, rels, sel, per = self._scope_rows(ds, entities, policy, relations, population)
        filt_membership = membership if membership in ("both", "omnia", "omniaPlus", "outside_topB") else None
        filt_arm = arm if arm in ("A0", "V1", "RULE", "any") else "any"
        qn = (q or "").strip().lower() or None
        arms_wanted = ("A0_cluster", "V1_matched") if method == "compare" else ("A0_cluster",) if method == "A0" else ("V1_matched",)
        chosen: List[str] = []
        per_arm: Dict[str, Any] = {}
        for a in arms_wanted:
            ranked = sorted(((int(rec["topB_rank"]), key) for key, arms in per.items() if (rec := arms.get(a)) is not None and rec["in_topB"] and _int(rec.get("topB_rank"))),
                            key=lambda x: (x[0], x[1]))
            ranked = [(rk, key) for rk, key in ranked if self._passes(ds, st, fr, key, self._membership(per[key]), per[key], filt_membership, filt_arm, has_transe, has_llm, qn)]
            take = ranked[:k]
            per_arm[ARM_SHORT[a]] = {"topB_in_scope_after_filters": len(ranked), "drawn": len(take), "ranks": [rk for rk, _ in take]}
            chosen += [key for _, key in take]
        seen: Set[str] = set()
        keys = [x for x in chosen if not (x in seen or seen.add(x))]
        outside = sum(1 for key, arms in per.items() if self._membership(arms) == "outside_topB")
        return {
            "dataset_version": st.version, "archive_id": self.archive_id,
            "scope": {"entities": ents, "policy": policy, "relations": rels, "population": population},
            "method": method, "k": k, "filters": {"membership": filt_membership, "arm": filt_arm if filt_arm != "any" else None, "has_transe": has_transe, "has_llm": has_llm, "q": qn},
            "rows": [self._row_payload(ds, st, key, per[key]) for key in keys], "per_arm": per_arm,
            "outside_topB_in_scope_not_drawn": outside,
            "rule": "first k archived global top-B ranks per method inside the scope, union by exact triple; stored-pool rows outside top-B are never drawn as top-B",
        }
    def _overlay_sequential(
        self,
        ds: str,
        entities: Iterable[str],
        policy: str,
        relations: Optional[Iterable[str]],
        k: int,
        has_transe: Optional[bool],
        has_llm: Optional[bool],
        q: Optional[str],
    ) -> Dict[str, Any]:
        page = self._candidates_sequential(ds, entities, policy, relations, 0, max(k, 0), has_transe, has_llm, q)
        rows = page["rows"][:k]
        return {
            "dataset_version": page["dataset_version"],
            "archive_id": self.archive_id,
            "scope": page["scope"],
            "method": "V1",
            "k": k,
            "filters": page.get("filters") or {},
            "rows": rows,
            "per_arm": {"V1": {"topB_in_scope_after_filters": page["total"], "drawn": len(rows), "ranks": [r.get("structural", {}).get("candidate_rank") for r in rows]}},
            "outside_topB_in_scope_not_drawn": 0,
            "rule": "first k sequential T4 cohort rows inside the entity scope (canonical identities; not re-ranked)",
            "sequential_totals": page.get("sequential_totals"),
        }

    def _overlay_diverse(
        self,
        ds: str,
        entities: Iterable[str],
        policy: str,
        relations: Optional[Iterable[str]],
        k: int,
        has_transe: Optional[bool],
        has_llm: Optional[bool],
        q: Optional[str],
        list_partition: Optional[str] = None,
        mix: Optional[str] = None,
    ) -> Dict[str, Any]:
        if mix in ("provenance", "decision", "verdict"):
            # Draw every partition of the current stage within the budget (same order as the list with this mix).
            page = self._candidates_diverse(
                ds, entities, policy, relations, 0, max(k, 0), has_transe, has_llm, q, list_partition=list_partition, mix=mix
            )
            rows = page["rows"][:k]
        else:
            page = self._candidates_diverse(
                ds, entities, policy, relations, 0, max(k, 0), has_transe, has_llm, q, list_partition=list_partition
            )
            rows = page["rows"][:k]
        return {
            "dataset_version": page["dataset_version"],
            "archive_id": self.archive_id,
            "scope": page["scope"],
            "method": "V1",
            "k": k,
            "filters": page.get("filters") or {},
            "rows": rows,
            "per_arm": {"V1": {"topB_in_scope_after_filters": page["total"], "drawn": len(rows), "ranks": [r.get("structural", {}).get("candidate_rank") for r in rows]}},
            "outside_topB_in_scope_not_drawn": 0,
            "rule": "first k diverse_regions_v1 cohort rows inside the entity scope (canonical identities; not re-ranked)",
            "diverse_totals": page.get("diverse_totals"),
            "provenance_totals": page.get("provenance_totals"),
        }

    def _candidates_sequential(
        self,
        ds: str,
        entities: Iterable[str],
        policy: str,
        relations: Optional[Iterable[str]],
        offset: int,
        limit: int,
        has_transe: Optional[bool],
        has_llm: Optional[bool],
        q: Optional[str],
    ) -> Dict[str, Any]:
        """Serve the immutable sequential T4 cohort intersected with the requested entity scope."""
        st = self.store(ds)
        ents = sorted({str(e) for e in entities})
        rels = sorted({str(r) for r in (relations or [])})
        es = set(ents)
        rs = set(rels)
        qn = (q or "").strip().lower() or None
        cohort = self._sequential_cohort.get(ds) or []
        selected: List[Dict[str, Any]] = []
        counts = {"retained": 0, "filtered_out": 0, "plausible": 0, "implausible": 0}
        for row in cohort:
            h, r, t = row["head"], row["relation"], row["tail"]
            if policy == "head":
                ok = h in es
            elif policy == "both":
                ok = h in es and t in es
            else:
                ok = h in es or t in es
            if not ok:
                continue
            if rs and r not in rs:
                continue
            decision = row.get("decision")
            verdict = row.get("verdict")
            has_struct = decision in ("retained", "filtered_out")
            has_sem = verdict in ("plausible", "implausible", "insufficient", "uncertain")
            if has_transe is True and not has_struct:
                continue
            if has_transe is False and has_struct:
                continue
            if has_llm is True and not has_sem:
                continue
            if has_llm is False and has_sem:
                continue
            if qn:
                hay = " ".join([h, r, t, _el(st, h) or "", _rl(st, r) or "", _el(st, t) or ""]).lower()
                if qn not in hay:
                    continue
            if decision == "retained":
                counts["retained"] += 1
            elif decision == "filtered_out":
                counts["filtered_out"] += 1
            if verdict == "plausible":
                counts["plausible"] += 1
            elif verdict == "implausible":
                counts["implausible"] += 1
            elif verdict in ("uncertain", "insufficient"):
                counts["uncertain"] = counts.get("uncertain", 0) + 1
            selected.append(row)

        page = selected[offset: offset + limit]
        rows = []
        for row in page:
            key = row["key"]
            # Build a minimal arm payload so the UI can show provenance when present in archive frames.
            fr = self.frames(ds)
            per_arm: Dict[str, Dict[str, Any]] = {}
            for arm_name, short in (("A0_cluster", "A0"), ("V1_matched", "V1")):
                # frames may expose arm tables differently; fall back to empty arms
                pass
            # Prefer cmp frame lookup when available
            try:
                cmp: pd.DataFrame = fr["cmp"]
                hit = cmp[cmp["key"] == key]
                arms: Dict[str, Dict[str, Any]] = {}
                for rec in hit.to_dict("records"):
                    arms[str(rec["arm"])] = rec
                payload = self._row_payload(ds, st, key, arms)
            except Exception:
                h, r, t = row["head"], row["relation"], row["tail"]
                payload = {
                    "key": key,
                    "head": h,
                    "relation": r,
                    "tail": t,
                    "labels": {"head": _el(st, h), "relation": _rl(st, r), "tail": _el(st, t)},
                    "arms": {"A0": None, "V1": {"in_topB": False, "topB_rank": _int(row.get("v1_rank")), "pool_rank": _int(row.get("v1_rank")), "rank_score": None, "sources": None}},
                    "membership": "outside_topB",
                    "source_support": {"l0": False, "l1": False, "tokens": []},
                    "rule": None,
                    "rt_freq": None,
                    "structural": self.structural_for(ds, key),
                    "semantic": self.semantic_for(ds, key),
                }
            rows.append(payload)

        return {
            "dataset_version": st.version,
            "archive_id": self.archive_id,
            "scope": {"entities": ents, "policy": policy, "relations": rels, "population": "sequential_T4"},
            "order": "V1",
            "population": "sequential_T4",
            "population_rule": "immutable sequential T4 cohort (1000 candidates) intersected with the selected entity scope",
            "total": len(selected),
            "offset": offset,
            "limit": limit,
            "next_offset": offset + limit if offset + limit < len(selected) else None,
            "counts": counts,
            "counts_note": "sequential T4 decisions within the current scope",
            "by_arm": {},
            "rows": rows,
            "filters": {"membership": None, "arm": None, "has_transe": has_transe, "has_llm": has_llm, "q": qn},
            "scope_total_unfiltered": len(selected),
            "source": {
                "artifact": "sequential_demo/{dataset}/T4_cohort.jsonl",
                "campaign": (self._sequential_meta or {}).get("campaign"),
                "sha256": ((self._sequential_meta or {}).get("datasets") or {}).get(ds, {}).get("cohort_sha256"),
            },
            "sequential_totals": (self._sequential_meta or {}).get("totals"),
        }

    @staticmethod
    def _apply_list_partition(rows: List[Dict[str, Any]], list_partition: Optional[str]) -> List[Dict[str, Any]]:
        """Filter incident cohort rows by UI partition before pagination (server-side)."""
        part = (list_partition or "all").strip() or "all"
        if part == "all":
            return rows
        out: List[Dict[str, Any]] = []
        for row in rows:
            pc = row.get("provenance_class") or ""
            decision = row.get("decision")
            verdict = row.get("verdict")
            if part == "clustering" and pc == "cluster_only":
                out.append(row)
            elif part == "rules" and pc == "rule_only":
                out.append(row)
            elif part == "both" and pc == "both":
                out.append(row)
            elif part == "retained" and decision == "retained":
                out.append(row)
            elif part == "filtered_out" and decision == "filtered_out":
                out.append(row)
            elif part == "plausible" and verdict == "plausible":
                out.append(row)
            elif part == "implausible" and verdict == "implausible":
                out.append(row)
            elif part == "insufficient" and verdict in ("insufficient", "uncertain"):
                out.append(row)
            elif part in ("pending", "decided") and decision == "retained":
                # review decisions live in the session; the server narrows to the review queue (retained)
                out.append(row)
        return out

    @staticmethod
    def _interleave(rows: List[Dict[str, Any]], mix: Optional[str]) -> List[Dict[str, Any]]:
        """Round-robin across the stage's groups (cohort order kept inside each group) so that the first page and
        the drawn graph show every partition of the stage. Changes only the ORDER of rows, never a value or a count."""
        if mix not in ("provenance", "decision", "verdict"):
            return rows

        def group_of(row: Dict[str, Any]) -> str:
            if mix == "provenance":
                return str(row.get("provenance_class") or "")
            # raw cohort rows carry decision/verdict at top level; served rows nest them (structural/semantic)
            if mix == "decision":
                return str(row.get("decision") or (row.get("structural") or {}).get("filtering_decision") or "")
            v = str(row.get("verdict") or (row.get("semantic") or {}).get("verdict") or "")
            return "insufficient" if v == "uncertain" else v

        groups: Dict[str, List[Dict[str, Any]]] = {}
        for row in rows:
            groups.setdefault(group_of(row), []).append(row)
        if len(groups) < 2:
            return rows
        order = sorted(groups)
        out: List[Dict[str, Any]] = []
        i = 0
        while len(out) < len(rows):
            for g in order:
                if i < len(groups[g]):
                    out.append(groups[g][i])
            i += 1
        return out

    def _candidates_diverse(
        self,
        ds: str,
        entities: Iterable[str],
        policy: str,
        relations: Optional[Iterable[str]],
        offset: int,
        limit: int,
        has_transe: Optional[bool],
        has_llm: Optional[bool],
        q: Optional[str],
        list_partition: Optional[str] = None,
        mix: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Serve the immutable diverse_regions_v1 cohort intersected with the requested entity scope.

        Distinguishes:
        - incident_cohort: all prepared-cohort candidates incident to the selected entities (policy)
        - prepared_regions: curated region packs whose seed_entity is among the selected entities
        Default listed rows are the incident cohort (full exploration). Prepared-region stats are
        always returned separately so presenters never mix the two populations.
        """
        st = self.store(ds)
        ents = sorted({str(e) for e in entities})
        rels = sorted({str(r) for r in (relations or [])})
        es = set(ents)
        rs = set(rels)
        qn = (q or "").strip().lower() or None
        cohort = self._diverse_cohort.get(ds) or []

        def _prov_bucket() -> Dict[str, int]:
            return {"cluster_only": 0, "rule_only": 0, "both": 0, "unknown": 0}

        def _counts_bucket() -> Dict[str, int]:
            return {"retained": 0, "filtered_out": 0, "plausible": 0, "implausible": 0}

        def _tally(rows_in: List[Dict[str, Any]]) -> Tuple[Dict[str, int], Dict[str, int], Dict[str, int]]:
            counts = _counts_bucket()
            prov = _prov_bucket()
            for row in rows_in:
                decision = row.get("decision")
                verdict = row.get("verdict")
                if decision == "retained":
                    counts["retained"] += 1
                elif decision == "filtered_out":
                    counts["filtered_out"] += 1
                if verdict == "plausible":
                    counts["plausible"] += 1
                elif verdict == "implausible":
                    counts["implausible"] += 1
                elif verdict in ("uncertain", "insufficient"):
                    counts["uncertain"] = counts.get("uncertain", 0) + 1
                pc = row.get("provenance_class") or "unknown"
                prov[pc] = prov.get(pc, 0) + 1
            method = {
                "omnia_C": prov.get("cluster_only", 0) + prov.get("both", 0),
                "rules_R": prov.get("rule_only", 0) + prov.get("both", 0),
                "omnia_plus_CuR": len(rows_in),
            }
            return counts, prov, method

        selected: List[Dict[str, Any]] = []
        for row in cohort:
            h, r, t = row["head"], row["relation"], row["tail"]
            if policy == "head":
                ok = h in es
            elif policy == "both":
                ok = h in es and t in es
            else:
                ok = h in es or t in es
            if not ok:
                continue
            if rs and r not in rs:
                continue
            decision = row.get("decision")
            verdict = row.get("verdict")
            has_struct = decision in ("retained", "filtered_out")
            has_sem = verdict in ("plausible", "implausible", "insufficient", "uncertain")
            if has_transe is True and not has_struct:
                continue
            if has_transe is False and has_struct:
                continue
            if has_llm is True and not has_sem:
                continue
            if has_llm is False and has_sem:
                continue
            if qn:
                hay = " ".join([h, r, t, _el(st, h) or "", _rl(st, r) or "", _el(st, t) or ""]).lower()
                if qn not in hay:
                    continue
            selected.append(row)

        counts, prov_totals, method_totals = _tally(selected)
        scoped_total = len(selected)
        listed = self._apply_list_partition(selected, list_partition)
        listed = self._interleave(listed, mix)

        # Prepared-region packs for the selected seed entities (curated, not the full incident set).
        prepared_blocks: List[Dict[str, Any]] = []
        key_to_row = {row["key"]: row for row in cohort}
        for reg in self._diverse_regions.get(ds) or []:
            seed = str(reg.get("seed_entity") or "")
            if seed not in es:
                continue
            prep_rows: List[Dict[str, Any]] = []
            for item in reg.get("ids") or []:
                if isinstance(item, dict):
                    k = triple_key(str(item["h"]), str(item["r"]), str(item["t"]))
                else:
                    continue
                row = key_to_row.get(k)
                if row:
                    prep_rows.append(row)
            pc_counts, pp, pm = _tally(prep_rows)
            prepared_blocks.append(
                {
                    "region_id": reg.get("region_id"),
                    "seed_entity": seed,
                    "policy": reg.get("policy"),
                    "n_candidates": len(prep_rows),
                    "provenance_counts": dict(reg.get("provenance_counts") or pp),
                    "counts": pc_counts,
                    "method_totals": pm,
                    "note": "curated prepared region pack; subset of or equal to the incident cohort for this seed",
                }
            )

        page = listed[offset: offset + limit]
        rows = []
        for row in page:
            key = row["key"]
            h, r, t = row["head"], row["relation"], row["tail"]
            sources = str(row.get("sources") or "")
            if not sources:
                pc = row.get("provenance_class") or ""
                if pc == "both":
                    sources = "L0_omnia|L1_rule"
                elif pc == "rule_only":
                    sources = "L1_rule"
                elif pc == "cluster_only":
                    sources = "L0_omnia"
            tokens = sorted({s for s in sources.split("|") if s})
            rp = parse_rule_id(str(row.get("rule_id") or "")) if row.get("rule_id") else None
            rule = None
            if rp:
                rule = {**rp, "confidence": None, "support": None, "recorded": True}
            elif row.get("rule_id"):
                rule = {"id": row.get("rule_id"), "malformed": True, "recorded": True}
            # Membership here is generation provenance (not historical top-B ranks).
            pc = row.get("provenance_class") or ""
            membership = {"both": "both", "cluster_only": "omnia", "rule_only": "omniaPlus"}.get(pc, "outside_topB")
            payload = {
                "key": key,
                "head": h,
                "relation": r,
                "tail": t,
                "labels": {"head": _el(st, h), "relation": _rl(st, r), "tail": _el(st, t)},
                "arms": {
                    "A0": {"in_topB": False, "topB_rank": None, "pool_rank": None, "rank_score": None, "sources": sources if "L0" in sources else None}
                    if ("L0" in sources or pc in ("cluster_only", "both"))
                    else None,
                    "V1": {
                        "in_topB": False,
                        "topB_rank": None,
                        "pool_rank": None,
                        "rank_score": None,
                        "sources": sources or None,
                    },
                },
                "membership": membership,
                "source_support": {"l0": "L0_omnia" in tokens or "L0" in sources or pc in ("cluster_only", "both"), "l1": "L1_rule" in tokens or "L1" in sources or pc in ("rule_only", "both"), "tokens": tokens},
                "rule": rule,
                "rt_freq": None,
                "structural": self.structural_for(ds, key),
                "semantic": self.semantic_for(ds, key),
                "provenance_class": row.get("provenance_class"),
            }
            rows.append(payload)

        ds_meta = ((self._diverse_meta or {}).get("datasets") or {}).get(ds) or {}
        return {
            "dataset_version": st.version,
            "archive_id": self.archive_id,
            "scope": {"entities": ents, "policy": policy, "relations": rels, "population": "diverse_regions_v1"},
            "order": "V1",
            "population": "diverse_regions_v1",
            "population_rule": (
                "immutable diverse_regions_v1 prepared cohort intersected with the selected entity scope "
                "(incident cohort). Prepared region packs are reported separately and must not be mixed with incident stats."
            ),
            "total": len(listed),
            "scope_total_unfiltered": scoped_total,
            "offset": offset,
            "limit": limit,
            "next_offset": offset + limit if offset + limit < len(listed) else None,
            "counts": counts,
            "counts_note": "incident cohort within the current entity scope (server aggregates, not page-local)",
            "provenance_totals": prov_totals,
            "method_totals": method_totals,
            "list_partition": list_partition or "all",
            "filters": {
                "membership": None,
                "arm": None,
                "has_transe": has_transe,
                "has_llm": has_llm,
                "q": qn,
                "list_partition": list_partition or "all",
                "mix": mix,
            },
            "scope_populations": {
                "incident_cohort": {
                    "n": scoped_total,
                    "counts": counts,
                    "provenance_totals": prov_totals,
                    "method_totals": method_totals,
                    "definition": "all prepared-cohort candidates incident to the selected entities under the endpoint policy",
                },
                "prepared_regions": prepared_blocks,
            },
            "by_arm": {},
            "rows": rows,
            "source": {
                "artifact": "diverse_regions_demo/{dataset}/cohort.jsonl",
                "campaign": (self._diverse_meta or {}).get("campaign"),
                "sha256": ds_meta.get("cohort_sha256"),
            },
            "diverse_totals": (self._diverse_meta or {}).get("totals"),
            "regions_available": len(self._diverse_regions.get(ds) or []) or ds_meta.get("regions"),
        }

    def candidates(
        self,
        ds: str,
        entities: Iterable[str],
        policy: str,
        relations: Optional[Iterable[str]],
        population: str,
        order: str,
        offset: int,
        limit: int,
        membership: Optional[str] = None,
        arm: Optional[str] = None,
        has_transe: Optional[bool] = None,
        has_llm: Optional[bool] = None,
        q: Optional[str] = None,
        list_partition: Optional[str] = None,
        mix: Optional[str] = None,
    ) -> Dict[str, Any]:
        if population == "diverse_regions_v1" and ds in self._diverse_cohort:
            return self._candidates_diverse(
                ds, entities, policy, relations, offset, limit, has_transe, has_llm, q, list_partition=list_partition, mix=mix
            )
        if population == "sequential_T4" and ds in self._sequential_cohort:
            return self._candidates_sequential(ds, entities, policy, relations, offset, limit, has_transe, has_llm, q)
        st, fr, ents, rels, sel, per = self._scope_rows(ds, entities, policy, relations, population)
        counts = {"both": 0, "omnia_only": 0, "omnia_plus_only": 0, "outside_topB": 0}
        sort_rows: List[Tuple[Tuple, str, str]] = []
        big = 10 ** 9
        for k, arms in per.items():
            a, v = arms.get("A0_cluster"), arms.get("V1_matched")
            at, vt = bool(a is not None and a["in_topB"]), bool(v is not None and v["in_topB"])
            mem = "both" if at and vt else "omnia" if at else "omniaPlus" if vt else "outside_topB"
            counts["both" if at and vt else "omnia_only" if at else "omnia_plus_only" if vt else "outside_topB"] += 1
            ar = _int(a.get("topB_rank")) if at else None
            vr = _int(v.get("topB_rank")) if vt else None
            ap_ = _int(a.get("pool_rank")) if a is not None else None
            vp = _int(v.get("pool_rank")) if v is not None else None
            if order == "A0":
                key = (ar or big, ap_ or big, vr or big, k)
            elif order == "V1":
                key = (vr or big, vp or big, ar or big, k)
            else:
                key = (min(ar or big, vr or big), vr or big, ar or big, min(ap_ or big, vp or big), k)
            sort_rows.append((key, k, mem))
        sort_rows.sort(key=lambda x: x[0])
        population_rule = "rows in either method's archived global top-B, inside the scope" if population == "global_topB" else "every stored scoring-pool row inside the scope (not the full generated union)"
        if order in ("A0", "V1"):
            need = "A0_cluster" if order == "A0" else "V1_matched"
            if population == "global_topB":
                # single-method list: that method's own archived global top-B only (consistent population)
                sort_rows = [x for x in sort_rows if need in per[x[1]] and per[x[1]][need]["in_topB"]]
                population_rule = f"{ARM_SHORT[need]}'s own archived global top-B inside the scope"
            else:
                sort_rows = [x for x in sort_rows if need in per[x[1]]]
                population_rule = f"rows {ARM_SHORT[need]} stored in its scoring pool inside the scope (top-B and outside)"

        # Server-side filters applied after scope membership / order, before pagination.
        filt_membership = membership if membership in ("both", "omnia", "omniaPlus", "outside_topB") else None
        filt_arm = arm if arm in ("A0", "V1", "RULE", "any") else "any"
        qn = (q or "").strip().lower() or None
        filtered = [(sk, k) for sk, k, mem in sort_rows if self._passes(ds, st, fr, k, mem, per[k], filt_membership, filt_arm, has_transe, has_llm, qn)]

        # Presentation order for V1/compare: evidence tier across the full filtered population,
        # then the original scientific sort key within each tier. A0 keeps pure scientific order.
        if order in ("V1", "compare"):
            def _ev_tier(key: str) -> int:
                st_ok = self.structural_for(ds, key).get("state") == "recorded"
                se = self.semantic_for(ds, key)
                se_ok = se.get("state") == "recorded" and se.get("verdict") in ("plausible", "implausible", "insufficient", "uncertain")
                if st_ok and se_ok:
                    return 0
                if st_ok:
                    return 1
                if se_ok:
                    return 2
                return 3

            filtered = sorted(filtered, key=lambda x: (_ev_tier(x[1]), x[0]))

        page = filtered[offset: offset + limit]
        rows = [self._row_payload(ds, st, k, per[k]) for _, k in page]
        by_arm = {}
        for arm_name in ARMS_COMPARED:
            x = sel[sel["arm"] == arm_name]
            by_arm[ARM_SHORT[arm_name]] = {"topB_in_scope": int(x["in_topB"].sum()), "pool_in_scope": int(len(x))}
        filters_echo = {
            "membership": filt_membership,
            "arm": filt_arm if filt_arm != "any" else None,
            "has_transe": has_transe,
            "has_llm": has_llm,
            "q": qn,
        }
        return {
            "dataset_version": st.version, "archive_id": self.archive_id,
            "scope": {"entities": ents, "policy": policy, "relations": rels, "population": population},
            "order": order, "population": population, "population_rule": population_rule,
            "total": len(filtered), "offset": offset, "limit": limit,
            "next_offset": offset + limit if offset + limit < len(filtered) else None,
            "counts": counts, "counts_note": "membership counts of the whole scope population (before the method list and filters)",
            "by_arm": by_arm, "rows": rows, "filters": filters_echo,
            "scope_total_unfiltered": len(sort_rows),
            "source": {"artifact": "candidates.parquet (imported campaign top-B and stored pools)", "sha256": fr["file_sha"],
                       "run": self.sections[ds].get("run"), "runs": {ARM_SHORT[a]: (self.sections[ds]["generation"].get(a) or {}).get("run_id") for a in ARMS_COMPARED}},
        }

    # ------------------------------------------------------------------ completion summary (exact set accounting)
    @staticmethod
    def in_scope(policy: str, ents: set, rels: set, h: str, r: str, t: str) -> bool:
        """The stated scope predicate, applied identically to archived rows and to session additions."""
        if rels and r not in rels:
            return False
        if policy == "head":
            return h in ents
        if policy == "both":
            return h in ents and t in ents
        return h in ents or t in ents

    def scope_fingerprint(self, ds: str, ents: List[str], policy: str, rels: List[str], population: str) -> str:
        st = self.store(ds)
        raw = json.dumps([self.archive_id, st.version, ents, policy, rels, population, "A0_cluster|V1_matched"], separators=(",", ":"))
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]

    def comparison(self, ds: str, entities: Iterable[str], policy: str, relations: Optional[Iterable[str]], population: str,
                   session: Optional[Dict[str, Any]] = None, session_overlay: Optional[Dict[str, Any]] = None,
                   tab: str = "added", offset: int = 0, limit: int = 25, q: Optional[str] = None) -> Dict[str, Any]:
        """Exact OMNIA / OMNIA+ / session sets for one frozen scope and one archived population.

        A = canonical triples OMNIA (A0_cluster) placed in the population inside the scope, B = the same for
        OMNIA+ (V1_matched). top-B population: a method's archived global top-B; stored pool: every row the
        method's run saved (bounded pool, not the full generated universe). Counts come from the complete
        imported population, never from a page or the drawn overlay. An arm whose files are missing gives
        null (with a reason), never zero. Session additions are the final decisions only."""
        st, fr, ents, rels, sel, per = self._scope_rows(ds, entities, policy, relations, population)
        es, rs = set(ents), set(rels)
        gen = self.sections[ds].get("generation") or {}
        avail = {ARM_SHORT[a]: (gen.get(a) or {}).get("status") == "PRESENT" for a in ARMS_COMPARED}

        def member(arms: Dict[str, Any], a: str) -> bool:
            rec = arms.get(a)
            return rec is not None and (bool(rec["in_topB"]) if population == "global_topB" else True)

        A = {k for k, arms in per.items() if member(arms, "A0_cluster")} if avail["A0"] else None
        B = {k for k, arms in per.items() if member(arms, "V1_matched")} if avail["V1"] else None
        both = (A & B) if A is not None and B is not None else None
        a_only = (A - B) if A is not None and B is not None else None
        b_only = (B - A) if A is not None and B is not None else None
        union = (A | B) if A is not None and B is not None else None
        n = lambda s_: None if s_ is None else len(s_)  # noqa: E731

        def cov(keys: Optional[set], kind: str) -> Optional[int]:
            if keys is None:
                return None
            if kind == "structural":
                return sum(1 for k in keys if k in fr["s7_by_key"])
            return sum(1 for k in keys if k in fr["llm_by_key"])

        sem_sec = (self.sections[ds].get("semantic") or {}).get("state") == "recorded"
        str_sec = (self.sections[ds].get("structural") or {}).get("state") == "recorded"
        coverage = {
            "structural": {"recorded_for_dataset": str_sec, "A0": cov(A, "structural") if str_sec else None, "V1": cov(B, "structural") if str_sec else None,
                           "union": cov(union, "structural") if str_sec else None},
            "semantic": {"recorded_for_dataset": sem_sec, "A0": cov(A, "semantic") if sem_sec else None, "V1": cov(B, "semantic") if sem_sec else None,
                         "union": cov(union, "semantic") if sem_sec else None},
            "note": "a missing record is not a negative verdict; the archived LLM population is OMNIA+'s top-40, not gated by a structural filter",
        }

        # ---- session: final decisions only (one per triple), additions = unique accepted ∪ confirmed replacements
        sess: Optional[Dict[str, Any]] = None
        decisions = list((session or {}).get("decisions") or [])
        dec_by_key = {triple_key(*d["triple"]): d for d in decisions}
        added_items: List[Dict[str, Any]] = list((session_overlay or {}).get("added") or [])
        if session is not None and session_overlay is not None:
            n_acc = sum(1 for d in decisions if d["decision"] == "accept")
            n_corr = sum(1 for d in decisions if d["decision"] == "correct")
            corr_obs = len(session_overlay.get("corrections_already_observed") or [])
            valid_repl = n_corr - corr_obs
            in_sc = [a for a in added_items if self.in_scope(policy, es, rs, *a["triple"])]
            sess = {
                "id": session.get("id"), "revision": session.get("revision"),
                "decisions": len(decisions), "accepted": n_acc, "rejected": sum(1 for d in decisions if d["decision"] == "reject"),
                "uncertain": sum(1 for d in decisions if d["decision"] == "uncertain"), "corrected": n_corr,
                "unique_added": len(added_items), "added_in_scope": len(in_sc), "added_outside_scope": len(added_items) - len(in_sc),
                "added_via_accept": sum(1 for a in added_items if a.get("via") == "accept"),
                "added_via_correction": sum(1 for a in added_items if a.get("via") == "correction"),
                "corrections_already_observed": corr_obs,
                "duplicates_merged": max(0, n_acc + valid_repl - len(added_items)),
                "reviewed_in_scope": sum(1 for d in decisions if self.in_scope(policy, es, rs, *d["triple"])),
                "proposed_by_added": {
                    "both": sum(1 for a in in_sc if both is not None and triple_key(*a["triple"]) in both),
                    "omnia_only": sum(1 for a in in_sc if a_only is not None and triple_key(*a["triple"]) in a_only),
                    "omnia_plus_only": sum(1 for a in in_sc if b_only is not None and triple_key(*a["triple"]) in b_only),
                    "neither": sum(1 for a in in_sc if union is None or triple_key(*a["triple"]) not in union),
                },
                "rule": "unique accepted triples plus attendee-confirmed replacements that are not already observed; rejecting never removes an observed fact; a changed decision replaces the earlier one",
            }

        # ---- rows of the requested tab (pagination and search independent of what is drawn)
        def lab(h: str, r: str, t: str) -> Dict[str, Optional[str]]:
            return {"head": _el(st, h), "relation": _rl(st, r), "tail": _el(st, t)}

        def mem_of(k: str) -> Optional[str]:
            if union is None:
                return None
            return "both" if k in both else "omnia" if k in a_only else "omniaPlus" if k in b_only else "outside"

        def rank(k: str, a: str) -> Optional[int]:
            rec = (per.get(k) or {}).get(a)
            if rec is None:
                return None
            return _int(rec.get("topB_rank")) if population == "global_topB" else (_int(rec.get("pool_rank")) or _int(rec.get("topB_rank")))

        def evidence(k: str) -> Dict[str, Any]:
            s7 = fr["s7_by_key"].get(k)
            llm = fr["llm_by_key"].get(k)
            valid = bool(llm and llm.get("status") == "ok" and llm.get("verdict") in ("plausible", "implausible", "insufficient", "uncertain"))
            return {"structural_distance": _num(s7.get("transe_l2")) if s7 is not None else None, "structural_recorded": s7 is not None,
                    "semantic_verdict": llm.get("verdict") if valid else None, "semantic_recorded": llm is not None}

        def review(k: str) -> Optional[Dict[str, Any]]:
            d = dec_by_key.get(k)
            return {"decision": d["decision"], "note": d.get("note") or "", "corrected": d.get("corrected")} if d else None

        def row(h: str, r: str, t: str, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
            k = triple_key(h, r, t)
            return {"key": k, "head": h, "relation": r, "tail": t, "labels": lab(h, r, t), "membership": mem_of(k),
                    "ranks": {"A0": rank(k, "A0_cluster"), "V1": rank(k, "V1_matched")}, "in_scope": self.in_scope(policy, es, rs, h, r, t),
                    **evidence(k), "review": review(k), **(extra or {})}

        tab = tab if tab in ("added", "both", "omnia_only", "omnia_plus_only", "decisions") else "added"
        items: List[Dict[str, Any]] = []
        missing_reason = None
        if tab in ("both", "omnia_only", "omnia_plus_only"):
            keys = {"both": both, "omnia_only": a_only, "omnia_plus_only": b_only}[tab]
            if keys is None:
                missing_reason = "an arm's archived population is missing for this dataset; exclusive sets are not computed"
            else:
                big = 10 ** 9
                order = sorted(keys, key=lambda k: (min(rank(k, "A0_cluster") or big, rank(k, "V1_matched") or big), k))
                items = [row(*json.loads(k)) for k in order]
        elif tab == "added":
            for a in added_items:
                rep = a.get("replaces")
                items.append(row(*a["triple"], {"via": a.get("via"), "replaces": rep, "replaces_labels": lab(*rep) if rep else None}))
        else:
            for d in decisions:
                c = d.get("corrected")
                items.append(row(*d["triple"], {"corrected_labels": lab(*c) if c else None}))
        qn = (q or "").strip().lower()
        if qn:
            items = [x for x in items if qn in " ".join([x["head"], x["relation"], x["tail"], *(v or "" for v in x["labels"].values())]).lower()]
        total = len(items)
        page = items[offset: offset + limit]

        pop_text = (f"Top {self.sections[ds].get('run', {}).get('B', 'B')} per method, restricted to this region" if population == "global_topB"
                    else f"Stored candidates (up to {self.sections[ds].get('run', {}).get('P', 'P')} per method), restricted to this region")
        return {
            "dataset_version": st.version, "archive_id": self.archive_id,
            "fingerprint": self.scope_fingerprint(ds, ents, policy, rels, population),
            "scope": {"entities": ents, "policy": policy, "relations": rels, "population": population},
            "population_text": pop_text, "method_pairing": {"A0": "A0_cluster (OMNIA)", "V1": "V1_matched (OMNIA+)"},
            "counts_exact": True, "population_available": avail,
            "population_missing_reason": None if all(avail.values()) else "an arm's archived files are missing for this dataset",
            "methods": {"A0": {"total": n(A)}, "V1": {"total": n(B)}},
            "sets": {"both": n(both), "omnia_only": n(a_only), "omnia_plus_only": n(b_only), "union": n(union)},
            "coverage": coverage, "session": sess,
            "rows": {"tab": tab, "total": total, "offset": offset, "limit": limit, "items": page,
                     "next_offset": offset + limit if offset + limit < total else None, "missing_reason": missing_reason},
            "definitions": {
                "population": "each method's archived global top-B" if population == "global_topB" else "rows each method's run stored (bounded pool), not every generated candidate",
                "scope": {"head": "candidates whose head is in the region", "either": "candidates with head or tail in the region", "both": "candidates with both ends in the region"}[policy],
                "exclusive": "'only in OMNIA+' means OMNIA+ placed it in this population and OMNIA did not; it does not mean OMNIA could never generate it",
                "observed": "observed triples are counted by the client over the drawn view only (labelled 'in this view'); the training graph is unchanged",
            },
        }

    def overview(
        self,
        ds: str,
        hub_count: int = 40,
        node_cap: int = 60,
        edge_cap: int = 120,
        direction: str = "both",
    ) -> Dict[str, Any]:
        """Degree-ranked hub sample + 1-hop neighborhood (never a full-graph dump)."""
        st = self.store(ds)
        hub_count = max(1, min(int(hub_count), 80))
        node_cap = max(1, min(int(node_cap), 200))
        edge_cap = max(1, min(int(edge_cap), 400))
        if direction not in ("in", "out", "both"):
            direction = "both"
        order = np.argsort(-st.degree, kind="stable")
        hubs = [st.entities[int(i)] for i in order[:min(hub_count, node_cap)]]
        nb = graph.neighborhood(st, seeds=hubs, hops=1, direction=direction, relations=None, node_cap=node_cap, edge_cap=edge_cap, max_seeds=limits.HARD_NODE_CAP)
        return {
            "dataset_version": st.version,
            "archive_id": self.archive_id,
            "mode": "overview",
            "hubs": [{"id": h, "label": _el(st, h), "degree": int(st.degree[st.e2i[h]])} for h in hubs if h in st.e2i],
            "hub_count_requested": hub_count,
            "n_entities": int(st.nE),
            "n_relations": int(st.nR),
            "n_train_triples": int(len(st.h)),
            "note": "Hub-sampled 1-hop overview only; the full training graph is not loaded into the canvas.",
            **nb,
        }

    def candidate_detail(self, ds: str, h: str, r: str, t: str) -> Dict[str, Any]:
        st = self.store(ds)
        df = st.candidates
        key = triple_key(h, r, t)
        rows = df[(df["head"] == h) & (df["relation"] == r) & (df["tail"] == t)]
        per = {rec["arm"]: rec for rec in rows.to_dict("records")}
        div = (self._diverse.get(ds) or {}).get(key)
        if div and not any(a in per for a in ARMS_COMPARED):
            # Diverse-regions candidate absent from historical top-B parquet: build base from cohort provenance.
            sources = str(div.get("sources") or "")
            pc = div.get("provenance_class") or ""
            if not sources:
                sources = {"both": "L0_omnia|L1_rule", "rule_only": "L1_rule", "cluster_only": "L0_omnia"}.get(pc, "")
            tokens = sorted({s for s in sources.split("|") if s})
            rp = parse_rule_id(str(div.get("rule_id") or "")) if div.get("rule_id") else None
            rule = {**rp, "confidence": _num(div.get("rule_confidence")), "support": _num(div.get("rule_support")), "recorded": True} if rp else (
                {"id": div.get("rule_id"), "malformed": True, "recorded": True} if div.get("rule_id") else None
            )
            membership = {"both": "both", "cluster_only": "omnia", "rule_only": "omniaPlus"}.get(pc, "outside_topB")
            base = {
                "key": key,
                "head": h,
                "relation": r,
                "tail": t,
                "labels": {"head": _el(st, h), "relation": _rl(st, r), "tail": _el(st, t)},
                "arms": {
                    "A0": {"in_topB": False, "topB_rank": None, "pool_rank": None, "rank_score": None, "sources": sources if "L0" in sources else None}
                    if ("L0" in sources or pc in ("cluster_only", "both"))
                    else None,
                    "V1": {"in_topB": False, "topB_rank": None, "pool_rank": None, "rank_score": None, "sources": sources or None},
                },
                "membership": membership,
                "source_support": {
                    "l0": "L0_omnia" in tokens or pc in ("cluster_only", "both"),
                    "l1": "L1_rule" in tokens or pc in ("rule_only", "both"),
                    "tokens": tokens,
                },
                "rule": rule,
                "rt_freq": None,
                "structural": self.structural_for(ds, key),
                "semantic": self.semantic_for(ds, key),
                "provenance_class": pc,
            }
            arms_full = {
                "diverse_regions_v1": {
                    "provenance_class": pc,
                    "sources": sources,
                    "rule_id": div.get("rule_id"),
                    "prep_rank": div.get("prep_rank"),
                    "transe_l2": div.get("transe_l2"),
                    "decision": div.get("decision"),
                    "artifact": {"file": "diverse_regions_demo/{dataset}/by_key.json", "campaign": (self._diverse_meta or {}).get("campaign")},
                }
            }
        else:
            base = self._row_payload(ds, st, key, {a: per[a] for a in ARMS_COMPARED if a in per})
            fsha = self.frames(ds)["file_sha"]
            arms_full = {}
            for arm, rec in per.items():
                arms_full[ARM_SHORT.get(arm, arm)] = {
                    **(self._arm(rec) or {}),
                    "rule_id": rec.get("rule_id") or None,
                    "rule_confidence": _num(rec.get("rule_confidence")),
                    "rule_support": _num(rec.get("rule_support")),
                    "rt_freq": _num(rec.get("rt_freq")),
                    "run_id": (self.sections[ds]["generation"].get(arm) or {}).get("run_id"),
                    "artifact": {"file": "candidates.parquet", "sha256": fsha, "row_id": rec.get("cid"), "arm": arm},
                }
        obs = observed(st, h, r, t)
        rule = base.get("rule")
        paths_ = None
        if rule and not rule.get("malformed") and rule.get("body"):
            paths_ = rule_paths(st, h, t, list(rule["body"]), limit=6)
        want_cluster = bool(base.get("source_support", {}).get("l0"))
        cluster = cluster_support(st, h, r, t) if want_cluster else {"status": "not_applicable", "witnesses": []}
        if want_cluster:
            groups = cluster_groups(st, h, r, t)
            cluster = {**cluster, "clusters": groups["clusters"], "n_supporting_clusters": groups["n_supporting_clusters"]}
        rel_ids = {r}
        for p in (paths_ or {}).get("paths", []):
            rel_ids |= {e[1] for e in p["edges"]}
        for w in list(cluster.get("witnesses", [])) + list(cluster.get("clusters", [])):
            rel_ids |= {e[1] for e in w["edges"]}
        for c in cluster.get("clusters", []):
            ent_ids_c = {e[0] for e in c["edges"]} | {e[2] for e in c["edges"]}
            cluster.setdefault("_ents", set()).update(ent_ids_c)
        ent_ids = {h, t} | cluster.pop("_ents", set())
        for p in (paths_ or {}).get("paths", []):
            ent_ids |= {e[0] for e in p["edges"]} | {e[2] for e in p["edges"]}
        for w in cluster.get("witnesses", []):
            ent_ids |= {e[0] for e in w["edges"]} | {e[2] for e in w["edges"]}
        # retrieved semantic context is shown with readable labels too
        for x in ((base.get("semantic") or {}).get("retrieved_triples") or []):
            trip = (x.get("h"), x.get("r"), x.get("t")) if isinstance(x, dict) else tuple(x[:3]) if isinstance(x, (list, tuple)) and len(x) >= 3 else None
            if trip and all(isinstance(v, str) for v in trip):
                ent_ids |= {trip[0], trip[2]}
                rel_ids.add(trip[1])
        return {
            **base,
            "dataset_version": st.version,
            "archive_id": self.archive_id,
            "observed_in_training_graph": obs,
            "in_archive": bool(per) or bool(div),
            "arms_full": arms_full,
            "rule_evidence": {
                "recorded": rule,
                "observed_paths": paths_,
                "note": (
                    "rule id is recorded by the generation arm; confidence/support when present are recorded. "
                    "Two-hop paths are observed training edges found by index lookup against the training KG."
                ),
            },
            "cluster_evidence": {
                **cluster,
                "rt_freq_recorded": base.get("rt_freq"),
                "note": "reconstructed shared relation–tail patterns from the training graph (cluster membership was not saved by the run)",
            },
            "entity_labels": {e: _el(st, e) for e in ent_ids},
            "relation_labels": {x: _rl(st, x) for x in rel_ids},
        }

    # ------------------------------------------------------------------ recorded tracks (browse)
    def recorded_validation(self, ds: str, track: str, filt: str, offset: int, limit: int) -> Dict[str, Any]:
        st = self.store(ds)
        fr = self.frames(ds)
        top_v1 = set(fr["cmp"].loc[(fr["cmp"]["arm"] == "V1_matched") & fr["cmp"]["in_topB"], "key"])
        top_a0 = set(fr["cmp"].loc[(fr["cmp"]["arm"] == "A0_cluster") & fr["cmp"]["in_topB"], "key"])
        if track == "structural":
            sec = self.sections[ds].get("structural") or {}
            if sec.get("state") != "recorded":
                return {"state": "missing", "reason": sec.get("reason"), "rows": [], "total": 0}
            s7 = fr["s7"].sort_values(["topB_rank", "pool_rank"], na_position="last")
            thr = sec.get("threshold")
            if filt == "below_threshold":
                s7 = s7[s7["transe_l2"] < thr]
            elif filt == "above_threshold":
                s7 = s7[s7["transe_l2"] >= thr]
            elif filt == "in_generation_topB":
                ks = [triple_key(a, b, c) for a, b, c in zip(s7["head"], s7["relation"], s7["tail"])]
                s7 = s7[[k in top_v1 or k in top_a0 for k in ks]]
            total = len(s7)
            rows = []
            for rec in s7.iloc[offset: offset + limit].to_dict("records"):
                k = triple_key(rec["head"], rec["relation"], rec["tail"])
                rows.append({"key": k, "head": rec["head"], "relation": rec["relation"], "tail": rec["tail"],
                             "labels": {"head": _el(st, rec["head"]), "relation": _rl(st, rec["relation"]), "tail": _el(st, rec["tail"])},
                             "transe_l2": _num(rec["transe_l2"]), "threshold": thr, "s7_topB_rank": _int(rec.get("topB_rank")), "s7_pool_rank": _int(rec.get("pool_rank")),
                             "in_V1_topB": k in top_v1, "in_A0_topB": k in top_a0, "has_llm": k in fr["llm_by_key"]})
            return {"state": "recorded", "track": "S7_adaptive scoring pool", "threshold": thr, "keep_note": sec.get("keep_note"),
                    "order": "archived S7 rank (top-B first, then pool rank)", "total": total, "offset": offset, "rows": rows,
                    "next_offset": offset + limit if offset + limit < total else None}
        if track == "semantic":
            sec = self.sections[ds].get("semantic") or {}
            if sec.get("state") != "recorded":
                return {"state": "missing", "reason": sec.get("reason"), "rows": [], "total": 0}
            recs = sorted(fr["llm_by_key"].values(), key=lambda v: (v.get("v1_rank") or 10 ** 9))
            if filt in ("plausible", "implausible", "insufficient", "uncertain"):
                recs = [v for v in recs if v.get("verdict") == filt]
            elif filt == "failed":
                recs = [v for v in recs if v.get("status") != "ok"]
            total = len(recs)
            rows = []
            for v in recs[offset: offset + limit]:
                k = triple_key(v["head"], v["relation"], v["tail"])
                rows.append({"key": k, "head": v["head"], "relation": v["relation"], "tail": v["tail"],
                             "labels": {"head": _el(st, v["head"]), "relation": _rl(st, v["relation"]), "tail": _el(st, v["tail"])},
                             "verdict": v.get("verdict"), "status": v.get("status"), "v1_rank": v.get("v1_rank"), "model": v.get("model"),
                             "has_structural": k in fr["s7_by_key"]})
            return {"state": "recorded", "track": "LLM top-40 OMNIA+ (rank order, ungated)", "order": "archived V1 rank",
                    "total": total, "offset": offset, "rows": rows, "next_offset": offset + limit if offset + limit < total else None,
                    "context_note": sec.get("context_note"), "prompt_identifier_mismatch": sec.get("prompt_identifier_mismatch")}
        raise ValueError("track must be structural or semantic")

    # ------------------------------------------------------------------ graph exploration (observed training graph only)
    def neighborhood(self, ds: str, **kw: Any) -> Dict[str, Any]:
        return graph.neighborhood(self.store(ds), **kw)

    def expansion_preview(self, ds: str, node: str, **kw: Any) -> Dict[str, Any]:
        return graph.preview(self.store(ds), node, archive_id=self.archive_id, **kw)

    def expansion_page(self, ds: str, node: str, **kw: Any) -> Dict[str, Any]:
        return graph.browse(self.store(ds), node, archive_id=self.archive_id, **kw)

    def expansion(self, ds: str, node: str, relations: List[str], direction: str, limit: int, exclude: Iterable[str]) -> Dict[str, Any]:
        return graph.legacy_expansion(self.store(ds), node, relations, direction, limit, exclude)

    def incidence_counts(self, ds: str, **kw: Any) -> Dict[str, Any]:
        return graph.incidence_counts(self.store(ds), **kw)

    def verify_triples(self, ds: str, triples: List[List[str]]) -> List[Optional[bool]]:
        st = self.store(ds)
        return [observed(st, *t[:3]) if isinstance(t, list) and len(t) == 3 else None for t in triples[:500]]
