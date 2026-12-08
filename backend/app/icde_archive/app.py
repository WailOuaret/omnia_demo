"""FastAPI application for the archive-only ICDE presentation (mode=archive).

Mounted routes: /api/icde/archive/v1/* (indexed reads of recorded results + session-local review).
Every other /api path, and every compute route of the V2 layer, is refused with 410 by a middleware
that runs before routing, so a manually typed URL cannot start OMNIA, TransE, an LLM or training.
Optionally serves the built frontend (frontend/dist) so the demo runs from one local process.
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import sys
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from . import graph, limits, paths, sessions
from .store import Archive, ArchiveUnavailable, triple_key
from backend.app.icde.dataset_store import DatasetCorrupted

PREFIX = "/api/icde/archive/v1"
FORBIDDEN = re.compile(r"(/candidates/live|/structural/(score|reproduce)|/semantic/run|/ollama|/adapt(ation/reset)?\b|/jobs\b|/pipeline|/run\b|/train|/infer)")
RESEARCH_MODULES = ("torch", "pykeen", "rule_generator", "fast_l0", "llm_validation", "kge_torch", "corrected_transe", "feedback_update_v4",
                    "backend.app.icde.router", "backend.app.icde.generation", "backend.app.icde.semantic", "backend.app.icde.adaptation",
                    "backend.app.icde.structural", "backend.app.main")

app = FastAPI(title="OMNIA+ICDE archive (recorded HPC results only)", docs_url=None, redoc_url=None, openapi_url=None)
router = APIRouter(prefix=PREFIX)
_ARCHIVE: Optional[Archive] = None
_ARCHIVE_ERROR: Optional[str] = None
_STARTED = time.time()


def archive() -> Archive:
    global _ARCHIVE, _ARCHIVE_ERROR
    if _ARCHIVE is None and _ARCHIVE_ERROR is None:
        try:
            _ARCHIVE = Archive(paths.ARCHIVE_DIR, paths.IMPORT_DIR)
        except ArchiveUnavailable as exc:
            _ARCHIVE_ERROR = str(exc)
    if _ARCHIVE is None:
        raise HTTPException(503, {"error": "ARCHIVE_UNAVAILABLE", "detail": _ARCHIVE_ERROR})
    return _ARCHIVE


def reset_archive_for_tests() -> None:
    global _ARCHIVE, _ARCHIVE_ERROR
    _ARCHIVE, _ARCHIVE_ERROR = None, None


# ---------------------------------------------------------------------------------------------- request gate
_ORIGINS = {o.strip() for o in os.environ.get("OMNIA_ICDE_ALLOWED_ORIGINS", "").split(",") if o.strip()}
_ORIGIN_RE = re.compile(os.environ["OMNIA_ICDE_ALLOWED_ORIGIN_REGEX"]) if os.environ.get("OMNIA_ICDE_ALLOWED_ORIGIN_REGEX") else None
RATE_PER_MIN = int(os.environ.get("OMNIA_ICDE_RATE_PER_MIN", "600"))
_HITS: Dict[str, deque] = {}
_HITS_LOCK = threading.Lock()


def _client(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else "") or (request.client.host if request.client else "?")


def _rate_ok(key: str) -> bool:
    now = time.time()
    with _HITS_LOCK:
        q = _HITS.get(key)
        if q is None:
            if len(_HITS) > 10_000:  # bound memory: drop idle clients
                for k in [k for k, v in _HITS.items() if not v or now - v[-1] > 60]:
                    _HITS.pop(k, None)
            q = _HITS[key] = deque()
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= RATE_PER_MIN:
            return False
        q.append(now)
        return True


def _refuse(status: int, error: str, detail: str) -> JSONResponse:
    return JSONResponse({"error": error, "detail": detail}, status_code=status, headers={"Cache-Control": "no-store"})


@app.middleware("http")
async def deny_compute(request: Request, call_next):
    p = request.url.path
    if p.startswith("/api/"):
        if not p.startswith(PREFIX + "/") or FORBIDDEN.search(p[len(PREFIX):]):
            return JSONResponse({"error": "NOT_AVAILABLE_IN_ARCHIVE_MODE",
                                 "detail": "this presentation service serves recorded HPC results only; model execution, training and live jobs are disabled"},
                                status_code=410)
        if request.method not in ("GET", "POST", "HEAD"):
            return JSONResponse({"error": "METHOD_NOT_ALLOWED"}, status_code=405)
        if request.method == "POST":
            cl = request.headers.get("content-length")
            if cl is None:
                return _refuse(411, "LENGTH_REQUIRED", "send a JSON body with Content-Length")
            if not cl.isdigit() or int(cl) > limits.MAX_BODY_BYTES:
                return _refuse(413, "BODY_TOO_LARGE", f"at most {limits.MAX_BODY_BYTES} bytes")
            if "application/json" not in request.headers.get("content-type", ""):
                return _refuse(415, "JSON_REQUIRED", "archive POST requests carry application/json")
            origin = request.headers.get("origin")
            if origin and (_ORIGINS or _ORIGIN_RE) and origin not in _ORIGINS and not (_ORIGIN_RE and _ORIGIN_RE.fullmatch(origin)):
                return _refuse(403, "ORIGIN_NOT_ALLOWED", "cross-origin writes are refused")
        if not p.endswith("/health") and not _rate_ok(_client(request)):
            return _refuse(429, "RATE_LIMITED", "too many archive requests; slow down")
    t0 = time.perf_counter()
    resp = await call_next(request)
    if p.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - t0) * 1000:.1f}"
    return resp


def _graph(fn):
    try:
        return fn()
    except graph.GraphRequestError as exc:
        raise HTTPException(exc.status, exc.detail)


def _check_identity(ds: str, st, dataset_version: Optional[str], archive_id: Optional[str]) -> None:
    if dataset_version is not None and dataset_version != st.version:
        raise HTTPException(409, {"error": "DATASET_VERSION_MISMATCH", "detail": "the view was built for another dataset version; reload", "current": st.version})
    if archive_id is not None and archive_id != archive().archive_id:
        raise HTTPException(409, {"error": "ARCHIVE_MISMATCH", "detail": "the view was built for another archive; reload", "current": archive().archive_id})


def _store_or_error(ds: str):
    a = archive()
    try:
        return a.store(ds)
    except KeyError:
        raise HTTPException(404, {"error": "DATASET_NOT_IN_ARCHIVE", "dataset": ds})
    except DatasetCorrupted as exc:
        raise HTTPException(409, {"error": "DATASET_INTEGRITY_FAILED", "dataset": ds, "problems": exc.problems,
                                  "fix": "rebuild the import and archive (scripts/import_icde_artifacts.py, scripts/build_icde_archive.py)"})


# ---------------------------------------------------------------------------------------------- health / catalog
@router.get("/health")
def health() -> Dict[str, Any]:
    out: Dict[str, Any] = {"mode": "archive", "service": "omnia-icde-archive", "uptime_s": round(time.time() - _STARTED, 1),
                           "compute": "disabled", "loaded_research_or_model_modules": sorted(m for m in RESEARCH_MODULES if m in sys.modules)}
    try:
        a = archive()
    except HTTPException as exc:
        return {**out, "status": "ARCHIVE_UNAVAILABLE", "detail": exc.detail}
    m = a.manifest
    supp = m.get("supplementary") or {}
    return {**out, "status": "OK" if not a.problems else "INTEGRITY_FAILED", "archive_id": a.archive_id, "archive_version": m.get("archive_version"),
            "built_at": m.get("built_at"), "source_kind": m.get("source_kind"), "campaign": m.get("campaign"), "problems": a.problems,
            "datasets": len(a.sections), "verify_seconds": a.verify_seconds, "audit_summary": m.get("audit_summary"),
            "parent_archive_id": m.get("parent_archive_id"),
            "supplementary_structural": {
                "campaign": supp.get("structural_campaign"),
                "datasets_passed": supp.get("datasets_passed"),
                "totals": supp.get("totals"),
            } if supp else None,
            "sequential_demo": {
                "campaign": (m.get("sequential") or {}).get("campaign"),
                "default_tier": (m.get("sequential") or {}).get("default_tier"),
                "datasets": (m.get("sequential") or {}).get("datasets"),
                "totals": (m.get("sequential") or {}).get("totals"),
            } if m.get("sequential") else None,
            "diverse_regions_v1": {
                "campaign": (m.get("diverse_regions") or {}).get("campaign"),
                "population": "diverse_regions_v1",
                "datasets": (m.get("diverse_regions") or {}).get("datasets"),
                "totals": (m.get("diverse_regions") or {}).get("totals"),
            } if m.get("diverse_regions") else None,
            "embedding_rag": {
                "campaign": (m.get("embedding_rag") or {}).get("campaign"),
                "datasets": (m.get("embedding_rag") or {}).get("datasets"),
                "totals": (m.get("embedding_rag") or {}).get("totals"),
                "rag_protocol": "omnia_embedding_similarity_faiss",
            } if m.get("embedding_rag") else None,
            "session_adaptation_available": False,
            "compute_disabled": True}


def _availability(sec: Dict[str, Any], probs: List[str]) -> Dict[str, Any]:
    gen = sec.get("generation") or {}
    return {
        "generation": {"state": "recorded" if all((gen.get(a) or {}).get("status") == "PRESENT" for a in ("A0_cluster", "V1_matched")) else "partial"},
        "structural": {k: v for k, v in (sec.get("structural") or {}).items() if k in ("state", "n_scored", "threshold", "reason", "keep_decision_recorded")},
        "semantic": {k: v for k, v in (sec.get("semantic") or {}).items() if k in ("state", "n", "model", "verdicts", "reason", "prompt_identifier_mismatch")},
        "s7_track": {"state": (sec.get("s7_track") or {}).get("state")},
        "integrity": {"status": "FAILED" if probs else "VERIFIED", "problems": probs},
    }


@router.get("/datasets")
def datasets() -> Dict[str, Any]:
    a = archive()
    items = []
    for ds, sec in a.sections.items():
        probs = a.import_problems(ds) if "integrity" not in sec else [sec.get("error", "integrity failed at build")]
        items.append({"id": ds, "dataset_version": sec.get("dataset_version"), "regime": sec.get("regime"), "family": sec.get("family"),
                      "n_entities": sec.get("n_entities"), "n_relations": sec.get("n_relations"), "split_counts": sec.get("split_counts_dedup"),
                      "run": sec.get("run"), "missing_artifacts": sec.get("missing_artifacts", []), "label_coverage": sec.get("label_coverage"),
                      "availability": _availability(sec, probs),
                      "adaptation_records": sum(1 for r in a.records if r.get("dataset") == ds)})
    return {"archive_id": a.archive_id, "datasets": items}


@router.get("/datasets/{ds}")
def dataset(ds: str) -> Dict[str, Any]:
    st = _store_or_error(ds)
    a = archive()
    sec = a.sections[ds]
    return {"id": ds, "dataset_version": st.version, "archive_id": a.archive_id, "section": sec, "coverage": a.coverage.get(ds),
            "guided_cases": (a.cases.get("cases") or {}).get(ds, []), "label_source": st.label_source}


@router.get("/datasets/{ds}/coverage")
def coverage(ds: str) -> Dict[str, Any]:
    a = archive()
    if ds not in a.coverage:
        raise HTTPException(404, "no coverage for this dataset")
    return a.coverage[ds]


@router.get("/datasets/{ds}/entities")
def entities(ds: str, q: str = "", offset: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=50)) -> Dict[str, Any]:
    st = _store_or_error(ds)
    r = st.search_entities(q, offset=offset, limit=limit)
    return {**r, "query": q, "offset": offset, "limit": limit, "dataset_version": st.version}


_WIKIMEDIA_ITEM = re.compile(r"^(WikiProject|Wikipedia|Wikimedia)\b|\bWikipedia\b")


@router.get("/datasets/{ds}/suggestions")
def suggestions(ds: str, limit: int = Query(8, ge=1, le=30)) -> Dict[str, Any]:
    """Starting points from archived evidence only.

    For diverse_regions_v1: prioritize prepared region seeds with mixed provenance (Both + Rules-only),
    without assessment-availability badges. For legacy populations: guided cases then top-B heads.
    """
    st = _store_or_error(ds)
    a = archive()
    out, seen = [], set()
    lab = lambda h: (st.entity_label(h) or "").strip() or None  # noqa: E731

    # Diverse-regions demo: prepared region seeds, described by the exact scope a click opens
    # (the seed entity as head OR tail within the diverse population), offered only when that scope has a
    # complete workflow: retained candidates exist and every retained candidate has a valid semantic verdict.
    regions = getattr(a, "_diverse_regions", {}).get(ds) or []
    cohort = getattr(a, "_diverse_cohort", {}).get(ds) or []
    if regions and cohort:
        incident: Dict[str, List[Dict[str, Any]]] = {}
        for row in cohort:
            for e in {row["head"], row["tail"]}:
                incident.setdefault(e, []).append(row)
        valid = ("plausible", "implausible", "uncertain", "insufficient")
        scored = []
        for reg in regions:
            seed = str(reg.get("seed_entity") or "")
            if not seed or seed not in st.e2i or seed in seen:
                continue
            seen.add(seed)
            # Wikimedia project-maintenance items (e.g. "WikiProject …", "… on Dutch Wikipedia") stay searchable
            # but are not offered as starting points: they are not facts about the domain.
            if _WIKIMEDIA_ITEM.search(lab(seed) or ""):
                continue
            rows = incident.get(seed) or []
            prov = {"cluster_only": 0, "rule_only": 0, "both": 0}
            for r_ in rows:
                pc = r_.get("provenance_class")
                if pc in prov:
                    prov[pc] += 1
            retained = [r_ for r_ in rows if r_.get("decision") == "retained"]
            removed = sum(1 for r_ in rows if r_.get("decision") == "filtered_out")
            verdicts = [r_.get("verdict") for r_ in retained]
            complete = bool(retained) and all(v in valid for v in verdicts)
            if not complete:
                continue
            mixed = len({v for v in verdicts if v in ("plausible", "implausible")}) == 2
            if prov["cluster_only"] and prov["rule_only"]:
                purpose = "Compare clustering and two-hop rules"
            elif prov["rule_only"] >= max(prov["cluster_only"], 1) and prov["rule_only"] >= prov["both"]:
                purpose = "Candidates proposed by two-hop rules"
            elif prov["both"] >= prov["cluster_only"] + prov["rule_only"]:
                purpose = "Candidates supported by both methods"
            else:
                purpose = "Candidates proposed by clustering"
            kinds = sum(1 for v in prov.values() if v)
            scored.append((kinds, int(mixed), int(removed > 0), min(len(rows), 120), seed, {
                "id": seed, "label": lab(seed), "degree": int(st.degree[st.e2i[seed]]),
                "reason": f"{purpose} · {len(rows)} candidate triples",
                "purpose": purpose, "candidates": len(rows), "provenance": prov,
                "retained": len(retained), "filtered_out": removed, "region_id": reg.get("region_id"),
            }))
        scored.sort(key=lambda x: (-x[0], -x[1], -x[2], -x[3], x[4]))
        out = [x[5] for x in scored[:limit]]
        return {
            "dataset_version": st.version,
            "items": out,
            "source": "diverse_regions_v1 prepared region seeds; counts are the seed's head-or-tail scope; complete workflow required",
        }

    cases = (a.cases.get("cases") or {}).get(ds, [])

    def _tier_for_key(key: str) -> int:
        st_rec = a.structural_for(ds, key).get("state") == "recorded"
        se = a.semantic_for(ds, key)
        se_ok = se.get("state") == "recorded" and se.get("verdict") in ("plausible", "implausible", "insufficient")
        if st_rec and se_ok:
            return 0
        if st_rec:
            return 1
        if se_ok:
            return 2
        return 3

    for c in [x for x in cases if x["kind"] in ("generation+rule+llm", "complete-chain")]:
        h = c["triple"][0]
        if h in st.e2i and h not in seen:
            seen.add(h)
            out.append({"id": h, "label": lab(h), "degree": int(st.degree[st.e2i[h]]), "reason": f"guided case ({c['kind']})"})

    cmp = a.frames(ds)["cmp"]
    top = cmp[(cmp["arm"] == "V1_matched") & cmp["in_topB"]].copy()
    if len(top):
        from backend.app.icde_archive.store import triple_key as _tk

        keys = [_tk(h, r, t) for h, r, t in zip(top["head"], top["relation"], top["tail"])]
        top = top.assign(_key=keys, _tier=[_tier_for_key(k) for k in keys])
        top = top.sort_values(["_tier", "topB_rank"], kind="mergesort")
        for h, rank, tier in zip(top["head"], top["topB_rank"], top["_tier"]):
            if len(out) >= limit:
                break
            if h in seen or h not in st.e2i:
                continue
            seen.add(h)
            out.append({"id": h, "label": lab(h), "degree": int(st.degree[st.e2i[h]]), "reason": f"head of archived OMNIA+ top-B #{int(rank)}"})

    for c in [x for x in cases if x["kind"] not in ("generation+rule+llm", "complete-chain")]:
        h = c["triple"][0]
        if h in st.e2i and h not in seen and len(out) < limit:
            seen.add(h)
            out.append({"id": h, "label": lab(h), "degree": int(st.degree[st.e2i[h]]), "reason": f"guided case ({c['kind']}; may have no top-B candidate)"})
    return {"dataset_version": st.version, "items": out[:limit], "source": "archived rankings and guided cases (evidence-first presentation; no reference labels)"}


@router.get("/datasets/{ds}/relations")
def relations(ds: str, q: str = "", offset: int = Query(0, ge=0), limit: int = Query(30, ge=1, le=200)) -> Dict[str, Any]:
    st = _store_or_error(ds)
    r = st.search_relations(q)
    items = r.get("items", [])
    return {"query": q, "total": len(items), "offset": offset, "items": items[offset: offset + limit], "dataset_version": st.version}


class NeighborhoodBody(BaseModel):
    seeds: List[str] = Field(..., max_length=limits.MAX_SEEDS)
    hops: int = Field(1, ge=1, le=limits.MAX_HOPS)
    direction: str = "both"
    relations: Optional[List[str]] = Field(None, max_length=limits.MAX_GROUPS)
    node_cap: int = Field(limits.DEFAULT_NODE_CAP, ge=1, le=limits.HARD_NODE_CAP)
    edge_cap: int = Field(limits.DEFAULT_EDGE_CAP, ge=1, le=limits.HARD_EDGE_CAP)
    dataset_version: Optional[str] = None


@router.post("/datasets/{ds}/neighborhood")
def neighborhood(ds: str, body: NeighborhoodBody) -> Dict[str, Any]:
    st = _store_or_error(ds)
    _check_identity(ds, st, body.dataset_version, None)
    r = _graph(lambda: archive().neighborhood(ds, seeds=body.seeds, hops=body.hops, direction=body.direction, relations=body.relations,
                                             node_cap=body.node_cap, edge_cap=body.edge_cap))
    return {**r, "dataset": ds, "archive_id": archive().archive_id, "request": body.model_dump()}


class PreviewBody(BaseModel):
    node: str
    direction: str = "both"
    relations: Optional[List[str]] = Field(None, max_length=limits.MAX_GROUPS)
    visible_nodes: Optional[List[str]] = Field(None, max_length=limits.MAX_VISIBLE_NODES)
    visible_edges: Optional[List[List[str]]] = Field(None, max_length=limits.MAX_VISIBLE_EDGES)
    dataset_version: Optional[str] = None
    archive_id: Optional[str] = None


@router.post("/datasets/{ds}/expansion-preview")
def expansion_preview(ds: str, body: PreviewBody) -> Dict[str, Any]:
    st = _store_or_error(ds)
    _check_identity(ds, st, body.dataset_version, body.archive_id)
    return _graph(lambda: archive().expansion_preview(ds, body.node, direction=body.direction, relations=body.relations,
                                                      visible_nodes=body.visible_nodes, visible_edges=body.visible_edges))


class GroupPair(BaseModel):
    relation: str = Field(..., min_length=1, max_length=limits.MAX_ID_LEN)
    direction: str


class ExpansionBody(BaseModel):
    node: str
    # pair-safe contract (current clients)
    groups: Optional[List[GroupPair]] = Field(None, max_length=limits.MAX_GROUPS)
    all_groups: bool = False
    cursor: Optional[str] = Field(None, max_length=limits.MAX_CURSOR_LEN)
    visible_nodes: Optional[List[str]] = Field(None, max_length=limits.MAX_VISIBLE_NODES)
    visible_edges: Optional[List[List[str]]] = Field(None, max_length=limits.MAX_VISIBLE_EDGES)
    dataset_version: Optional[str] = None
    archive_id: Optional[str] = None
    # with all_groups: an explicit observed filter. Legacy V3 shape: relations x direction (+ exclude).
    relations: Optional[List[str]] = Field(None, max_length=limits.MAX_GROUPS)
    direction: str = "both"
    limit: int = Field(limits.DEFAULT_PAGE, ge=1, le=limits.MAX_PAGE)
    exclude: Optional[List[str]] = Field(None, max_length=limits.HARD_NODE_CAP)


@router.post("/datasets/{ds}/expansion")
def expansion(ds: str, body: ExpansionBody) -> Dict[str, Any]:
    st = _store_or_error(ds)
    _check_identity(ds, st, body.dataset_version, body.archive_id)
    a = archive()
    if body.groups is not None or body.all_groups:
        if body.groups is not None and body.relations is not None:
            raise HTTPException(422, {"error": "AMBIGUOUS_SELECTION", "detail": "use exact groups or the legacy relations list, not both"})
        if body.exclude is not None:
            raise HTTPException(422, {"error": "AMBIGUOUS_SELECTION", "detail": "exclude belongs to the legacy contract; send visible_nodes instead"})
        return _graph(lambda: a.expansion_page(ds, body.node, groups=[g.model_dump() for g in body.groups] if body.groups is not None else None,
                                               all_groups=body.all_groups, direction=body.direction, relations=body.relations, limit=body.limit,
                                               cursor=body.cursor, visible_nodes=body.visible_nodes, visible_edges=body.visible_edges))
    if body.cursor is not None:
        raise HTTPException(422, {"error": "AMBIGUOUS_SELECTION", "detail": "cursors belong to the pair-safe contract (groups / all_groups)"})
    return _graph(lambda: a.expansion(ds, body.node, body.relations or [], body.direction, body.limit, body.exclude or []))


class IncidenceBody(BaseModel):
    nodes: List[str] = Field(..., max_length=limits.MAX_COUNT_NODES)
    visible_edges: List[List[str]] = Field(default_factory=list, max_length=limits.MAX_VISIBLE_EDGES)
    direction: str = "both"
    relations: Optional[List[str]] = Field(None, max_length=limits.MAX_GROUPS)
    dataset_version: Optional[str] = None


@router.post("/datasets/{ds}/incidence-counts")
def incidence_counts(ds: str, body: IncidenceBody) -> Dict[str, Any]:
    st = _store_or_error(ds)
    _check_identity(ds, st, body.dataset_version, None)
    return _graph(lambda: archive().incidence_counts(ds, nodes=body.nodes, visible_edges=body.visible_edges, direction=body.direction, relations=body.relations))


class CandidatesBody(BaseModel):
    entities: List[str] = Field(..., max_length=limits.MAX_SCOPE_ENTITIES)
    policy: str = "head"
    relations: Optional[List[str]] = None
    population: str = "global_topB"
    order: str = "compare"
    offset: int = Field(0, ge=0)
    limit: int = Field(50, ge=1, le=200)
    membership: Optional[str] = None
    arm: Optional[str] = None
    has_transe: Optional[bool] = None
    has_llm: Optional[bool] = None
    q: Optional[str] = None
    list_partition: Optional[str] = None
    mix: Optional[str] = None


_LIST_PARTITIONS = {
    "all",
    "clustering",
    "rules",
    "both",
    "retained",
    "filtered_out",
    "plausible",
    "implausible",
    "insufficient",
    "pending",
    "decided",
}


@router.post("/datasets/{ds}/candidates")
def archived_candidates(ds: str, body: CandidatesBody) -> Dict[str, Any]:
    _store_or_error(ds)
    if body.policy not in ("head", "either", "both") or body.population not in ("global_topB", "stored_pool", "sequential_T4", "diverse_regions_v1") or body.order not in ("compare", "A0", "V1"):
        raise HTTPException(422, "policy head|either|both, population global_topB|stored_pool|sequential_T4|diverse_regions_v1, order compare|A0|V1")
    if body.membership is not None and body.membership not in ("both", "omnia", "omniaPlus", "outside_topB"):
        raise HTTPException(422, "membership must be both|omnia|omniaPlus|outside_topB")
    if body.arm is not None and body.arm not in ("A0", "V1", "RULE", "any"):
        raise HTTPException(422, "arm must be A0|V1|RULE|any")
    if body.list_partition is not None and body.list_partition not in _LIST_PARTITIONS:
        raise HTTPException(422, f"list_partition must be one of {sorted(_LIST_PARTITIONS)}")
    if body.mix is not None and body.mix not in ("provenance", "decision", "verdict"):
        raise HTTPException(422, "mix must be provenance|decision|verdict")
    if not body.entities:
        raise HTTPException(422, "choose at least one entity for the scope")
    return archive().candidates(
        ds,
        body.entities,
        body.policy,
        body.relations,
        body.population,
        body.order,
        body.offset,
        body.limit,
        membership=body.membership,
        arm=body.arm,
        has_transe=body.has_transe,
        has_llm=body.has_llm,
        q=body.q,
        list_partition=body.list_partition,
        mix=body.mix,
    )


class OverlayBody(BaseModel):
    entities: List[str] = Field(..., max_length=limits.MAX_SCOPE_ENTITIES)
    policy: str = "head"
    relations: Optional[List[str]] = None
    population: str = "global_topB"
    method: str = "compare"
    k: int = Field(10, ge=0, le=limits.MAX_OVERLAY_K)
    membership: Optional[str] = None
    arm: Optional[str] = None
    has_transe: Optional[bool] = None
    has_llm: Optional[bool] = None
    q: Optional[str] = None
    list_partition: Optional[str] = None
    mix: Optional[str] = None
    dataset_version: Optional[str] = None


@router.post("/datasets/{ds}/candidate-overlay")
def candidate_overlay(ds: str, body: OverlayBody) -> Dict[str, Any]:
    st = _store_or_error(ds)
    _check_identity(ds, st, body.dataset_version, None)
    if body.policy not in ("head", "either", "both") or body.population not in ("global_topB", "stored_pool", "sequential_T4", "diverse_regions_v1") or body.method not in ("compare", "A0", "V1"):
        raise HTTPException(422, "policy head|either|both, population global_topB|stored_pool|sequential_T4|diverse_regions_v1, method compare|A0|V1")
    if body.k not in limits.OVERLAY_K_OPTIONS:
        raise HTTPException(422, {"error": "INVALID_K", "detail": f"k must be one of {list(limits.OVERLAY_K_OPTIONS)}"})
    if body.list_partition is not None and body.list_partition not in _LIST_PARTITIONS:
        raise HTTPException(422, f"list_partition must be one of {sorted(_LIST_PARTITIONS)}")
    if body.mix is not None and body.mix not in ("provenance", "decision", "verdict"):
        raise HTTPException(422, "mix must be provenance|decision|verdict")
    if not body.entities:
        raise HTTPException(422, "choose at least one entity for the scope")
    return archive().overlay(ds, body.entities, body.policy, body.relations, body.population, body.method, body.k,
                             membership=body.membership, arm=body.arm, has_transe=body.has_transe, has_llm=body.has_llm, q=body.q,
                             list_partition=body.list_partition, mix=body.mix)


class ComparisonBody(BaseModel):
    entities: List[str] = Field(..., max_length=limits.MAX_SCOPE_ENTITIES)
    policy: str = "head"
    relations: Optional[List[str]] = Field(None, max_length=limits.MAX_SCOPE_ENTITIES)
    population: str = "global_topB"
    dataset_version: Optional[str] = None
    archive_id: Optional[str] = None
    session_id: Optional[str] = Field(None, max_length=64)
    tab: str = "added"
    offset: int = Field(0, ge=0, le=100_000)
    limit: int = Field(25, ge=1, le=100)
    q: Optional[str] = Field(None, max_length=200)


def _comparison_inputs(ds: str, body: ComparisonBody, request: Request):
    st = _store_or_error(ds)
    _check_identity(ds, st, body.dataset_version, body.archive_id)
    if body.policy not in ("head", "either", "both") or body.population not in ("global_topB", "stored_pool", "sequential_T4", "diverse_regions_v1"):
        raise HTTPException(422, "policy head|either|both, population global_topB|stored_pool|sequential_T4|diverse_regions_v1")
    if body.tab not in ("added", "both", "omnia_only", "omnia_plus_only", "decisions"):
        raise HTTPException(422, "tab must be added|both|omnia_only|omnia_plus_only|decisions")
    if not body.entities:
        raise HTTPException(422, "choose at least one entity for the region")
    s = ov = None
    if body.session_id:
        s = _session(body.session_id, request)  # owner token required; another attendee's session answers 404
        if s["dataset"] != ds or s["dataset_version"] != st.version or s["archive_id"] != archive().archive_id:
            raise HTTPException(409, {"error": "SESSION_SCOPE_MISMATCH", "detail": "the review session belongs to another dataset, version or archive"})
        _, _, obs = _helpers(ds)
        ov = sessions.overlay(s, obs)
    return s, ov


@router.post("/datasets/{ds}/comparison-summary")
def comparison_summary(ds: str, body: ComparisonBody, request: Request) -> Dict[str, Any]:
    """Read-only exact accounting for the completion summary: OMNIA / OMNIA+ sets in one frozen region and
    population, plus the caller's own final session decisions. No model runs; archive files are not written."""
    s, ov = _comparison_inputs(ds, body, request)
    return archive().comparison(ds, body.entities, body.policy, body.relations, body.population, session=s, session_overlay=ov,
                                tab=body.tab, offset=body.offset, limit=body.limit, q=body.q)


