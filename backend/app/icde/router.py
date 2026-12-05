"""/api/icde/v1 — local interactive demonstration API (mounted only when OMNIA_ICDE_ENABLE=1)."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import time
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import PlainTextResponse, Response
from pydantic import BaseModel, Field

from . import adaptation, config, generation, semantic, sessions, structural
from .dataset_store import DatasetCorrupted, DatasetNotImported, DatasetStore, catalog, get_store
from .jobs import manager
from .research import probe

router = APIRouter(prefix="/api/icde/v1", tags=["icde"])
ARMS = ("A0_cluster", "RULE_only", "V1_matched", "S7_adaptive")


# ============================================================================ helpers
def _store(ds: str) -> DatasetStore:
    try:
        return get_store(ds)
    except DatasetNotImported:
        raise HTTPException(404, f"dataset {ds!r} is not imported (run scripts/import_icde_artifacts.py)")
    except DatasetCorrupted as exc:
        raise HTTPException(409, {"error": "DATASET_INTEGRITY_FAILED", "dataset": ds, "problems": exc.problems,
                                  "fix": "re-run scripts/import_icde_artifacts.py; nothing is served from a copy that fails its manifest"})


def cid_of(store: DatasetStore, h: str, r: str, t: str) -> str:
    raw = f"{store.version}\t{h}\t{r}\t{t}".encode("utf-8")
    return "t" + hashlib.sha256(raw).hexdigest()[:20]


def _clean(v: Any) -> Any:
    if isinstance(v, (np.floating,)):
        v = float(v)
    if isinstance(v, float) and not np.isfinite(v):
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.bool_,)):
        return bool(v)
    return v


def _in_policy(h: str, t: str, scope: set, policy: str) -> bool:
    if policy == "head":
        return h in scope
    if policy == "both":
        return h in scope and t in scope
    return h in scope or t in scope


def _labels(store: DatasetStore, h: str, r: str, t: str) -> Dict[str, Optional[str]]:
    return {"head": store.entity_label(h), "relation": store.relation_label(r), "tail": store.entity_label(t)}


def _semantic_recorded(store: DatasetStore, cid: str) -> Optional[Dict[str, Any]]:
    rec = store.llm_records.get(cid)
    if not rec:
        return None
    return {
        "status": "RECORDED",
        "verdict": rec.get("verdict"),
        "parsed_score": rec.get("parsed_score"),
        "raw": rec.get("raw"),
        "prompt": rec.get("prompt"),
        "latency_s": rec.get("latency_s"),
        "model": rec.get("model"),
        "v1_rank": rec.get("v1_rank"),
        "structural_status_at_recorded_run": rec.get("structural_status_at_recorded_run"),
        "trace_match": rec.get("trace_match"),
        "note": "Recorded campaign LLM stage: top-40 V1 candidates, not gated by the structural filter.",
    }


def _archived_by_triple(store: DatasetStore, df: pd.DataFrame) -> Dict[tuple, Dict[str, Any]]:
    out: Dict[tuple, Dict[str, Any]] = {}
    for rec in df.itertuples(index=False):
        k = (rec.head, rec.relation, rec.tail)
        d = out.setdefault(k, {"cid": rec.cid, "arms": {}})
        d["arms"][rec.arm] = {
            "in_topB": bool(rec.in_topB),
            "topB_rank": int(rec.topB_rank) if rec.topB_rank and rec.topB_rank > 0 else None,
            "pool_rank": int(rec.pool_rank) if rec.pool_rank and rec.pool_rank > 0 else None,
            "rank_score": _clean(rec.rank_score),
            "pre_score": _clean(rec.pre_score),
            "sources": _clean(rec.sources) or None,
        }
        for f in ("rule_id", "rule_confidence", "rule_support", "rt_freq", "type_score", "query_family"):
            v = _clean(getattr(rec, f))
            if v is not None and v != "" and f not in d:
                d[f] = v
    # Each arm records only the generators it used (RULE_only never runs L0), so the triple-level
    # source is the union over arms: a V1_matched row "L0_omnia|L1_rule" must not be hidden by a
    # RULE_only row "L1_rule".
    for d in out.values():
        toks = {t for a in d["arms"].values() for t in str(a.get("sources") or "").split("|") if t}
        if toks:
            d["sources"] = "|".join(sorted(toks))
    return out


# ============================================================================ status
@router.get("/health")
def health() -> Dict[str, Any]:
    cat = catalog()
    return {
        "enabled": True,
        "import_dir": str(config.import_dir()),
        "import_status": cat.get("status", "IMPORTED"),
        "datasets": len(cat.get("datasets", [])),
        "research": probe(),
        "ollama": semantic.ollama_status(),
        "adaptation": adaptation.availability(),
        "limits": {
            "default_node_cap": config.DEFAULT_NODE_CAP,
            "default_edge_cap": config.DEFAULT_EDGE_CAP,
            "hard_node_cap": config.HARD_NODE_CAP,
            "hard_edge_cap": config.HARD_EDGE_CAP,
            "max_hops": config.MAX_HOPS,
            "max_scope_entities": config.MAX_SCOPE_ENTITIES,
            "max_llm_calls_per_job": config.MAX_LLM_CALLS_PER_JOB,
            "job_timeout_s": config.LIVE_JOB_TIMEOUT_S,
        },
    }


@router.get("/datasets")
def datasets() -> Dict[str, Any]:
    cat = catalog()
    items = []
    for x in cat.get("datasets", []):
        ds = x.get("id") or x.get("dataset_version", "").split("@")[0]
        integrity: Dict[str, Any] = {"status": "VERIFIED"}
        try:
            m = get_store(ds).manifest
        except DatasetCorrupted as exc:
            m, integrity = {}, {"status": "FAILED", "problems": exc.problems}
        except DatasetNotImported:
            m, integrity = {}, {"status": "NOT_IMPORTED"}
        items.append(
            {
                "id": ds,
                "integrity": integrity,
                "dataset_version": x.get("dataset_version"),
                "status": x.get("status"),
                "family": m.get("family"),
                "regime": m.get("regime"),
                "n_entities": m.get("n_entities_train"),
                "n_relations": m.get("n_relations_train"),
                "n_train": (m.get("split_counts_dedup") or {}).get("train"),
                "eligible_reference_positives": m.get("eligible_reference_positives"),
                "capabilities": x.get("capabilities"),
                "structural_local_reproduction": structural.local_checkpoint(ds) is not None,
                "adaptation_live": ds == adaptation.DATASET and adaptation.availability()["available"],
                "label_coverage": (m.get("labels") or {}).get("coverage"),
            }
        )
    return {"import_version": cat.get("import_version"), "generated_at": cat.get("generated_at"), "datasets": items}


@router.get("/datasets/{ds}")
def dataset(ds: str) -> Dict[str, Any]:
    st = _store(ds)
    m = dict(st.manifest)
    m.pop("checks", None)
    m.pop("source_artifacts", None)
    m["structural_status"] = structural.status(st)
    m["semantic_status"] = {"recorded_traces": len(st.llm_records), "live": semantic.ollama_status()}
    m["adaptation_live"] = ds == adaptation.DATASET and adaptation.availability()["available"]
    return m


@router.get("/datasets/{ds}/checks")
def dataset_checks(ds: str) -> Dict[str, Any]:
    st = _store(ds)
    return {"dataset_version": st.version, "checks": st.manifest.get("checks", []), "summary": st.manifest.get("checks_summary")}


@router.get("/datasets/{ds}/entities")
def entities(ds: str, q: str = "", offset: int = 0, limit: int = Query(20, le=100)) -> Dict[str, Any]:
    return _store(ds).search_entities(q, offset=max(0, offset), limit=limit)


@router.get("/datasets/{ds}/suggestions")
def suggestions(ds: str, limit: int = Query(10, le=50)) -> Dict[str, Any]:
    """Starting entities: distinct heads of the archived OMNIA+ (V1) and OMNIA (A0) top-B candidates.

    Derived from archived candidate rankings only (no evaluation reference data)."""
    st = _store(ds)
    df = st.candidates
    out: List[Dict[str, Any]] = []
    seen = set()
    for arm in ("V1_matched", "A0_cluster"):
        top = df[(df["arm"] == arm) & df["in_topB"]].sort_values("topB_rank")
        for h, rank in zip(top["head"].tolist(), top["topB_rank"].tolist()):
            if h in seen or h not in st.e2i:
                continue
            seen.add(h)
            out.append({"id": h, "label": st.entity_label(h), "degree": int(st.degree[st.e2i[h]]),
                        "reason": f"head of {arm} top-B candidate #{int(rank)}"})
            if len(out) >= limit:
                break
        if len(out) >= limit:
            break
    return {"dataset_version": st.version, "items": out, "source": "archived candidate rankings (no reference data)"}


@router.get("/datasets/{ds}/relations")
def relations(ds: str, q: str = "") -> Dict[str, Any]:
    return _store(ds).search_relations(q)


class NeighborhoodBody(BaseModel):
    seeds: List[str]
    hops: int = 1
    direction: str = "both"
    relations: Optional[List[str]] = None
    node_cap: int = config.DEFAULT_NODE_CAP
    edge_cap: int = config.DEFAULT_EDGE_CAP
    per_node: int = config.PER_NODE_NEIGHBOR_PAGE
    expand: Optional[Dict[str, int]] = None
    collapsed: Optional[List[str]] = None


@router.post("/datasets/{ds}/neighborhood")
def neighborhood(ds: str, body: NeighborhoodBody) -> Dict[str, Any]:
    st = _store(ds)
    if not body.seeds:
        raise HTTPException(422, "at least one seed entity is required")
    if body.direction not in ("in", "out", "both"):
        raise HTTPException(422, "direction must be in|out|both")
    t0 = time.time()
    res = st.neighborhood(
        body.seeds[:20], hops=body.hops, direction=body.direction, relations=body.relations,
        node_cap=body.node_cap, edge_cap=body.edge_cap, per_node=body.per_node,
        expand=body.expand, collapsed=body.collapsed,
    )
    res["elapsed_ms"] = round(1000 * (time.time() - t0), 1)
    return res


@router.get("/datasets/{ds}/rules")
def rules(ds: str) -> Dict[str, Any]:
    st = _store(ds)
    info = generation.global_l1(st)
    tab = generation.rule_table(st)
    for x in tab:
        x["labels"] = {"body": [st.relation_label(b) for b in x["body"]], "head": st.relation_label(x["head"])}
    return {"dataset_version": st.version, "rules": tab, "n_rule_candidates_global": info["n_candidates"],
            "source": info["source"], "params": info["params"], "seconds": info["seconds"]}


# ============================================================================ candidates: prepared replay
class ScopeBody(BaseModel):
    entities: List[str]
    policy: str = "head"
    relations: Optional[List[str]] = None
    arms: Optional[List[str]] = None
    only_topB: bool = False
    limit: int = Field(300, le=5000)
    offset: int = 0


@router.post("/datasets/{ds}/candidates/replay")
def replay(ds: str, body: ScopeBody) -> Dict[str, Any]:
    st = _store(ds)
    if body.policy not in generation.POLICIES:
        raise HTTPException(422, f"policy must be one of {generation.POLICIES}")
    scope = set(body.entities[: config.MAX_SCOPE_ENTITIES])
    arms = [a for a in (body.arms or ARMS) if a in ARMS]
    df = st.candidate_rows_for_entities(scope)
    if len(df):
        df = df[[_in_policy(h, t, scope, body.policy) for h, t in zip(df["head"], df["tail"])]]
        df = df[df["arm"].isin(arms)]
        if body.relations:
            df = df[df["relation"].isin(set(body.relations))]
    by = _archived_by_triple(st, df) if len(df) else {}
    rows = []
    for (h, r, t), d in by.items():
        if body.only_topB and not any(a["in_topB"] for a in d["arms"].values()):
            continue
        d.update({"head": h, "relation": r, "tail": t, "labels": _labels(st, h, r, t)})
        srec = structural.recorded_scores(st, [d["cid"]]).get(d["cid"])
        d["structural"] = srec or {"status": "NOT_RECORDED"}
        d["semantic"] = _semantic_recorded(st, d["cid"]) or {"status": "NOT_RECORDED"}
        rows.append(d)

    def key(d):
        v1 = d["arms"].get("V1_matched", {})
        a0 = d["arms"].get("A0_cluster", {})
        return (0 if v1.get("in_topB") or a0.get("in_topB") else 1, v1.get("topB_rank") or a0.get("topB_rank") or 10**9,
                v1.get("pool_rank") or a0.get("pool_rank") or 10**9)

    rows.sort(key=key)
    summary = {}
    for a in arms:
        top = [d for d in rows if d["arms"].get(a, {}).get("in_topB")]
        pool = [d for d in rows if d["arms"].get(a, {}).get("pool_rank")]
        summary[a] = {"topB_in_scope": len(top), "pool_in_scope": len(pool)}
    a0_top = {(d["head"], d["relation"], d["tail"]) for d in rows if d["arms"].get("A0_cluster", {}).get("in_topB")}
    v1_top = {(d["head"], d["relation"], d["tail"]) for d in rows if d["arms"].get("V1_matched", {}).get("in_topB")}
    return {
        "mode": "PREPARED_REPLAY",
        "dataset_version": st.version,
        "scope": {"entities": sorted(scope), "policy": body.policy, "relations": body.relations or []},
        "total": len(rows),
        "offset": body.offset,
        "limit": body.limit,
        "rows": rows[body.offset : body.offset + body.limit],
        "summary": summary,
        "compare_topB": {"omnia_only": len(a0_top - v1_top), "omnia_plus_only": len(v1_top - a0_top), "both": len(a0_top & v1_top)},
        "source": "archived campaign artifacts (candidates.csv / scoring_pool.csv per arm, seed 42, B=200, P=10000)",
        "note": "Archived rows are global top-B / pool rows whose endpoints fall in the scope; ranks are global ranks.",
    }


# ============================================================================ candidates: live scoped run
@router.post("/datasets/{ds}/candidates/live")
def live(ds: str, body: ScopeBody) -> Dict[str, Any]:
    st = _store(ds)
    if body.policy not in generation.POLICIES:
        raise HTTPException(422, f"policy must be one of {generation.POLICIES}")
    scope = [e for e in body.entities if e in st.e2i][: config.MAX_SCOPE_ENTITIES]
    if not scope:
        raise HTTPException(422, "scope has no entity of the training graph")
    params = {"dataset": ds, "dataset_version": st.version, "entities": sorted(scope), "policy": body.policy,
              "relations": sorted(body.relations or [])}

    def run(job):
        res = generation.live_generate(st, scope, relations=body.relations, policy=body.policy,
                                       progress=job.progress, cancel=job.cancelled)
        job.progress("annotate", {"status": "running"})
        arch = st.candidate_rows_for_entities(set(scope))
        by = _archived_by_triple(st, arch) if len(arch) else {}
        for row in res["rows"]:
            k = (row["head"], row["relation"], row["tail"])
            c = cid_of(st, *k)
            row["cid"] = c
            a = by.get(k)
            row["archived"] = a["arms"] if a else {}
            row["labels"] = _labels(st, *k)
            srec = structural.recorded_scores(st, [c]).get(c)
            row["structural"] = srec or {"status": "NOT_RECORDED"}
            sem = _semantic_recorded(st, c)
            row["semantic"] = sem or {"status": "NOT_RECORDED"}
        res["rows"].sort(key=lambda x: (-(x.get("v1_rank_score") or 0.0), x["head"], x["relation"], x["tail"]))
        # local (in-scope) ranks for each method
        for i, x in enumerate(res["rows"]):
            x["v1_scope_rank"] = i + 1
        a0 = sorted([x for x in res["rows"] if x["has_l0"]], key=lambda x: (-(x.get("a0_rank_score") or 0.0), x["head"], x["relation"], x["tail"]))
        for i, x in enumerate(a0):
            x["a0_scope_rank"] = i + 1
        job.progress("annotate", {"status": "succeeded"})
        res["mode"] = "LIVE_LOCAL_RUN"
        res["dataset_version"] = st.version
        res["equivalence_evidence"] = "icde_evidence/live_generation_equivalence.json (60/60 scope x policy cases on 5 datasets)"
        return res

    job = manager().submit("live_generation", params, run)
    return job.summary(with_result=False)


@router.get("/jobs")
def jobs() -> Dict[str, Any]:
    return {"jobs": manager().list()}


@router.get("/jobs/{jid}")
def job(jid: str) -> Dict[str, Any]:
    j = manager().get(jid)
    if j is None:
        raise HTTPException(404, "job not found")
    d = j.summary(with_result=False)
    if j.result is not None:
        r = dict(j.result)
        if "rows" in r:
            d["n_rows"] = len(r["rows"])
            r.pop("rows")
        if "probes" in r and isinstance(r["probes"], dict):
            r["probes"] = {k: v for k, v in r["probes"].items() if k != "rows"} | {"rows": r["probes"].get("rows", [])[:300]}
        d["result"] = r
    return d


@router.get("/jobs/{jid}/rows")
def job_rows(jid: str, offset: int = 0, limit: int = Query(200, le=2000), method: str = "V1",
             only_new: bool = False, relation: Optional[str] = None, source: Optional[str] = None) -> Dict[str, Any]:
    j = manager().get(jid)
    if j is None or not j.result or "rows" not in j.result:
        raise HTTPException(404, "job has no rows")
    rows = j.result["rows"]
    if method == "A0":
        rows = sorted([x for x in rows if x["has_l0"]], key=lambda x: x.get("a0_scope_rank") or 10**9)
    elif method == "RULE":
        rows = sorted([x for x in rows if x["has_l1"]], key=lambda x: (-(x.get("rule_confidence") or 0.0), x["head"], x["relation"], x["tail"]))
    elif method == "DIFF":
        rows = [x for x in rows if x["has_l1"] and not x["has_l0"]]
    if relation:
        rows = [x for x in rows if x["relation"] == relation]
    if source == "multi":
        rows = [x for x in rows if x["has_l0"] and x["has_l1"]]
    if only_new:
        rows = [x for x in rows if not x["archived"]]
    return {"total": len(rows), "offset": offset, "limit": limit, "rows": rows[offset : offset + limit]}


@router.post("/jobs/{jid}/cancel")
def cancel(jid: str) -> Dict[str, Any]:
    j = manager().cancel(jid)
    if j is None:
        raise HTTPException(404, "job not found")
    return j.summary(with_result=False)


# ============================================================================ candidate provenance
@router.get("/datasets/{ds}/candidate")
def candidate(ds: str, h: str, r: str, t: str, rule_id: Optional[str] = None) -> Dict[str, Any]:
    st = _store(ds)
    if h not in st.e2i or t not in st.e2i or r not in st.r2i:
        raise HTTPException(404, "triple uses ids outside the training vocabulary")
    c = cid_of(st, h, r, t)
    arch_df = st.candidates[(st.candidates["head"] == h) & (st.candidates["relation"] == r) & (st.candidates["tail"] == t)]
    arch = _archived_by_triple(st, arch_df).get((h, r, t))
    if rule_id is None and arch and arch.get("rule_id"):
        rule_id = str(arch["rule_id"])
    if rule_id is None:
        l1 = generation.global_l1(st)["by_key"].get((st.e2i[h], st.r2i[r], st.e2i[t]))
        if l1:
            rule_id = l1[0]
    ev = generation.candidate_evidence(st, h, r, t, rule_id=rule_id)
    for w in ev["cluster"].get("witnesses", []):
        w["edge_labels"] = [[st.entity_label(a), st.relation_label(b), st.entity_label(cc)] for a, b, cc in w["edges"]]
    if "rule" in ev:
        for p in ev["rule"].get("paths", []):
            p["edge_labels"] = [[st.entity_label(a), st.relation_label(b), st.entity_label(cc)] for a, b, cc in p["edges"]]
    srec = structural.recorded_scores(st, [c]).get(c)
    return {
        "cid": c,
        "triple": [h, r, t],
        "labels": _labels(st, h, r, t),
        "dataset_version": st.version,
        "archived": arch["arms"] if arch else {},
        "archived_fields": {k: v for k, v in (arch or {}).items() if k not in ("arms", "cid")},
        "evidence": ev,
        "structural": {
            "recorded": srec or {"status": "NOT_RECORDED", "reason": "TransE scores were saved for the S7 scoring pool only"},
            "local_reproduction_available": structural.local_checkpoint(ds) is not None,
        },
        "semantic": {"recorded": _semantic_recorded(st, c) or {"status": "NOT_RECORDED"}},
        "llm_prompt_preview": semantic.build_prompt(h, r, t, {
            "sources": (arch or {}).get("sources"), "rule_id": rule_id if (arch or {}).get("rule_id") else None,
            "rule_confidence": (arch or {}).get("rule_confidence"), "rt_freq": (arch or {}).get("rt_freq")}),
    }


# ============================================================================ structural / semantic live
class TriplesBody(BaseModel):
    triples: List[List[str]]
    context: Optional[List[Dict[str, Any]]] = None
    gate: str = "structural_keep"
    budget: int = 10


@router.post("/datasets/{ds}/structural/score")
def structural_score(ds: str, body: TriplesBody) -> Dict[str, Any]:
    st = _store(ds)
    trips = [tuple(x) for x in body.triples[:2000] if len(x) == 3]
    res = structural.local_scores(st, trips)
    rec = structural.recorded_scores(st, [cid_of(st, *x) for x in trips])
    for row in res.get("scores", []):
        row["recorded"] = rec.get(cid_of(st, *row["triple"]))
    if res["status"] == "UNAVAILABLE":
        res["scores"] = [{"triple": list(x), "status": "UNAVAILABLE", "recorded": rec.get(cid_of(st, *x))} for x in trips]
    return res


@router.post("/datasets/{ds}/structural/reproduce")
def structural_reproduce(ds: str) -> Dict[str, Any]:
    _store(ds)
    import subprocess
    import sys
    from pathlib import Path

    script = Path(__file__).resolve().parents[3] / "scripts" / "reproduce_transe_checkpoint.py"

    def run(job):
        job.progress("train", {"status": "running", "note": "research corrected_transe.train_and_score; may take minutes"})
        p = subprocess.run([sys.executable, str(script), "--dataset", ds], capture_output=True, text=True,
                           timeout=config.LIVE_JOB_TIMEOUT_S * 4)
        if p.returncode != 0:
            raise RuntimeError(p.stderr[-2000:] or p.stdout[-2000:])
        structural._ARTS.pop(ds, None)
        job.progress("train", {"status": "succeeded"})
        return {"status": "SUCCEEDED", "report": structural.reproduction_report(ds), "stdout_tail": p.stdout[-1500:]}

    return manager().submit("structural_reproduce", {"dataset": ds}, run).summary(with_result=False)


@router.get("/ollama/status")
def ollama() -> Dict[str, Any]:
    return semantic.ollama_status()


@router.post("/datasets/{ds}/semantic/run")
def semantic_run(ds: str, body: TriplesBody) -> Dict[str, Any]:
    st = _store(ds)
    if body.gate not in ("structural_keep", "none"):
        raise HTTPException(422, "gate must be structural_keep|none")
    trips = [tuple(x) for x in body.triples if len(x) == 3][: config.MAX_LLM_CALLS_PER_JOB]
    ctxs = body.context or [{} for _ in trips]
    params = {"dataset": ds, "triples": [list(x) for x in trips], "gate": body.gate, "budget": body.budget}

    def run(job):
        st_ = semantic.ollama_status()
        if not st_["available"] or not st_["model_present"]:
            return {"status": "UNAVAILABLE", "ollama": st_, "results": []}
        items = []
        skipped = []
        gate_info: Dict[str, Any] = {"mode": body.gate}
        if body.gate == "structural_keep":
            job.progress("structural_gate", {"status": "running"})
            sres = structural.local_scores(st, trips)
            if sres["status"] != "LOCAL_REPRODUCTION":
                return {"status": "UNAVAILABLE", "reason": "structural gate requested but no structural scorer is available for this dataset; choose gate='none' explicitly", "results": []}
            gate_info["threshold_local"] = sres.get("threshold_local")
            gate_info["scorer"] = "LOCAL_REPRODUCTION"
            for (tr, cx, sc) in zip(trips, ctxs, sres["scores"]):
                if sc.get("keep"):
                    items.append({"head": tr[0], "relation": tr[1], "tail": tr[2], "context": cx, "structural_gate": sc})
                else:
                    skipped.append({"triple": list(tr), "structural": sc})
            job.progress("structural_gate", {"status": "succeeded", "kept": len(items), "filtered": len(skipped)})
        else:
            items = [{"head": tr[0], "relation": tr[1], "tail": tr[2], "context": cx, "structural_gate": None} for tr, cx in zip(trips, ctxs)]
        res = semantic.run_live(items, body.budget, progress=job.progress, cancel=job.cancelled)
        res["gate"] = gate_info
        res["filtered_by_gate"] = skipped
        return res

    return manager().submit("semantic_live", params, run).summary(with_result=False)


# ============================================================================ sessions
class SessionBody(BaseModel):
    dataset: str
    resume: Optional[str] = None  # session id kept by the browser, to reattach after a reload


class DecisionBody(BaseModel):
    triple: List[str]
    decision: str
    corrected: Optional[List[str]] = None
    note: str = ""
    context: Optional[Dict[str, Any]] = None


@router.post("/sessions")
def session_create(body: SessionBody) -> Dict[str, Any]:
    _store(body.dataset)  # integrity check first: a failing import is refused even for a stored session
    return sessions.public(sessions.resume_or_create(body.dataset, body.resume))


@router.get("/sessions/{sid}")
def session_get(sid: str) -> Dict[str, Any]:
    s = sessions.get(sid)
    if s is None:
        raise HTTPException(404, "session not found")
    return sessions.public(s)


@router.post("/sessions/{sid}/decisions")
def session_decide(sid: str, body: DecisionBody) -> Dict[str, Any]:
    s, errors, warnings = sessions.decide(sid, body.triple, body.decision, body.corrected, body.note, body.context)
    if s is None:
        raise HTTPException(404, "session not found")
    if errors:
        raise HTTPException(422, {"errors": errors, "warnings": warnings})
    out = sessions.public(s)
    out["warnings"] = warnings
    return out


@router.post("/sessions/{sid}/undo")
def session_undo(sid: str) -> Dict[str, Any]:
    s = sessions.undo(sid)
    if s is None:
        raise HTTPException(404, "session not found")
    return sessions.public(s)


@router.post("/sessions/{sid}/reset")
def session_reset(sid: str) -> Dict[str, Any]:
    s = sessions.reset(sid)
    if s is None:
        raise HTTPException(404, "session not found")
    return sessions.public(s)


@router.get("/sessions/{sid}/export")
def session_export(sid: str, format: str = "json") -> Response:
    s = sessions.get(sid)
    if s is None:
        raise HTTPException(404, "session not found")
    body, mime = sessions.export(s, "csv" if format == "csv" else "json")
    fn = f"omnia_icde_session_{sid}.{'csv' if format == 'csv' else 'json'}"
    return Response(content=body, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{fn}"'})


# ============================================================================ adaptation (CoDEx-M)
class AdaptBody(BaseModel):
    probes: List[List[str]] = []
    mode: str = "session"  # session | protocol_replay
    budget: int = 100


@router.get("/adaptation/status")
def adaptation_status() -> Dict[str, Any]:
    return adaptation.availability()


@router.post("/sessions/{sid}/adapt")
def session_adapt(sid: str, body: AdaptBody) -> Dict[str, Any]:
    s = sessions.get(sid)
    if s is None:
        raise HTTPException(404, "session not found")
    if s["dataset"] != adaptation.DATASET:
        return {"state": "unavailable", "result": {"status": "UNAVAILABLE",
                "reason": f"live adaptation needs a local kge_torch checkpoint; only {adaptation.DATASET} has one on this machine"}}
    acc, rej = [], []
    for d in s["decisions"]:
        if d["decision"] == "accept":
            acc.append(tuple(d["triple"]))
        elif d["decision"] == "reject":
            rej.append(tuple(d["triple"]))
        elif d["decision"] == "correct" and d["corrected"]:
            acc.append(tuple(d["corrected"]))
            rej.append(tuple(d["triple"]))
    if body.mode != "protocol_replay" and not acc and not rej:
        # blocked before any job is queued: uncertain-only or empty batches carry no training signal
        raise HTTPException(422, "nothing to learn from: the session has no accepted, rejected or corrected decisions (uncertain decisions are not used)")
    probes = [tuple(p) for p in body.probes if len(p) == 3][:2000]
    decision_hash =hashlib.sha256(json.dumps(s["decisions"], sort_keys=True).encode()).hexdigest()[:16]
    params = {"session": sid, "mode": body.mode, "decisions": decision_hash, "probes": len(probes), "budget": body.budget,
              "probe_hash": hashlib.sha256(json.dumps(probes).encode()).hexdigest()[:12]}

    def run(job):
        if body.mode == "protocol_replay":
            a, r_, meta = adaptation.protocol_reviews(budget=body.budget, review_seed=42)
            res = adaptation.learn(a, r_, probes, progress=job.progress, mode="protocol_replay")
            res["protocol"] = meta
            if res.get("status") == "SUCCEEDED":
                outp = config.DATA_ROOT / "adaptation" / "protocol_replay_codex_m.json"
                outp.parent.mkdir(parents=True, exist_ok=True)
                slim = {k: v for k, v in res.items() if k not in ("probes", "reviewed")}
                slim["n_probes"] = res["probes"]["n"]
                outp.write_text(json.dumps(slim, indent=2, default=str), encoding="utf-8")
        else:
            res = adaptation.learn(acc, rej, probes, progress=job.progress, mode="session")
        if res.get("status") == "SUCCEEDED":
            sessions.set_adaptation(sid, {
                "job": job.id, "mode": body.mode, "decisions_hash": decision_hash, "stale": False,
                "dev_evaluation": res["dev_evaluation"], "n_accepted": res["n_accepted"], "n_rejected": res["n_rejected"],
                "created": res["created"],
            })
        return res

    return manager().submit("adaptation", params, run).summary(with_result=False)


@router.post("/sessions/{sid}/adaptation/reset")
def adaptation_reset(sid: str) -> Dict[str, Any]:
    s = sessions.get(sid)
    if s is None:
        raise HTTPException(404, "session not found")
    sessions.set_adaptation(sid, None)
    return sessions.public(sessions.get(sid))


# ============================================================================ evaluation (recorded + recomputed)
def _eval_rows() -> List[Dict[str, Any]]:
    rows = []
    for x in catalog().get("datasets", []):
        ds = x.get("id") or x.get("dataset_version", "").split("@")[0]
        try:
            st = get_store(ds)
            ev = st.evaluation
        except (DatasetCorrupted, DatasetNotImported) as exc:
            # never drop a dataset silently: one explicit row per arm, no numbers
            reason = "INTEGRITY_FAILED" if isinstance(exc, DatasetCorrupted) else "NOT_IMPORTED"
            for arm in ARMS:
                rows.append({"dataset": ds, "dataset_version": x.get("dataset_version"), "regime": x.get("regime"), "arm": arm,
                             "status": reason, "problems": getattr(exc, "problems", None),
                             "hits_at_B_recorded": None, "hits_at_B_recomputed": None, "recall_at_B": None})
            continue
        for arm in ARMS:
            a = (ev.get("arms") or {}).get(arm) or {}
            h = a.get("hits_at_B") or {}
            g = a.get("generation") or {}
            rows.append({
                "dataset": ds,
                "dataset_version": st.version,
                "regime": ev.get("regime"),
                "arm": arm,
                "label": a.get("label"),
                "status": a.get("status", "MISSING"),
                "B": ev.get("budget_B"),
                "eligible_reference_positives": ev.get("eligible_reference_positives"),
                "hits_at_B_recorded": h.get("hits_at_B_count"),
                "hits_at_B_recomputed": a.get("hits_at_B_recomputed"),
                "recall_at_B": h.get("recall_at_B_rate"),
                "pool_reachable_recomputed": a.get("pool_reachable_recomputed"),
                "generated_union": g.get("generated_union"),
                "scoring_pool": g.get("scoring_pool"),
                "l0": g.get("l0"),
                "l1": g.get("l1"),
                "l3": g.get("l3"),
                "marginal_vs_L0": (a.get("marginal_vs_L0_at_B") or {}).get("marginal"),
                "lost_vs_L0": (a.get("marginal_vs_L0_at_B") or {}).get("lost"),
                "run_id": a.get("run_id"),
            })
    return rows


@router.get("/evaluation/summary")
def evaluation_summary() -> Dict[str, Any]:
    rows = _eval_rows()
    fb = []
    for x in catalog().get("datasets", []):
        ds = x.get("id") or x.get("dataset_version", "").split("@")[0]
        try:
            ev = get_store(ds).evaluation
        except Exception:
            continue
        f = ev.get("feedback_track_S7")
        fb.append({
            "dataset": ds,
            "status": "RECORDED" if f else "MISSING",
            "residual_status": (f or {}).get("residual_status"),
            "hits_topB_before": (f or {}).get("test_hits_topB_before"),
            "hits_topB_after": (f or {}).get("test_hits_topB_after"),
            "delta": (f or {}).get("feedback_delta_topB"),
            "n_review": ((f or {}).get("pools") or {}).get("n_review"),
            "n_eval": ((f or {}).get("pools") or {}).get("n_eval"),
            "regeneration": (f or {}).get("regeneration"),
            "structural": ev.get("structural"),
            "semantic": ev.get("semantic"),
        })
    protocol = config.DATA_ROOT / "adaptation" / "protocol_replay_codex_m.json"
    return {
        "rows": rows,
        "feedback_track": fb,
        "adaptation_protocol_local": json.loads(protocol.read_text(encoding="utf-8")) if protocol.exists() else None,
        "definitions": {
            "hits_at_B": "Reference positives (transductive test minus train) among the B=200 top-ranked candidates. Unlabelled candidates are not negatives; this is not precision.",
            "missing": "MISSING means the artifact does not exist; it is never shown as zero.",
            "recomputed": "Recomputed locally from archived candidates.csv against the canonical reference split.",
        },
    }


@router.get("/evaluation/summary.csv")
def evaluation_csv() -> PlainTextResponse:
    rows = _eval_rows()
    buf = io.StringIO()
    if rows:
        w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
        w.writeheader()
        for r in rows:
            w.writerow({k: ("MISSING" if v is None else v) for k, v in r.items()})
    return PlainTextResponse(buf.getvalue(), media_type="text/csv")


@router.get("/evaluation/{ds}")
def evaluation(ds: str) -> Dict[str, Any]:
    return _store(ds).evaluation
