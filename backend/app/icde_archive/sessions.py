"""Session-local expert review for the archive presentation.

Decisions change only the session's overlay on the archived graph. Nothing here trains, scores or
updates a model, and the archived files are never written. Every write carries the revision the
client last saw; a stale revision is refused (409) so concurrent clicks cannot overwrite each other.

Public-service hardening: a session id is 128 random bits; ownership is a separate 256-bit access
token that is returned once at creation and stored only as its SHA-256. Every read, write and export
requires it (header X-Session-Token); a wrong token answers exactly like an unknown session. Sessions
are bounded (decisions, undo history, number on disk) and expire after SESSION_TTL_S of inactivity.
One process (one worker) serializes writes with a lock; several replicas would need shared storage.
"""
from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Tuple

from . import paths

DECISIONS = ("accept", "reject", "uncertain", "correct")
_SID = re.compile(r"^[0-9a-f]{32}$")
_TOKEN = re.compile(r"^[A-Za-z0-9_-]{32,128}$")
_LOCK = threading.Lock()
_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
_CACHE_MAX = 512
SCHEMA = "omnia-icde-review-session/v3.1"
MAX_DECISIONS = int(os.environ.get("OMNIA_ICDE_MAX_DECISIONS", "2000"))
MAX_HISTORY = 200
MAX_SESSIONS = int(os.environ.get("OMNIA_ICDE_MAX_SESSIONS", "5000"))
SESSION_TTL_S = int(os.environ.get("OMNIA_ICDE_SESSION_TTL_S", str(14 * 24 * 3600)))
_LAST_SWEEP = [0.0]


class SessionError(Exception):
    def __init__(self, status: int, detail: Any):
        super().__init__(str(detail))
        self.status = status
        self.detail = detail


def _dir():
    paths.SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    return paths.SESSIONS_DIR


def _path(sid: str):
    if not _SID.match(sid or ""):
        raise SessionError(404, "session not found")
    return _dir() / f"{sid}.json"


def _save(s: Dict[str, Any]) -> None:
    s["updated"] = time.time()
    p = _path(s["id"])
    tmp = p.with_suffix(".partial")
    tmp.write_text(json.dumps(s, indent=1), encoding="utf-8")
    tmp.replace(p)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _remember(s: Dict[str, Any]) -> None:
    _CACHE[s["id"]] = s
    _CACHE.move_to_end(s["id"])
    while len(_CACHE) > _CACHE_MAX:
        _CACHE.popitem(last=False)


def get(sid: str, token: Optional[str]) -> Optional[Dict[str, Any]]:
    """The session only for its owner: unknown id and wrong token are indistinguishable (None)."""
    if not _SID.match(sid or "") or not _TOKEN.match(token or ""):
        return None
    with _LOCK:
        s = _CACHE.get(sid)
        if s is None:
            p = _path(sid)
            if not p.exists():
                return None
            try:
                s = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                return None
        if not hmac.compare_digest(_hash(token or ""), str(s.get("token_sha256") or "")):
            return None
        if time.time() - float(s.get("updated") or 0) > SESSION_TTL_S:
            return None
        _remember(s)
        return s


def _sweep() -> int:
    """Delete expired session files (at most every 10 minutes); return how many remain."""
    d = _dir()
    now = time.time()
    files = list(d.glob("*.json"))
    if now - _LAST_SWEEP[0] < 600 and len(files) < MAX_SESSIONS:
        return len(files)
    _LAST_SWEEP[0] = now
    left = 0
    for f in files:
        try:
            if now - f.stat().st_mtime > SESSION_TTL_S:
                f.unlink()
                _CACHE.pop(f.stem, None)
            else:
                left += 1
        except OSError:
            left += 1
    for f in d.glob("*.partial"):
        try:
            if now - f.stat().st_mtime > 3600:
                f.unlink()
        except OSError:
            pass
    return left