@router.post("/datasets/{ds}/comparison-export")
def comparison_export(ds: str, body: ComparisonBody, request: Request, format: str = "json") -> Response:
    """Regional session diff (owner only): scope fingerprint, archive id, exact counts, new relationships and
    final decisions. Not a completed benchmark graph."""
    s, ov = _comparison_inputs(ds, body, request)
    if s is None:
        raise HTTPException(422, "an owned review session is required for the export")
    a = archive()
    head = a.comparison(ds, body.entities, body.policy, body.relations, body.population, session=s, session_overlay=ov, tab="added", offset=0, limit=10 ** 6)
    decs = a.comparison(ds, body.entities, body.policy, body.relations, body.population, session=s, session_overlay=ov, tab="decisions", offset=0, limit=10 ** 6)
    meta = {k: head[k] for k in ("dataset_version", "archive_id", "fingerprint", "scope", "population_text", "method_pairing", "methods", "sets", "session", "definitions")}
    note = ("Regional session export. The observed graph is unchanged; additions are this attendee's session decisions, not verified facts, "
            "and this is not a completed benchmark graph. Proposals are recorded HPC results; nothing was generated or scored.")
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        # comment lines are written verbatim (no commas, so spreadsheet tools keep them in one cell)
        buf.write("# " + note.replace(",", ";") + "\r\n")
        buf.write(f"# archive_id={head['archive_id']}; dataset={ds}; dataset_version={head['dataset_version']}; scope_fingerprint={head['fingerprint']}; "
                  f"population={body.population}; policy={body.policy}\r\n")
        w.writerow(["kind", "head", "relation", "tail", "head_label", "relation_label", "tail_label", "decision_or_via", "replaces", "in_region", "proposed_by", "omnia_rank", "omnia_plus_rank"])
        cell = sessions._cell  # spreadsheet-safe cells
        for kind, rows in (("new_relationship", head["rows"]["items"]), ("decision", decs["rows"]["items"])):
            for x in rows:
                dec = x.get("via") if kind == "new_relationship" else (x.get("review") or {}).get("decision")
                rep = x.get("replaces") if kind == "new_relationship" else (x.get("review") or {}).get("corrected")
                w.writerow([cell(v) for v in [kind, x["head"], x["relation"], x["tail"], x["labels"]["head"], x["labels"]["relation"], x["labels"]["tail"], dec,
                                              " | ".join(rep) if rep else "", x["in_scope"], x["membership"] or "", x["ranks"]["A0"] or "", x["ranks"]["V1"] or ""]])
        body_txt, mt, ext = buf.getvalue(), "text/csv", "csv"
    else:
        body_txt = json.dumps({"schema": "omnia-icde-regional-diff/v1", "dataset": ds, "note": note, **meta,
                               "new_relationships": head["rows"]["items"], "final_decisions": decs["rows"]["items"]}, indent=1)
        mt, ext = "application/json", "json"
    fn = f"omnia_icde_regional_diff_{ds}_{head['fingerprint'][:8]}.{ext}"
    return Response(body_txt, media_type=mt, headers={"Content-Disposition": f'attachment; filename="{fn}"'})


