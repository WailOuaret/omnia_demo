"""Structural validation (TransE) for the ICDE demo.

Two clearly separated sources, never mixed silently:
  RECORDED            transe_l2 written by the campaign (S7_adaptive scoring pool) + recorded threshold.
  LOCAL_REPRODUCTION  a checkpoint re-trained on this machine with the unmodified research code path
                      (scripts/reproduce_transe_checkpoint.py). Its measured agreement with the recorded
                      scores is attached to every response; it is not the campaign checkpoint.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

from . import config
from .dataset_store import DatasetStore
from .research import research_import

Triple = Tuple[str, str, str]
CKPT_NAME = "transe_s42_d50_e40.pt"

_ARTS: Dict[str, Any] = {}
_LOCK = threading.Lock()


def local_checkpoint(ds: str) -> Optional[Path]:
    p = config.checkpoint_dir(ds) / CKPT_NAME
    return p if p.exists() else None


def reproduction_report(ds: str) -> Optional[Dict[str, Any]]:
    p = config.checkpoint_dir(ds) / "reproduction_report.json"
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def status(store: DatasetStore) -> Dict[str, Any]:
    sm = store.manifest.get("structural_model") or {}  # null when TransE never ran (CoDEx-L)
    rep = reproduction_report(store.ds)
    return {
        "recorded": {
            "available": bool(store.recorded_structural),
            "n_recorded_scores": len(store.recorded_structural),
            "scope": "S7_adaptive scoring pool only (the campaign did not save TransE scores for the V1 pool)",
            "threshold": sm.get("threshold"),
            "threshold_policy": sm.get("threshold_policy"),
            "config_fingerprint": sm.get("config_fingerprint"),
            "model": sm.get("kind"),
        },
        "local_reproduction": {
            "available": local_checkpoint(store.ds) is not None and rep is not None,
            "report": rep,
            "label": "LOCAL_REPRODUCTION",
        },
    }


def recorded_scores(store: DatasetStore, cids: Sequence[str]) -> Dict[str, Dict[str, Any]]:
    thr = (store.manifest.get("structural_model") or {}).get("threshold")
    rec = store.recorded_structural
    out: Dict[str, Dict[str, Any]] = {}
    for cid in cids:
        d = rec.get(cid)
        if d is None:
            continue
        out[cid] = {
            "status": "RECORDED",
            "transe_l2": float(d),
            "threshold": thr,
            "keep": (float(d) < float(thr)) if thr is not None else None,
        }
    return out


def _load_arts(ds: str):
    with _LOCK:
        if ds in _ARTS:
            return _ARTS[ds]
    ck = local_checkpoint(ds)
    if ck is None:
        return None
    import torch

    ct = research_import("corrected_transe")
    blob = torch.load(ck, map_location="cpu", weights_only=False)
    arts = ct.TransEArtifacts(
        model=blob["model"],
        entity_to_id=blob["entity_to_id"],
        relation_to_id=blob["relation_to_id"],
        device="cpu",
        train_seconds=float(blob.get("train_seconds", 0.0)),
        peak_vram_mb=float(blob.get("peak_vram_mb", 0.0)),
        config_fingerprint=blob.get("config_fingerprint", ""),
    )
    if config.torch_device() == "cuda":
        arts.model = arts.model.to("cuda")
        arts.device = "cuda"
    with _LOCK:
        _ARTS[ds] = arts
    return arts


def local_scores(store: DatasetStore, triples: Sequence[Triple]) -> Dict[str, Any]:
    rep = reproduction_report(store.ds)
    arts = _load_arts(store.ds)
    if arts is None or rep is None:
        return {"status": "UNAVAILABLE", "reason": "no LOCAL_REPRODUCTION checkpoint for this dataset", "scores": []}
    ct = research_import("corrected_transe")
    df = pd.DataFrame(list(triples), columns=["Head", "Relation", "Tail"])
    scored = ct.score_candidates(arts, df)
    thr = rep.get("threshold_local")
    out = []
    for h, r, t, d, el in zip(df.Head, df.Relation, df.Tail, scored["transe_l2"], scored["eligible"]):
        out.append(
            {
                "triple": [h, r, t],
                "status": "LOCAL_REPRODUCTION" if el else "UNSUPPORTED",
                "transe_l2": None if not el or not np.isfinite(d) else float(d),
                "threshold": thr,
                "keep": (bool(d < thr) if (el and thr is not None and np.isfinite(d)) else None),
            }
        )
    return {
        "status": "LOCAL_REPRODUCTION",
        "checkpoint_sha256": rep.get("checkpoint_sha256"),
        "threshold_local": thr,
        "agreement_with_recorded": rep.get("score_agreement_on_recorded_S7_pool"),
        "note": rep.get("note"),
        "scores": out,
    }