def create(dataset: str, dataset_version: str, archive_id: str) -> Tuple[Dict[str, Any], str]:
    token = secrets.token_urlsafe(32)
    s = {"id": secrets.token_hex(16), "schema": SCHEMA, "dataset": dataset, "dataset_version": dataset_version, "archive_id": archive_id,
         "token_sha256": _hash(token), "created": time.time(), "updated": time.time(), "revision": 0, "decisions": [], "history": [],
         "note": "Session-only review. Archived results and the archived graph are never modified; no model is trained."}
    with _LOCK:
        if _sweep() >= MAX_SESSIONS:
            raise SessionError(503, {"error": "SESSION_CAPACITY", "detail": "too many active review sessions; try again later"})
        _remember(s)
        _save(s)
    return s, token


def resume_or_create(dataset: str, dataset_version: str, archive_id: str, resume: Optional[str], token: Optional[str]) -> Tuple[Dict[str, Any], Optional[str]]:
    """Resume only with the owner's token and the same dataset/version/archive; otherwise a new session
    (whose token is returned once)."""
    if resume:
        s = get(resume, token)
        if s is not None and s.get("dataset") == dataset and s.get("dataset_version") == dataset_version and s.get("archive_id") == archive_id:
            return s, None
    return create(dataset, dataset_version, archive_id)


def _tkey(t: List[str]) -> str:
    return json.dumps(list(t), ensure_ascii=False, separators=(",", ":"))


def overlay(s: Dict[str, Any], is_observed) -> Dict[str, Any]:
    """Canonical session graph: unique accepted additions, rejected and uncertain predictions."""
    added: Dict[str, Dict[str, Any]] = {}
    rejected: Dict[str, Dict[str, Any]] = {}
    uncertain: Dict[str, Dict[str, Any]] = {}
    already_observed: List[List[str]] = []
    for d in s["decisions"]:
        t = d["triple"]
        if d["decision"] == "accept":
            added.setdefault(_tkey(t), {"triple": t, "via": "accept"})
        elif d["decision"] == "reject":
            rejected[_tkey(t)] = {"triple": t, "via": "reject"}
        elif d["decision"] == "uncertain":
            uncertain[_tkey(t)] = {"triple": t, "via": "uncertain"}
        elif d["decision"] == "correct":
            rejected[_tkey(t)] = {"triple": t, "via": "replaced_by_correction"}
            c = d.get("corrected")
            if c:
                if is_observed(c):
                    already_observed.append(c)
                else:
                    added.setdefault(_tkey(c), {"triple": c, "via": "correction", "replaces": t, "attendee_confirmed": True})
    for k in list(added):
        rejected.pop(k, None)
        uncertain.pop(k, None)
    return {"added": list(added.values()), "rejected": list(rejected.values()), "uncertain": list(uncertain.values()),
            "corrections_already_observed": already_observed,
            "counts": {"unique_added": len(added), "rejected": len(rejected), "uncertain": len(uncertain), "decisions": len(s["decisions"])}}


def public(s: Dict[str, Any], is_observed) -> Dict[str, Any]:
    counts = {k: 0 for k in DECISIONS}
    for d in s["decisions"]:
        counts[d["decision"]] += 1
    return {"id": s["id"], "dataset": s["dataset"], "dataset_version": s["dataset_version"], "archive_id": s["archive_id"],
            "revision": s["revision"], "decisions": s["decisions"], "counts": counts, "can_undo": bool(s["history"]),
            "overlay": overlay(s, is_observed), "history_length": len(s["history"]), "note": s["note"]}


def _check_rev(s: Dict[str, Any], expected: Optional[int]) -> None:
    if expected is None or int(expected) != int(s["revision"]):
        raise SessionError(409, {"error": "STALE_REVISION", "expected": expected, "current": s["revision"]})