class OverviewBody(BaseModel):
    hub_count: int = Field(40, ge=1, le=80)
    node_cap: int = Field(60, ge=1, le=200)
    edge_cap: int = Field(120, ge=1, le=400)
    direction: str = "both"


@router.post("/datasets/{ds}/overview")
def dataset_overview(ds: str, body: OverviewBody) -> Dict[str, Any]:
    _store_or_error(ds)
    if body.direction not in ("in", "out", "both"):
        raise HTTPException(422, "direction must be in, out or both")
    return archive().overview(ds, body.hub_count, body.node_cap, body.edge_cap, body.direction)


@router.get("/datasets/{ds}/candidate")
def candidate(ds: str, h: str, r: str, t: str) -> Dict[str, Any]:
    _store_or_error(ds)
    return archive().candidate_detail(ds, h, r, t)


class VerifyBody(BaseModel):
    triples: List[List[str]]


@router.post("/datasets/{ds}/triples/verify")
def verify(ds: str, body: VerifyBody) -> Dict[str, Any]:
    _store_or_error(ds)
    return {"observed": archive().verify_triples(ds, body.triples)}


@router.get("/datasets/{ds}/recorded-validation")
def recorded_validation(ds: str, track: str, filter: str = "all", offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100)) -> Dict[str, Any]:
    _store_or_error(ds)
    if track not in ("structural", "semantic"):
        raise HTTPException(422, "track must be structural or semantic")
    return archive().recorded_validation(ds, track, filter, offset, limit)


