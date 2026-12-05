"""Expert review sessions: decisions, validation, undo/reset, refined-graph overlay, export.

Recording a decision changes the session only. It never modifies the imported dataset and it is not
model learning; learning is a separate, explicit step (adaptation.py, CoDEx-M only).
"""
from __future__ import annotations

import csv
import io
import json
import re
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from . import config
from .dataset_store import get_store

DECISIONS = ("accept", "reject", "uncertain", "correct")
_LOCK = threading.Lock()
_CACHE: Dict[str, Dict[str, Any]] = {}


_SID = re.compile(r"^[0-9a-f]{12}$")


def _path(sid: str):
    if not _SID.match(sid or ""):
        raise ValueError("invalid session id")
    return config.sessions_dir() / f"{sid}.json"


def _save(s: Dict[str, Any]) -> None:
    s["updated"] = time.time()
    p = _path(s["id"])
    tmp = p.with_suffix(".json.partial")
    tmp.write_text(json.dumps(s, indent=1), encoding="utf-8")
    tmp.replace(p)


def resume_or_create(dataset: str, resume: Optional[str]) -> Dict[str, Any]:
    """Reattach to a stored session after a page reload, if it belongs to this dataset and import version.

    Anything else (unknown id, other dataset, re-imported dataset) gets a new empty session."""
    if resume:
        s = get(resume)
        if s is not None and s.get("dataset") == dataset and s.get("dataset_version") == get_store(dataset).version:
            return s
    return create(dataset)


def create(dataset: str) -> Dict[str, Any]:
    st = get_store(dataset)
    sid = uuid.uuid4().hex[:12]
    s = {
        "id": sid,
        "dataset": dataset,
        "dataset_version": st.version,
        "created": time.time(),
        "updated": time.time(),
        "decisions": [],  # active decisions, in order
        "history": [],  # every action incl. undo/reset (audit trail)
        "redo": [],
        "adaptation": None,
        "note": "Session-only refinement. The imported dataset is never modified.",
    }
    with _LOCK:
        _CACHE[sid] = s
        _save(s)
    return s


def get(sid: str) -> Optional[Dict[str, Any]]:
    if not _SID.match(sid or ""):
        return None
    with _LOCK:
        if sid in _CACHE:
            return _CACHE[sid]
        p = _path(sid)
        if not p.exists():
            return None
        s = json.loads(p.read_text(encoding="utf-8"))
        _CACHE[sid] = s
        return s


def _validate_triple(st, tr: List[str]) -> List[str]:
    errs = []
    if not isinstance(tr, (list, tuple)) or len(tr) != 3:
        return ["triple must be [head, relation, tail]"]
    h, r, t = tr
    if h not in st.e2i:
        errs.append(f"unknown head entity {h!r} (not in training graph vocabulary)")
    if r not in st.r2i:
        errs.append(f"unknown relation {r!r}")
    if t not in st.e2i:
        errs.append(f"unknown tail entity {t!r} (not in training graph vocabulary)")
    if not errs and h == t:
        errs.append("head and tail are identical")
    return errs


def decide(sid: str, triple: List[str], decision: str, corrected: Optional[List[str]] = None,
           note: str = "", context: Optional[Dict[str, Any]] = None) -> Tuple[Optional[Dict[str, Any]], List[str], List[str]]:
    s = get(sid)
    if s is None:
        return None, ["session not found"], []
    st = get_store(s["dataset"])
    errors: List[str] = []
    warnings: List[str] = []
    if decision not in DECISIONS:
        errors.append(f"decision must be one of {DECISIONS}")
    errors += _validate_triple(st, triple)
    if decision == "correct":
        if not corrected:
            errors.append("a correction needs the corrected triple")
        else:
            errors += [f"corrected: {e}" for e in _validate_triple(st, corrected)]
            if list(corrected) == list(triple):
                errors.append("corrected triple is identical to the original")
    elif corrected:
        warnings.append("corrected triple ignored: decision is not 'correct'")
        corrected = None
    if errors:
        return s, errors, warnings
    h, r, t = triple
    if st.has(st.e2i[h], st.r2i[r], st.e2i[t]):
        warnings.append("this triple is already observed in the training graph")
    if decision == "correct" and corrected:
        ch, cr, ct = corrected
        if st.has(st.e2i[ch], st.r2i[cr], st.e2i[ct]):
            warnings.append("the corrected triple is already observed in the training graph")
    rec = {
        "triple": list(triple),
        "decision": decision,
        "corrected": list(corrected) if corrected else None,
        "note": (note or "")[:2000],
        "context": context or {},
        "time": time.time(),
    }
    with _LOCK:
        prev = [d for d in s["decisions"] if d["triple"] == list(triple)]
        s["decisions"] = [d for d in s["decisions"] if d["triple"] != list(triple)] + [rec]
        s["history"].append({"action": "decide", "record": rec, "replaced": prev[0] if prev else None, "time": time.time()})
        s["redo"] = []
        if s.get("adaptation"):
            s["adaptation"]["stale"] = True
        _save(s)
    return s, [], warnings