def decide(s: Dict[str, Any], triple: List[str], decision: str, corrected: Optional[List[str]], note: str, expected_revision: Optional[int],
           vocab_check, is_observed) -> Tuple[Dict[str, Any], List[str]]:
    with _LOCK:
        _check_rev(s, expected_revision)
        if decision not in DECISIONS:
            raise SessionError(422, f"decision must be one of {DECISIONS}")
        errs = vocab_check(triple)
        if errs:
            raise SessionError(422, errs)
        if is_observed(triple):
            raise SessionError(422, "this triple is already observed in the training graph: it is not a missing-fact prediction and cannot be reviewed or removed")
        warnings: List[str] = []
        corr = None
        if decision == "correct":
            if not corrected or len(corrected) != 3:
                raise SessionError(422, "a correction needs a replacement triple [head, relation, tail]")
            corr = [str(x) for x in corrected]
            if corr == list(triple):
                raise SessionError(422, "the replacement must differ from the original triple")
            errs = vocab_check(corr)
            if errs:
                raise SessionError(422, errs)
            if is_observed(corr):
                warnings.append("the replacement is already observed in the training graph: nothing is added")
            if any(d["decision"] in ("accept",) and d["triple"] == corr for d in s["decisions"]) or any(d.get("corrected") == corr for d in s["decisions"] if d["triple"] != list(triple)):
                warnings.append("the replacement is already an accepted addition in this session: it is counted once")
        note = (note or "")[:1000]
        entry = {"triple": list(triple), "decision": decision, "corrected": corr, "note": note, "time": time.time(), "warnings": warnings}
        prev = [d for d in s["decisions"] if d["triple"] == list(triple)]
        if not prev and len(s["decisions"]) >= MAX_DECISIONS:
            raise SessionError(422, {"error": "SESSION_FULL", "detail": f"a review session holds at most {MAX_DECISIONS} decisions; export it and start a new session"})
        s["history"].append({"op": "decide", "before": prev[0] if prev else None, "triple": list(triple), "time": entry["time"]})
        del s["history"][:-MAX_HISTORY]
        s["decisions"] = [d for d in s["decisions"] if d["triple"] != list(triple)] + [entry]
        s["revision"] += 1
        _save(s)
        return s, warnings


def undo(s: Dict[str, Any], expected_revision: Optional[int]) -> Dict[str, Any]:
    with _LOCK:
        _check_rev(s, expected_revision)
        if not s["history"]:
            raise SessionError(409, "nothing to undo")
        h = s["history"].pop()
        if h["op"] == "decide":
            s["decisions"] = [d for d in s["decisions"] if d["triple"] != h["triple"]]
            if h["before"]:
                s["decisions"].append(h["before"])
        elif h["op"] == "reset":
            s["decisions"] = h["before"]
        s["revision"] += 1
        _save(s)
        return s


def reset(s: Dict[str, Any], expected_revision: Optional[int]) -> Dict[str, Any]:
    with _LOCK:
        _check_rev(s, expected_revision)
        s["history"].append({"op": "reset", "before": s["decisions"], "time": time.time()})
        del s["history"][:-MAX_HISTORY]
        s["decisions"] = []
        s["revision"] += 1
        _save(s)
        return s


def _cell(x: Any) -> str:
    v = "" if x is None else str(x)
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


def export(s: Dict[str, Any], fmt: str, is_observed) -> Tuple[str, str]:
    body = {"schema": SCHEMA, "session": s["id"], "revision": s["revision"], "archive_id": s["archive_id"], "dataset": s["dataset"],
            "dataset_version": s["dataset_version"], "exported_at": time.time(), "decisions": s["decisions"], "overlay": overlay(s, is_observed),
            "note": s["note"]}
    if fmt == "json":
        return json.dumps(body, indent=1), "application/json"
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["dataset_version", "archive_id", "session", "revision", "head", "relation", "tail", "decision", "corrected_head", "corrected_relation", "corrected_tail", "note", "time"])
    for d in s["decisions"]:
        c = d.get("corrected") or [None, None, None]
        w.writerow([_cell(x) for x in [s["dataset_version"], s["archive_id"], s["id"], s["revision"], *d["triple"], d["decision"], *c, d.get("note"), round(d["time"], 3)]])
    return buf.getvalue(), "text/csv"