# ---------------------------------------------------------------------------------------------- sessions
class SessionBody(BaseModel):
    dataset: str
    resume: Optional[str] = None
    resume_token: Optional[str] = Field(None, max_length=256)


class DecisionBody(BaseModel):
    triple: List[str]
    decision: str
    corrected: Optional[List[str]] = None
    note: str = ""
    expected_revision: Optional[int] = None


class RevisionBody(BaseModel):
    expected_revision: Optional[int] = None


def _helpers(ds: str):
    st = _store_or_error(ds)

    def vocab(t: List[str]) -> List[str]:
        if not isinstance(t, list) or len(t) != 3:
            return ["triple must be [head, relation, tail]"]
        e = []
        if t[0] not in st.e2i:
            e.append(f"unknown head entity {t[0]!r}")
        if t[1] not in st.r2i:
            e.append(f"unknown relation {t[1]!r}")
        if t[2] not in st.e2i:
            e.append(f"unknown tail entity {t[2]!r}")
        return e

    def obs(t: List[str]) -> bool:
        return bool(not vocab(t) and st.has(st.e2i[t[0]], st.r2i[t[1]], st.e2i[t[2]]))

    return st, vocab, obs


def _session(sid: str, request: Request) -> Dict[str, Any]:
    s = sessions.get(sid, request.headers.get("x-session-token"))
    if s is None:
        raise HTTPException(404, "session not found")
    return s


