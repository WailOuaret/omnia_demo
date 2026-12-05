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
from typing import Any, Dict, Iterable, List, Optional, Tuple

import numpy as np
import pandas as pd

from . import paths
from .evidence import cluster_support, observed, parse_rule_id, rule_paths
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
        self.verify_seconds = round(time.time() - t0, 2)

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
        if sec.get("state") != "recorded":
            return {"state": "missing", "reason": sec.get("reason", "no recorded structural track for this dataset")}
        row = self.frames(ds)["s7_by_key"].get(key)
        if row is None:
            return {"state": "not_recorded", "reason": "this exact triple is not in the archived S7 scoring pool (the only TransE scores the campaign saved)"}
        thr = sec.get("threshold")
        d = _num(row.get("transe_l2"))
        return {
            "state": "recorded", "track": "S7_adaptive scoring pool", "run_id": (self.sections[ds]["generation"].get("S7_adaptive") or {}).get("run_id"),
            "transe_l2": d, "threshold": thr, "distance_below_threshold": (d < thr) if d is not None and thr is not None else None,
            "keep_decision": None, "keep_decision_recorded": False, "keep_note": sec.get("keep_note"),
            "s7_topB_rank": _int(row.get("topB_rank")), "s7_pool_rank": _int(row.get("pool_rank")),
            "checkpoint_fingerprint": sec.get("checkpoint_fingerprint"),
        }

    def semantic_for(self, ds: str, key: str) -> Dict[str, Any]:
        sec = self.sections.get(ds, {}).get("semantic") or {}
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
        valid = rec.get("status") == "ok" and rec.get("verdict") in ("plausible", "implausible", "insufficient")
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
    ) -> Dict[str, Any]:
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
        counts = {"both": 0, "omnia_only": 0, "omnia_plus_only": 0, "outside_topB": 0}
        sort_rows: List[Tuple[Tuple, str]] = []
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
        if order in ("A0", "V1"):
            need = "A0_cluster" if order == "A0" else "V1_matched"
            sort_rows = [x for x in sort_rows if need in per[x[1]]]

        # Server-side filters applied after scope membership / order, before pagination.
        filt_membership = membership if membership in ("both", "omnia", "omniaPlus", "outside_topB") else None
        filt_arm = arm if arm in ("A0", "V1", "RULE", "any") else "any"
        qn = (q or "").strip().lower() or None
        filtered: List[Tuple[Tuple, str]] = []
        for sort_key, k, mem in sort_rows:
            if filt_membership and mem != filt_membership:
                continue
            arms = per[k]
            if filt_arm == "A0" and "A0_cluster" not in arms:
                continue
            if filt_arm == "V1" and "V1_matched" not in arms:
                continue
            if filt_arm == "RULE":
                src = set()
                for x in arms.values():
                    src |= {s for s in str(x.get("sources") or "").split("|") if s}
                if "L1_rule" not in src and not any(x.get("rule_id") for x in arms.values()):
                    continue
            if has_transe is True and k not in fr["s7_by_key"]:
                continue
            if has_transe is False and k in fr["s7_by_key"]:
                continue
            if has_llm is True and k not in fr["llm_by_key"]:
                continue
            if has_llm is False and k in fr["llm_by_key"]:
                continue
            if qn:
                h, r, t = json.loads(k)
                hay = " ".join(
                    [
                        h,
                        r,
                        t,
                        _el(st, h) or "",
                        _rl(st, r) or "",
                        _el(st, t) or "",
                    ]
                ).lower()
                if qn not in hay:
                    continue
            filtered.append((sort_key, k))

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
            "order": order, "population": population, "total": len(filtered), "offset": offset, "limit": limit,
            "next_offset": offset + limit if offset + limit < len(filtered) else None,
            "counts": counts, "by_arm": by_arm, "rows": rows, "filters": filters_echo,
            "scope_total_unfiltered": len(sort_rows),
            "source": {"artifact": "candidates.parquet (imported campaign top-B and stored pools)", "sha256": fr["file_sha"],
                       "run": self.sections[ds].get("run"), "runs": {ARM_SHORT[a]: (self.sections[ds]["generation"].get(a) or {}).get("run_id") for a in ARMS_COMPARED}},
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
        hubs = [st.entities[int(i)] for i in order[:hub_count]]
        nb = st.neighborhood(seeds=hubs, hops=1, direction=direction, relations=None, node_cap=node_cap, edge_cap=edge_cap)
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
        base = self._row_payload(ds, st, key, {a: per[a] for a in ARMS_COMPARED if a in per})
        fsha = self.frames(ds)["file_sha"]
        arms_full = {}
        for arm, rec in per.items():
            arms_full[ARM_SHORT.get(arm, arm)] = {**(self._arm(rec) or {}), "rule_id": rec.get("rule_id") or None,
                                                 "rule_confidence": _num(rec.get("rule_confidence")), "rule_support": _num(rec.get("rule_support")),
                                                 "rt_freq": _num(rec.get("rt_freq")), "run_id": (self.sections[ds]["generation"].get(arm) or {}).get("run_id"),
                                                 "artifact": {"file": "candidates.parquet", "sha256": fsha, "row_id": rec.get("cid"), "arm": arm}}
        obs = observed(st, h, r, t)
        rule = base.get("rule")
        paths_ = None
        if rule and not rule.get("malformed"):
            paths_ = rule_paths(st, h, t, rule["body"], limit=6)
        cluster = cluster_support(st, h, r, t) if base["source_support"]["l0"] else {"status": "not_applicable", "witnesses": []}
        rel_ids = {r}
        for p in (paths_ or {}).get("paths", []):
            rel_ids |= {e[1] for e in p["edges"]}
        for w in cluster.get("witnesses", []):
            rel_ids |= {e[1] for e in w["edges"]}
        ent_ids = {h, t}
        for p in (paths_ or {}).get("paths", []):
            ent_ids |= {e[0] for e in p["edges"]} | {e[2] for e in p["edges"]}
        for w in cluster.get("witnesses", []):
            ent_ids |= {e[0] for e in w["edges"]} | {e[2] for e in w["edges"]}
        return {
            **base, "dataset_version": st.version, "archive_id": self.archive_id,
            "observed_in_training_graph": obs, "in_archive": bool(per),
            "arms_full": arms_full,
            "rule_evidence": {"recorded": rule, "observed_paths": paths_,
                              "note": "rule, confidence and support are recorded by the HPC run; the paths are observed training edges found by index lookup (reconstructed). A rule is a statistical pattern, not proof."},
            "cluster_evidence": {**cluster, "rt_freq_recorded": base.get("rt_freq"),
                                 "note": "reconstructed from the training graph: the run did not save cluster membership"},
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
            if filt in ("plausible", "implausible", "insufficient"):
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

    # ------------------------------------------------------------------ graph exploration helpers (observed graph only)
    def expansion_preview(self, ds: str, node: str) -> Dict[str, Any]:
        st = self.store(ds)
        e = st.e2i.get(node)
        if e is None:
            raise KeyError(node)
        out_r, _ = st.out_edges(e)
        _, in_r = st.in_edges(e)  # in_edges returns (heads, relations)
        rows = []
        for direction, arr in (("out", out_r), ("in", in_r)):
            if len(arr):
                ids, cnt = np.unique(arr, return_counts=True)
                for i, c in sorted(zip(ids.tolist(), cnt.tolist()), key=lambda x: (-x[1], x[0])):
                    rid = st.relations[i]
                    rows.append({"relation": rid, "label": _rl(st, rid), "direction": direction, "count": int(c)})
        return {"node": node, "label": _el(st, node), "degree": int(st.degree[e]), "out_degree": int(st.out_deg[e]),
                "in_degree": int(st.in_deg[e]), "groups": rows, "exact": True}

    def expansion(self, ds: str, node: str, relations: List[str], direction: str, limit: int, exclude: Iterable[str]) -> Dict[str, Any]:
        st = self.store(ds)
        e = st.e2i.get(node)
        if e is None:
            raise KeyError(node)
        want = {st.r2i[r] for r in relations if r in st.r2i}
        excl = set(exclude)
        edges, new_nodes, available = [], [], 0
        seen = set()
        for d in (("out", "in") if direction == "both" else (direction,)):
            if d == "out":
                rr, nn = st.out_edges(e)
            else:
                nn, rr = st.in_edges(e)  # (heads, relations)
            for r_, n_ in zip(rr.tolist(), nn.tolist()):
                if want and r_ not in want:
                    continue
                available += 1
                if len(edges) >= limit:
                    continue
                nid = st.entities[n_]
                h_, t_ = (node, nid) if d == "out" else (nid, node)
                edges.append({"source": h_, "target": t_, "relation": st.relations[r_], "relation_label": _rl(st, st.relations[r_])})
                if nid not in excl and nid not in seen:
                    seen.add(nid)
                    new_nodes.append(st.node_payload(n_))
        return {"node": node, "direction": direction, "relations": sorted(relations), "edges": edges, "nodes": new_nodes,
                "available": available, "shown": len(edges), "omitted": max(0, available - len(edges))}

    def verify_triples(self, ds: str, triples: List[List[str]]) -> List[Optional[bool]]:
        st = self.store(ds)
        return [observed(st, *t[:3]) if isinstance(t, list) and len(t) == 3 else None for t in triples[:500]]
