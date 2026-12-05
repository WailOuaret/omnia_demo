"""Learn from feedback: the validated signed, normalized KGE update (CoDEx-M only).

Objective (feedback_next.feedback_update_v4, method `calibrated_signed`, DEV_SELECTION_LOCK.json):
    L(theta) = mean_{s+} softplus(-(s(x+) - b)/T) + mean_{s-} softplus((s(x-) - b)/T)
               + gamma * ||theta - theta0||^2
with s = -||h + r - t||_2 (kge_torch TransE), b = median and T = max(IQR, 0.05) of the frozen
checkpoint's scores on D_cal (fixed normalization statistics), Adam lr 1e-4, 50 steps, batch 256,
gradient clip 1, entity-norm projection 1, seed 42, gamma = 1e-4 (anchoring to the starting weights).

The lock's b/T (-0.6526, 0.4193) belong to checkpoint 980d93a0..., which is not on this machine. The
local checkpoint (icde-demo-2027 export newest_bern_seed43_best.pt, sha256 9f591cf6...) is used and
b/T are recomputed on D_cal with the research rule (run_feedback_v4_dev._fit_calib). Both are reported.

Evaluation of an update never uses the update's training labels:
  * frozen probes  = unreviewed candidates captured when learning starts (score/rank before vs after);
  * D_dev          = CoDEx-M official valid +/- (role split seed 42), labels never used for training;
                     reviewed triples that happen to be in D_dev are removed from the evaluation.
Hidden test reference triples are never read here.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np

from . import config
from .research import research_import

Triple = Tuple[str, str, str]
DATASET = "CoDEx-M"
_STATE: Dict[str, Any] = {}
_LOCK = threading.Lock()


def _sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def _lock() -> Dict[str, Any]:
    if config.FEEDBACK_LOCK.exists():
        return json.loads(config.FEEDBACK_LOCK.read_text(encoding="utf-8"))
    return {}


def availability() -> Dict[str, Any]:
    ck = config.CODEX_M_KGE_CKPT
    out: Dict[str, Any] = {
        "dataset": DATASET,
        "checkpoint": str(ck),
        "checkpoint_present": ck.exists(),
        "lock_present": config.FEEDBACK_LOCK.exists(),
        "labeled_valid_present": (config.CODEX_M_LABELED_DIR / "valid.tsv").exists()
        and (config.CODEX_M_LABELED_DIR / "valid_negatives.tsv").exists(),
    }
    exp = None
    if config.CODEX_M_KGE_CKPT_SHA_FILE.exists():
        exp = config.CODEX_M_KGE_CKPT_SHA_FILE.read_text(encoding="utf-8").split()[0]
    out["checkpoint_sha256_expected"] = exp
    try:
        import torch  # noqa: F401

        out["torch"] = True
        out["cuda"] = bool(__import__("torch").cuda.is_available())
        out["device"] = config.torch_device()
    except Exception:
        out["torch"] = False
        out["cuda"] = False
    out["available"] = bool(out["checkpoint_present"] and out["lock_present"] and out["labeled_valid_present"] and out["torch"])
    if not out["available"]:
        out["reason"] = "missing: " + ", ".join(k for k in ("checkpoint_present", "lock_present", "labeled_valid_present", "torch") if not out[k])
    return out


def _context() -> Dict[str, Any]:
    """Load checkpoint, roles and fixed normalization statistics once (cached)."""
    with _LOCK:
        if "ctx" in _STATE:
            return _STATE["ctx"]
    av = availability()
    if not av["available"]:
        raise RuntimeError(av.get("reason", "adaptation unavailable"))
    kt = research_import("kge_torch")
    runner = research_import("runner")
    roles_mod = research_import("icde_roles")
    t0 = time.time()
    sha = _sha(config.CODEX_M_KGE_CKPT)
    if av["checkpoint_sha256_expected"] and sha != av["checkpoint_sha256_expected"]:
        raise RuntimeError(f"checkpoint sha256 mismatch: {sha} != {av['checkpoint_sha256_expected']}")
    model, ckpt, device = kt.load_kge(config.CODEX_M_KGE_CKPT, device=config.torch_device())
    valid = runner.load_codex_labeled_pair(config.CODEX_M_LABELED_DIR / "valid.tsv", config.CODEX_M_LABELED_DIR / "valid_negatives.tsv")
    roles, frames = roles_mod.build_icde_roles(valid_df=valid, test_df=valid.iloc[0:0].copy(), seed=42)
    cal_df, dev_df, review_df = frames["cal"], frames["dev"], frames["review"]
    s_cal = _score(model, ckpt, device, list(zip(cal_df.Head.astype(str), cal_df.Relation.astype(str), cal_df.Tail.astype(str))))
    m = np.isfinite(s_cal)
    b = float(np.median(s_cal[m]))
    T = max(float(np.percentile(s_cal[m], 75) - np.percentile(s_cal[m], 25)), 0.05)
    lock = _lock()
    ctx = {
        "model0": model,
        "ckpt": ckpt,
        "device": device,
        "sha": sha,
        "dev": dev_df.reset_index(drop=True),
        "review": review_df.reset_index(drop=True),
        "calib": {"b": b, "T": T, "n": int(m.sum()), "source": "recomputed on D_cal (role seed 42) for the local checkpoint"},
        "lock_calib": lock.get("calib"),
        "lock_ckpt_sha256": lock.get("ckpt_sha256"),
        "lock_config": lock.get("v4_config"),
        "role_hashes": {"cal": roles.cal_hash, "dev": roles.dev_hash, "review": roles.review_hash},
        "load_seconds": round(time.time() - t0, 2),
    }
    with _LOCK:
        _STATE["ctx"] = ctx
    return ctx


def _score(model, ckpt, device, triples: Sequence[Triple]) -> np.ndarray:
    ent2id, rel2id = ckpt["ent2id"], ckpt["rel2id"]
    out = np.full(len(triples), np.nan, dtype=np.float64)
    rows, keep = [], []
    for i, (h, r, t) in enumerate(triples):
        if h in ent2id and r in rel2id and t in ent2id:
            rows.append((ent2id[h], rel2id[r], ent2id[t]))
            keep.append(i)
    if rows:
        sc = model.score_np(np.asarray(rows, dtype=np.int64), device)
        out[np.asarray(keep)] = sc
    return out


def _param_sha(model) -> str:
    """sha256 of the embedding tables (float32 bytes), to show that a successful update changed the parameters."""
    import hashlib

    h = hashlib.sha256()
    for w in (model.ent.weight, model.rel.weight):
        h.update(w.detach().float().cpu().numpy().tobytes())
    return h.hexdigest()


def _score_numpy(model, ckpt, triples: Sequence[Triple]) -> np.ndarray:
    """Independent scorer: -||E[h] + R[r] - E[t]||_p from the raw weight tables, without model.score_np."""
    ent2id, rel2id = ckpt["ent2id"], ckpt["rel2id"]
    E = model.ent.weight.detach().double().cpu().numpy()
    R = model.rel.weight.detach().double().cpu().numpy()
    p = float(getattr(model, "p_norm", 2.0))
    p = p if p in (1.0, 2.0) else 2.0
    out = np.full(len(triples), np.nan, dtype=np.float64)
    for i, (h, r, t) in enumerate(triples):
        if h in ent2id and r in rel2id and t in ent2id:
            out[i] = -np.linalg.norm(E[ent2id[h]] + R[rel2id[r]] - E[ent2id[t]], ord=p)
    return out


def _ap(y: np.ndarray, s: np.ndarray) -> Optional[float]:
    from sklearn.metrics import average_precision_score

    m = np.isfinite(s)
    if not m.any() or y[m].sum() == 0 or y[m].sum() == m.sum():
        return None
    return float(average_precision_score(y[m], s[m]))


def _config(ctx: Dict[str, Any]):
    fu = research_import("feedback_update_v4")
    base = dict(ctx["lock_config"] or {})
    base.update({"calib_b": ctx["calib"]["b"], "calib_T": ctx["calib"]["T"]})
    allowed = set(fu.FeedbackV4Config.__dataclass_fields__)
    cfg = fu.FeedbackV4Config(**{k: v for k, v in base.items() if k in allowed})
    return cfg


def learn(
    accepted: Sequence[Triple],
    rejected: Sequence[Triple],
    probes: Sequence[Triple],
    progress: Optional[Callable[[str, Dict[str, Any]], None]] = None,
    mode: str = "session",
) -> Dict[str, Any]:
    av = availability()
    if not av["available"]:
        return {"status": "UNAVAILABLE", "availability": av}
    if progress:
        progress("load", {"status": "running"})
    ctx = _context()
    if progress:
        progress("load", {"status": "succeeded", "seconds": ctx["load_seconds"]})
    kt = research_import("kge_torch")
    fu = research_import("feedback_update_v4")
    import torch

    torch.manual_seed(42)
    acc = [tuple(map(str, x)) for x in accepted]
    rej = [tuple(map(str, x)) for x in rejected]
    if not acc and not rej:
        return {"status": "UNAVAILABLE", "reason": "no accepted or rejected decisions to learn from"}
    reviewed = set(acc) | set(rej)
    probes = [tuple(map(str, p)) for p in probes if tuple(map(str, p)) not in reviewed][:2000]
    model0, ckpt, device = ctx["model0"], ctx["ckpt"], ctx["device"]
    dev = ctx["dev"]
    dev_trip = list(zip(dev.Head.astype(str), dev.Relation.astype(str), dev.Tail.astype(str)))
    dev_mask = np.array([t not in reviewed for t in dev_trip])
    y_dev = dev.y.to_numpy()[dev_mask]
    dev_eval = [t for t, k in zip(dev_trip, dev_mask) if k]

    s0_probe = _score(model0, ckpt, device, probes)
    s0_rev = _score(model0, ckpt, device, acc + rej)
    s0_dev = _score(model0, ckpt, device, dev_eval)

    model = kt.clone_model(model0).to(device)
    sha_before = _param_sha(model)
    cfg = _config(ctx)
    if progress:
        progress("update", {"status": "running", "steps": cfg.steps})
    t0 = time.time()
    upd = fu.feedback_update_v4(
        model,
        ckpt,
        accepted=acc,
        rejected=rej,
        replay_pos=[],
        replay_neg=[],
        distill_pos=[],
        distill_neg=[],
        cfg=cfg,
        device=device,
        touched_only=False,
    )
    secs = time.time() - t0
    model.eval()
    if progress:
        progress("update", {"status": "succeeded", "seconds": round(secs, 3)})
        progress("rescore", {"status": "running"})
    s1_probe = _score(model, ckpt, device, probes)
    s1_rev = _score(model, ckpt, device, acc + rej)
    s1_dev = _score(model, ckpt, device, dev_eval)
    sha_after = _param_sha(model)
    s1_rev_indep = _score_numpy(model, ckpt, acc + rej)
    both = np.isfinite(s1_rev) & np.isfinite(s1_rev_indep)
    indep_diff = float(np.max(np.abs(s1_rev[both] - s1_rev_indep[both]))) if both.any() else None
    # weight drift
    with torch.no_grad():
        drift = float(torch.norm(model.ent.weight - model0.ent.weight.to(model.ent.weight.device)).cpu())
        drift_rel = float(torch.norm(model.rel.weight - model0.rel.weight.to(model.rel.weight.device)).cpu())

    def ranks(s: np.ndarray) -> np.ndarray:
        order = np.argsort(-np.nan_to_num(s, nan=-1e9), kind="stable")
        r = np.empty(len(s), dtype=np.int64)
        r[order] = np.arange(1, len(s) + 1)
        return r

    r0, r1 = ranks(s0_probe), ranks(s1_probe)
    probe_rows = [
        {
            "triple": list(p),
            "score_before": None if not np.isfinite(a) else float(a),
            "score_after": None if not np.isfinite(b) else float(b),
            "delta": None if not (np.isfinite(a) and np.isfinite(b)) else float(b - a),
            "rank_before": int(ra),
            "rank_after": int(rb),
        }
        for p, a, b, ra, rb in zip(probes, s0_probe, s1_probe, r0, r1)
    ]
    rev_rows = []
    for i, tr in enumerate(acc + rej):
        a, b = s0_rev[i], s1_rev[i]
        rev_rows.append(
            {
                "triple": list(tr),
                "label": "accept" if i < len(acc) else "reject",
                "score_before": None if not np.isfinite(a) else float(a),
                "score_after": None if not np.isfinite(b) else float(b),
                "delta": None if not (np.isfinite(a) and np.isfinite(b)) else float(b - a),
            }
        )
    ap0, ap1 = _ap(y_dev, s0_dev), _ap(y_dev, s1_dev)
    if progress:
        progress("rescore", {"status": "succeeded"})
    fin = np.isfinite(s0_probe) & np.isfinite(s1_probe)
    rho = None
    if fin.sum() >= 3:
        from scipy.stats import spearmanr

        rho = float(spearmanr(s0_probe[fin], s1_probe[fin]).correlation)
    return {
        "status": "SUCCEEDED",
        "mode": mode,
        "label": "LIVE_LOCAL_UPDATE",
        "dataset": DATASET,
        "objective": "signed normalized: softplus(-(s+ - b)/T) + softplus((s- - b)/T) + gamma*||theta-theta0||^2",
        "method": "calibrated_signed (feedback_next.feedback_update_v4, unmodified)",
        "config": {k: getattr(cfg, k) for k in ("lr", "steps", "batch_size", "signed_mode", "gamma_anchor", "grad_clip", "ent_norm", "seed", "calib_b", "calib_T", "w_pos", "w_neg")},
        "normalization": {"used": ctx["calib"], "lock": ctx["lock_calib"], "lock_ckpt_sha256": ctx["lock_ckpt_sha256"]},
        "checkpoint_sha256": ctx["sha"],
        "device": device,
        "update": {k: upd.get(k) for k in ("status", "steps", "loss_mean", "n_touched_ent", "n_touched_rel", "loss_term_means")},
        "update_seconds": round(secs, 3),
        "weight_drift_l2": {"entities": drift, "relations": drift_rel},
        "parameters_sha256": {"before": sha_before, "after": sha_after, "changed": sha_before != sha_after},
        "independent_rescoring": {
            "definition": "reviewed triples rescored with numpy from the updated weight tables, compared with model.score_np",
            "n": int(both.sum()),
            "max_abs_diff": indep_diff,
            "agrees": indep_diff is not None and indep_diff < 1e-4,
        },
        "n_accepted": len(acc),
        "n_rejected": len(rej),
        "reviewed": rev_rows,
        "probes": {
            "n": len(probes),
            "frozen": True,
            "definition": "unreviewed candidates captured when learning started (not used for training)",
            "spearman_before_after": rho,
            "mean_delta": float(np.nanmean([x["delta"] for x in probe_rows if x["delta"] is not None])) if probe_rows else None,
            "rows": probe_rows,
        },
        "dev_evaluation": {
            "definition": "CoDEx-M official valid +/- , ICDE role 'dev' (seed 42); never used for training",
            "n": int(len(dev_eval)),
            "n_excluded_reviewed": int((~dev_mask).sum()),
            "ap_before": ap0,
            "ap_after": ap1,
            "delta_ap_pp": (None if ap0 is None or ap1 is None else 100.0 * (ap1 - ap0)),
        },
        "created": time.time(),
    }


def protocol_reviews(budget: int = 100, review_seed: int = 42) -> Tuple[List[Triple], List[Triple], Dict[str, Any]]:
    """The validated dev protocol's review acquisition (run_feedback_v4_dev): D_review, seeded permutation."""
    ctx = _context()
    review_df = ctx["review"]
    rng = np.random.default_rng(review_seed)
    ids = review_df.canonical_id.astype(str).to_numpy()
    order = rng.permutation(np.argsort(ids))[:budget]
    chosen = review_df.iloc[order].reset_index(drop=True)
    acc = list(zip(chosen.loc[chosen.y == 1, "Head"].astype(str), chosen.loc[chosen.y == 1, "Relation"].astype(str), chosen.loc[chosen.y == 1, "Tail"].astype(str)))
    rej = list(zip(chosen.loc[chosen.y == 0, "Head"].astype(str), chosen.loc[chosen.y == 0, "Relation"].astype(str), chosen.loc[chosen.y == 0, "Tail"].astype(str)))
    return acc, rej, {"budget": budget, "review_seed": review_seed, "source": "D_review (CoDEx-M valid +/-; labels = official CoDEx labels)"}