def _run(fn):
    try:
        return fn()
    except sessions.SessionError as exc:
        raise HTTPException(exc.status, exc.detail)


@router.post("/sessions")
def session_create(body: SessionBody) -> Dict[str, Any]:
    st, _, obs = _helpers(body.dataset)
    s, token = _run(lambda: sessions.resume_or_create(body.dataset, st.version, archive().archive_id, body.resume, body.resume_token))
    # the access token is returned once, at creation; a resumed session keeps the client's token
    return {**sessions.public(s, obs), "token": token, "resumed": token is None}


@router.get("/sessions/{sid}")
def session_get(sid: str, request: Request) -> Dict[str, Any]:
    s = _session(sid, request)
    _, _, obs = _helpers(s["dataset"])
    return sessions.public(s, obs)


@router.post("/sessions/{sid}/decisions")
def session_decide(sid: str, body: DecisionBody, request: Request) -> Dict[str, Any]:
    s = _session(sid, request)
    _, vocab, obs = _helpers(s["dataset"])
    s2, warnings = _run(lambda: sessions.decide(s, body.triple, body.decision, body.corrected, body.note, body.expected_revision, vocab, obs))
    return {**sessions.public(s2, obs), "warnings": warnings}


@router.post("/sessions/{sid}/undo")
def session_undo(sid: str, body: RevisionBody, request: Request) -> Dict[str, Any]:
    s = _session(sid, request)
    _, _, obs = _helpers(s["dataset"])
    return sessions.public(_run(lambda: sessions.undo(s, body.expected_revision)), obs)


