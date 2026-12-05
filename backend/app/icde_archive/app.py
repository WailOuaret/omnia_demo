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
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from . import paths, sessions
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
    resp = await call_next(request)
    if p.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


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
    return {**out, "status": "OK" if not a.problems else "INTEGRITY_FAILED", "archive_id": a.archive_id, "archive_version": m.get("archive_version"),
            "built_at": m.get("built_at"), "source_kind": m.get("source_kind"), "campaign": m.get("campaign"), "problems": a.problems,
            "datasets": len(a.sections), "verify_seconds": a.verify_seconds, "audit_summary": m.get("audit_summary")}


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


@router.get("/datasets/{ds}/suggestions")
def suggestions(ds: str, limit: int = Query(8, ge=1, le=30)) -> Dict[str, Any]:
    """Starting points from archived evidence only: guided cases, then heads of archived OMNIA+ top-B ranks."""
    st = _store_or_error(ds)
    a = archive()
    out, seen = [], set()
    lab = lambda h: (st.entity_label(h) or "").strip() or None  # noqa: E731
    cases = (a.cases.get("cases") or {}).get(ds, [])
    # 1) guided generation cases (they have archived top-B candidates), 2) heads of archived OMNIA+ top-B ranks,
    # 3) other guided starting points (e.g. the structural-sample head, which may have no top-B candidate)
    for c in [x for x in cases if x["kind"] in ("generation+rule+llm", "complete-chain")]:
        h = c["triple"][0]
        if h in st.e2i and h not in seen:
            seen.add(h)
            out.append({"id": h, "label": lab(h), "degree": int(st.degree[st.e2i[h]]), "reason": f"guided case ({c['kind']})"})
    cmp = a.frames(ds)["cmp"]
    top = cmp[(cmp["arm"] == "V1_matched") & cmp["in_topB"]].sort_values("topB_rank")
    for h, rank in zip(top["head"], top["topB_rank"]):
        if len(out) >= limit - 1:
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
    return {"dataset_version": st.version, "items": out[:limit], "source": "archived rankings and guided cases (no reference labels)"}


@router.get("/datasets/{ds}/relations")
def relations(ds: str, q: str = "", offset: int = Query(0, ge=0), limit: int = Query(30, ge=1, le=200)) -> Dict[str, Any]:
    st = _store_or_error(ds)
    r = st.search_relations(q)
    items = r.get("items", [])
    return {"query": q, "total": len(items), "offset": offset, "items": items[offset: offset + limit], "dataset_version": st.version}


class NeighborhoodBody(BaseModel):
    seeds: List[str]
    hops: int = Field(1, ge=1, le=3)
    direction: str = "both"
    relations: Optional[List[str]] = None
    node_cap: int = Field(60, ge=1, le=200)
    edge_cap: int = Field(120, ge=1, le=400)
    expand: Optional[Dict[str, int]] = None
    collapsed: Optional[List[str]] = None


@router.post("/datasets/{ds}/neighborhood")
def neighborhood(ds: str, body: NeighborhoodBody) -> Dict[str, Any]:
    st = _store_or_error(ds)
    if body.direction not in ("in", "out", "both"):
        raise HTTPException(422, "direction must be in, out or both")
    r = st.neighborhood(seeds=body.seeds[:20], hops=body.hops, direction=body.direction, relations=body.relations, node_cap=body.node_cap,
                        edge_cap=body.edge_cap, expand=body.expand, collapsed=body.collapsed)
    return {**r, "dataset_version": st.version, "request": body.model_dump()}


class PreviewBody(BaseModel):
    node: str


@router.post("/datasets/{ds}/expansion-preview")
def expansion_preview(ds: str, body: PreviewBody) -> Dict[str, Any]:
    _store_or_error(ds)
    try:
        return archive().expansion_preview(ds, body.node)
    except KeyError:
        raise HTTPException(404, "entity not in the training graph")


class ExpansionBody(BaseModel):
    node: str
    relations: List[str] = []
    direction: str = "both"
    limit: int = Field(24, ge=1, le=48)
    exclude: List[str] = []


@router.post("/datasets/{ds}/expansion")
def expansion(ds: str, body: ExpansionBody) -> Dict[str, Any]:
    _store_or_error(ds)
    if body.direction not in ("in", "out", "both"):
        raise HTTPException(422, "direction must be in, out or both")
    try:
        return archive().expansion(ds, body.node, body.relations, body.direction, body.limit, body.exclude)
    except KeyError:
        raise HTTPException(404, "entity not in the training graph")


class CandidatesBody(BaseModel):
    entities: List[str]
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


@router.post("/datasets/{ds}/candidates")
def archived_candidates(ds: str, body: CandidatesBody) -> Dict[str, Any]:
    _store_or_error(ds)
    if body.policy not in ("head", "either", "both") or body.population not in ("global_topB", "stored_pool") or body.order not in ("compare", "A0", "V1"):
        raise HTTPException(422, "policy head|either|both, population global_topB|stored_pool, order compare|A0|V1")
    if body.membership is not None and body.membership not in ("both", "omnia", "omniaPlus", "outside_topB"):
        raise HTTPException(422, "membership must be both|omnia|omniaPlus|outside_topB")
    if body.arm is not None and body.arm not in ("A0", "V1", "RULE", "any"):
        raise HTTPException(422, "arm must be A0|V1|RULE|any")
    if not body.entities:
        raise HTTPException(422, "choose at least one entity for the scope")
    return archive().candidates(
        ds,
        body.entities[:200],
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
    )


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


def _session(sid: str) -> Dict[str, Any]:
    s = sessions.get(sid)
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
    s = sessions.resume_or_create(body.dataset, st.version, archive().archive_id, body.resume)
    return sessions.public(s, obs)


@router.get("/sessions/{sid}")
def session_get(sid: str) -> Dict[str, Any]:
    s = _session(sid)
    _, _, obs = _helpers(s["dataset"])
    return sessions.public(s, obs)


@router.post("/sessions/{sid}/decisions")
def session_decide(sid: str, body: DecisionBody) -> Dict[str, Any]:
    s = _session(sid)
    _, vocab, obs = _helpers(s["dataset"])
    s2, warnings = _run(lambda: sessions.decide(s, body.triple, body.decision, body.corrected, body.note, body.expected_revision, vocab, obs))
    return {**sessions.public(s2, obs), "warnings": warnings}


@router.post("/sessions/{sid}/undo")
def session_undo(sid: str, body: RevisionBody) -> Dict[str, Any]:
    s = _session(sid)
    _, _, obs = _helpers(s["dataset"])
    return sessions.public(_run(lambda: sessions.undo(s, body.expected_revision)), obs)


@router.post("/sessions/{sid}/reset")
def session_reset(sid: str, body: RevisionBody) -> Dict[str, Any]:
    s = _session(sid)
    _, _, obs = _helpers(s["dataset"])
    return sessions.public(_run(lambda: sessions.reset(s, body.expected_revision)), obs)


@router.get("/sessions/{sid}/export")
def session_export(sid: str, format: str = "json") -> Response:
    s = _session(sid)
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