def undo(sid: str) -> Optional[Dict[str, Any]]:
    s = get(sid)
    if s is None:
        return None
    with _LOCK:
        for i in range(len(s["history"]) - 1, -1, -1):
            h = s["history"][i]
            if h["action"] == "decide" and not h.get("undone"):
                rec = h["record"]
                s["decisions"] = [d for d in s["decisions"] if d["triple"] != rec["triple"]]
                if h.get("replaced"):
                    s["decisions"].append(h["replaced"])
                h["undone"] = True
                s["history"].append({"action": "undo", "triple": rec["triple"], "time": time.time()})
                if s.get("adaptation"):
                    s["adaptation"]["stale"] = True
                break
        _save(s)
    return s


def reset(sid: str) -> Optional[Dict[str, Any]]:
    s = get(sid)
    if s is None:
        return None
    with _LOCK:
        s["history"].append({"action": "reset", "n_cleared": len(s["decisions"]), "time": time.time()})
        s["decisions"] = []
        s["adaptation"] = None
        _save(s)
    return s


def set_adaptation(sid: str, info: Optional[Dict[str, Any]]) -> None:
    s = get(sid)
    if s is None:
        return
    with _LOCK:
        s["adaptation"] = info
        _save(s)


def counts(s: Dict[str, Any]) -> Dict[str, int]:
    c = {k: 0 for k in DECISIONS}
    for d in s["decisions"]:
        c[d["decision"]] += 1
    return c


def refined_overlay(s: Dict[str, Any]) -> Dict[str, Any]:
    """Session view of the refined graph: accepted/corrected triples are added, rejected marked."""
    added, rejected, uncertain = [], [], []
    for d in s["decisions"]:
        if d["decision"] == "accept":
            added.append({"triple": d["triple"], "via": "accept"})
        elif d["decision"] == "correct" and d["corrected"]:
            added.append({"triple": d["corrected"], "via": "correction", "replaces": d["triple"]})
            rejected.append({"triple": d["triple"], "via": "corrected"})
        elif d["decision"] == "reject":
            rejected.append({"triple": d["triple"], "via": "reject"})
        else:
            uncertain.append({"triple": d["triple"]})
    return {"added": added, "rejected": rejected, "uncertain": uncertain}


def public(s: Dict[str, Any]) -> Dict[str, Any]:
    st = get_store(s["dataset"])
    lab = st.entity_label
    rl = st.relation_label
    decs = []
    for d in s["decisions"]:
        x = dict(d)
        h, r, t = d["triple"]
        x["labels"] = [lab(h), rl(r), lab(t)]
        decs.append(x)
    return {
        "id": s["id"],
        "dataset": s["dataset"],
        "dataset_version": s["dataset_version"],
        "created": s["created"],
        "updated": s["updated"],
        "decisions": decs,
        "counts": counts(s),
        "can_undo": any(h["action"] == "decide" and not h.get("undone") for h in s["history"]),
        "overlay": refined_overlay(s),
        "adaptation": s.get("adaptation"),
        "note": s["note"],
    }


def export(s: Dict[str, Any], fmt: str = "json") -> Tuple[str, str]:
    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["dataset_version", "head", "relation", "tail", "decision", "corrected_head", "corrected_relation", "corrected_tail", "note", "time_utc"])
        for d in s["decisions"]:
            c = d["corrected"] or ["", "", ""]
            w.writerow([s["dataset_version"], *d["triple"], d["decision"], *c, d["note"], time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(d["time"]))])
        return buf.getvalue(), "text/csv"
    out = public(s)
    out["history"] = s["history"]
    out["exported_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    return json.dumps(out, indent=2), "application/json"