@router.post("/sessions/{sid}/reset")
def session_reset(sid: str, body: RevisionBody, request: Request) -> Dict[str, Any]:
    s = _session(sid, request)
    _, _, obs = _helpers(s["dataset"])
    return sessions.public(_run(lambda: sessions.reset(s, body.expected_revision)), obs)


@router.get("/sessions/{sid}/export")
def session_export(sid: str, request: Request, format: str = "json") -> Response:
    s = _session(sid, request)
    _, _, obs = _helpers(s["dataset"])
    body, mt = sessions.export(s, "csv" if format == "csv" else "json", obs)
    fn = f"omnia_icde_review_{s['dataset']}_{s['id']}.{'csv' if format == 'csv' else 'json'}"
    return Response(body, media_type=mt, headers={"Content-Disposition": f'attachment; filename="{fn}"'})


# ---------------------------------------------------------------------------------------------- recorded adaptation
@router.get("/adaptation/records")
def adaptation_records(dataset: Optional[str] = None) -> Dict[str, Any]:
    a = archive()
    keep = ("id", "level", "dataset", "family", "protocol", "seed", "budget", "mode_requested", "mode_honest", "update_status",
            "start_checkpoint_sha256", "n_accept", "n_reject", "chosen_method", "method", "candidate_level_available")
    items = []
    for r in a.records:
        if dataset and r.get("dataset") != dataset:
            continue
        items.append({**{k: r.get(k) for k in keep}, "delta_ap_pp": (r.get("eval") or {}).get("delta_ap_pp"), "eval_split": (r.get("eval") or {}).get("split")})
    return {"archive_id": a.archive_id, "records": items, "default": (a.cases or {}).get("scenario2_default_record"),
            "note": "recorded HPC adaptation runs; attendee decisions in a review session never change them"}


def _record(rid: str) -> Dict[str, Any]:
    for r in archive().records:
        if r["id"] == rid:
            return r
    raise HTTPException(404, "adaptation record not found")


def _labels():
    try:
        st = archive().store("CoDEx-M")
        return st.entity_label, st.relation_label
    except Exception:
        return (lambda e: None), (lambda r: None)


@router.get("/adaptation/records/{rid}")
def adaptation_record(rid: str) -> Dict[str, Any]:
    r = _record(rid)
    out = {k: v for k, v in r.items() if k != "files"}
    if r.get("level") == "candidate":
        el, rl = _labels()
        rv = pd.read_parquet(archive().root / r["files"]["review"])
        out["review_batch"] = [{"head": x.head, "relation": x.relation, "tail": x.tail, "label": int(x.label), "decision": x.decision,
                                "labels": {"head": el(x.head), "relation": rl(x.relation), "tail": el(x.tail)}} for x in rv.itertuples(index=False)]
    return out


@router.get("/adaptation/records/{rid}/probes")
def adaptation_probes(rid: str, sort: str = "abs_delta", label: str = "all", offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100)) -> Dict[str, Any]:
    r = _record(rid)
    if r.get("level") != "candidate":
        raise HTTPException(404, {"error": "NO_CANDIDATE_LEVEL_DATA", "detail": r.get("missing_reason")})
    df = pd.read_parquet(archive().root / r["files"]["probes"])
    if label == "pos":
        df = df[df["label"] == 1]
    elif label == "neg":
        df = df[df["label"] == 0]
    if sort == "abs_delta":
        df = df.assign(_a=df["delta"].abs()).sort_values(["_a", "canonical_id"], ascending=[False, True])
    elif sort == "delta_desc":
        df = df.sort_values(["delta", "canonical_id"], ascending=[False, True])
    elif sort == "delta_asc":
        df = df.sort_values(["delta", "canonical_id"], ascending=[True, True])
    else:
        df = df.sort_values(["rank_before", "canonical_id"])
    el, rl = _labels()
    rows = []
    for x in df.iloc[offset: offset + limit].itertuples(index=False):
        rows.append({"head": x.head, "relation": x.relation, "tail": x.tail, "label": int(x.label),
                     "labels": {"head": el(x.head), "relation": rl(x.relation), "tail": el(x.tail)},
                     "score_before": float(x.score_before), "score_after": float(x.score_after), "delta": float(x.delta),
                     "rank_before": int(x.rank_before), "rank_after": int(x.rank_after)})
    return {"record": rid, "total": int(len(df)), "offset": offset, "sort": sort, "label": label, "rows": rows,
            "next_offset": offset + limit if offset + limit < len(df) else None,
            "rank_note": "rank among the run's evaluation triples by recorded score (1 = most plausible)"}


# ---------------------------------------------------------------------------------------------- evaluation
def _pairs() -> List[Dict[str, Any]]:
    p = archive().root / "paper_results_matched.csv"
    rows = list(csv.DictReader(io.StringIO(p.read_text(encoding="utf-8"))))
    num = {"seed", "B", "P", "eligible", "A0_hits", "V1_hits", "A0_hits_recomputed", "V1_hits_recomputed", "delta_hits"}
    flt = {"A0_recall", "V1_recall"}
    out = []
    for r in rows:
        x: Dict[str, Any] = {}
        for k, v in r.items():
            if v in ("", "None", None):
                x[k] = None
            elif k in num:
                x[k] = int(float(v))
            elif k in flt:
                x[k] = float(v)
            else:
                x[k] = v
        out.append(x)
    return out


@router.get("/evaluation/summary")
def evaluation_summary() -> Dict[str, Any]:
    a = archive()
    arms = {}
    for ds, sec in a.sections.items():
        try:
            ev = a.store(ds).evaluation
        except Exception as exc:
            arms[ds] = {"error": str(exc)}
            continue
        arms[ds] = {k: {"status": v.get("status"), "label": v.get("label"), "run_id": v.get("run_id"),
                        "hits_recorded": (v.get("hits_at_B") or {}).get("hits_at_B_count"), "hits_recomputed": v.get("hits_at_B_recomputed"),
                        "B": (v.get("hits_at_B") or {}).get("B"), "eligible": (v.get("hits_at_B") or {}).get("hidden")}
                    for k, v in (ev.get("arms") or {}).items()}
    s7 = {ds: sec.get("s7_track") for ds, sec in a.sections.items()}
    return {"archive_id": a.archive_id, "pairs": _pairs(), "arms": arms, "s7_tracks": s7,
            "definitions": {"hits_at_B": "|unique top-B triples ∩ eligible held-out positives|", "recall_at_B": "Hits@B / eligible positives",
                            "note": "top-B pool recovery for one seed (42); not link-prediction Hits@K/MRR, not precision; unlabelled ≠ negative"}}


@router.get("/evaluation/summary.csv")
def evaluation_csv(regime: Optional[str] = None) -> PlainTextResponse:
    rows = [p for p in _pairs() if not regime or p.get("regime") == regime]
    buf = io.StringIO()
    if rows:
        w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return PlainTextResponse(buf.getvalue(), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="omnia_icde_matched_results{"_" + regime if regime else ""}.csv"'})


@router.get("/missing-artifacts")
def missing_artifacts() -> Dict[str, Any]:
    return {"items": archive().missing}


app.include_router(router)


# ---------------------------------------------------------------------------------------------- static frontend (optional)
_DIST = paths.FRONTEND_DIST


@app.get("/", include_in_schema=False)
def root() -> Response:
    return RedirectResponse("/paper-demo")


def _safe_dist_file(*parts: str) -> Path:
    base = _DIST.resolve()
    p = (base.joinpath(*parts)).resolve()
    if not str(p).startswith(str(base)) or not p.is_file():
        raise HTTPException(404)
    return p


@app.get("/assets/{name:path}", include_in_schema=False)
def assets(name: str) -> Response:
    return FileResponse(_safe_dist_file("assets", name))


@app.get("/omnia-demo-cover.svg", include_in_schema=False)
def cover_svg() -> Response:
    return FileResponse(_safe_dist_file("omnia-demo-cover.svg"), media_type="image/svg+xml")


@app.get("/paper-demo", include_in_schema=False)
@app.get("/icde", include_in_schema=False)
def spa_shell() -> Response:
    idx = _DIST / "index.html"
    if not idx.exists():
        return PlainTextResponse("frontend not built: run `npm run build` in frontend/", status_code=503)
    return FileResponse(idx, media_type="text/html")
