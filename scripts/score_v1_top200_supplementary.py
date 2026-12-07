#!/usr/bin/env python3
"""Frozen Panther-checkpoint TransE scoring for OMNIA+ V1 top-200 (supplementary campaign).

Authorized ICDE release helper. No training. Quarantines datasets that fail the S7 gate.
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch

ROOT = Path(__file__).resolve().parents[1]
RESEARCH = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-v3")
sys.path.insert(0, str(RESEARCH))
from baseline.corrected_transe import TransEArtifacts, score_candidates  # noqa: E402

CKPT_DIR = ROOT / "runtime_data" / "omnia_panther_ckpts_verified"
CAMPAIGN = Path(
    r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next"
    r"\campaigns\demo_readiness_20261201\runs_full"
)
IMPORT = ROOT / "runtime_data" / "icde_import_v1" / "datasets"
OUT = ROOT / "campaigns" / "icde_struct_top200_20261207_v1"
GATE = {
    "atol": 1e-5,
    "rtol": 1e-5,
    "min_sample": 50,
    "min_spearman": 0.99,  # diagnostic floor; numerical allclose is decisive
}
DATASETS = [
    "WD-singer",
    "NELL23K",
    "FB15K-237-10",
    "FB15K-237-20",
    "FB15K-237-50",
    "FB15K-237",
    "CoDEx-S",
    "CoDEx-M",
    "WN18RR",
]
CAMPAIGN_ID = "icde_struct_top200_20261207_v1"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def load_arts(ckpt: Path, device: str) -> tuple[TransEArtifacts, dict]:
    blob = torch.load(ckpt, map_location="cpu", weights_only=False)
    arts = TransEArtifacts(
        model=blob["model"],
        entity_to_id=blob["entity_to_id"],
        relation_to_id=blob["relation_to_id"],
        device=device,
        train_seconds=float(blob.get("train_seconds") or 0),
        peak_vram_mb=float(blob.get("peak_vram_mb") or 0),
        config_fingerprint=str(blob.get("config_fingerprint") or ""),
    )
    arts.model.eval()
    arts.model.to(device)
    arts.device = device
    meta = {k: blob.get(k) for k in ("embedding_dim", "epochs", "seed", "lr", "p_norm", "config_fingerprint")}
    return arts, meta


def triple_key(h, r, t) -> str:
    return json.dumps([str(h), str(r), str(t)], separators=(",", ":"))


def spearman(a: np.ndarray, b: np.ndarray) -> float:
    if len(a) < 2:
        return float("nan")
    ra = pd.Series(a).rank(method="average").to_numpy()
    rb = pd.Series(b).rank(method="average").to_numpy()
    if ra.std() == 0 or rb.std() == 0:
        return float("nan")
    return float(np.corrcoef(ra, rb)[0, 1])


def s7_gate(arts: TransEArtifacts, s7: pd.DataFrame, seed: int = 42) -> dict:
    s7 = s7.copy()
    s7["transe_l2"] = pd.to_numeric(s7["transe_l2"], errors="coerce")
    finite = s7[np.isfinite(s7["transe_l2"].to_numpy(dtype=float))].reset_index(drop=True)
    if len(finite) == 0:
        return {"pass": False, "reason": "no_finite_s7_rows"}
    # deterministic stratified sample across distance quantiles
    finite = finite.sort_values("transe_l2").reset_index(drop=True)
    n = len(finite)
    q = min(GATE["min_sample"], n)
    idx = np.unique(np.linspace(0, n - 1, num=q, dtype=int)).tolist()
    # add near-threshold band edges if present
    sample = finite.iloc[idx].copy()
    rng = np.random.default_rng(seed)
    extra = rng.choice(n, size=min(10, n), replace=False)
    sample = pd.concat([sample, finite.iloc[extra]]).drop_duplicates(
        subset=["Head", "Relation", "Tail"]
    ).reset_index(drop=True)

    scored = score_candidates(arts, sample[["Head", "Relation", "Tail"]])
    ref = sample["transe_l2"].to_numpy(dtype=float)
    pred = scored["transe_l2"].to_numpy(dtype=float)
    elig = scored["eligible"].to_numpy(dtype=bool)
    m = elig & np.isfinite(ref) & np.isfinite(pred)
    if m.sum() < min(20, len(sample)):
        return {"pass": False, "reason": "too_few_comparable", "n_comparable": int(m.sum()), "n_sample": len(sample)}
    err = np.abs(pred[m] - ref[m])
    tol = GATE["atol"] + GATE["rtol"] * np.abs(ref[m])
    ok = err <= tol
    report = {
        "pass": bool(ok.all()),
        "n_sample": int(len(sample)),
        "n_comparable": int(m.sum()),
        "n_ineligible": int((~elig).sum()),
        "allclose_rate": float(ok.mean()),
        "mae": float(err.mean()),
        "median_abs_error": float(np.median(err)),
        "max_abs_error": float(err.max()),
        "spearman": spearman(ref[m], pred[m]),
        "tolerance": GATE,
        "worst": [],
    }
    if not ok.all():
        bad = np.where(m)[0][np.argsort(-err)[:5]]
        for i in bad:
            row = sample.iloc[i]
            report["worst"].append(
                {
                    "triple": [str(row["Head"]), str(row["Relation"]), str(row["Tail"])],
                    "ref": float(ref[i]),
                    "pred": float(pred[i]),
                    "abs_error": float(abs(pred[i] - ref[i])),
                }
            )
        report["reason"] = "numerical_mismatch"
    return report


def process_dataset(ds: str, device: str) -> dict:
    t0 = time.time()
    ckpt = CKPT_DIR / f"{ds}.pt"
    v1_path = CAMPAIGN / ds / "seed42" / "V1_matched" / "candidates.csv"
    s7_path = CAMPAIGN / ds / "seed42" / "S7_adaptive" / "scoring_pool.csv"
    man_path = IMPORT / ds / "manifest.json"
    out_ds = OUT / ds
    out_ds.mkdir(parents=True, exist_ok=True)

    result = {"dataset": ds, "status": "blocked", "seconds": 0.0}
    if not ckpt.exists():
        result["reason"] = "checkpoint_missing"
        return result
    if not v1_path.exists():
        result["reason"] = "v1_candidates_missing"
        return result
    if not s7_path.exists():
        result["reason"] = "s7_pool_missing"
        return result

    ckpt_hash = sha256_file(ckpt)
    arts, meta = load_arts(ckpt, device)
    expected_fp = None
    if man_path.exists():
        man = json.loads(man_path.read_text(encoding="utf-8"))
        expected_fp = (man.get("structural_model") or {}).get("config_fingerprint")
    fp_ok = (expected_fp is None) or (meta.get("config_fingerprint") == expected_fp)

    s7 = pd.read_csv(s7_path, dtype={"Head": str, "Relation": str, "Tail": str}, keep_default_na=False)
    gate = s7_gate(arts, s7)
    gate["config_fingerprint_match"] = bool(fp_ok)
    gate["checkpoint_sha256"] = ckpt_hash
    gate["config_fingerprint"] = meta.get("config_fingerprint")
    gate["expected_config_fingerprint"] = expected_fp
    (out_ds / "s7_agreement.json").write_text(json.dumps(gate, indent=2), encoding="utf-8")

    if not gate.get("pass") or not fp_ok:
        result.update({"status": "failed_gate", "gate": gate, "seconds": time.time() - t0})
        (out_ds / "QUARANTINED").write_text("failed S7 numerical / fingerprint gate\n", encoding="utf-8")
        return result

    # Full S7 rescoring for stronger evidence when cheap
    t_s7 = time.time()
    s7_scored = score_candidates(arts, s7[["Head", "Relation", "Tail"]])
    ref = pd.to_numeric(s7["transe_l2"], errors="coerce").to_numpy(dtype=float)
    pred = s7_scored["transe_l2"].to_numpy(dtype=float)
    m = s7_scored["eligible"].to_numpy(dtype=bool) & np.isfinite(ref) & np.isfinite(pred)
    err = np.abs(pred[m] - ref[m])
    tol = GATE["atol"] + GATE["rtol"] * np.abs(ref[m])
    full = {
        "n_s7": int(len(s7)),
        "n_comparable": int(m.sum()),
        "allclose_rate": float((err <= tol).mean()) if m.sum() else 0.0,
        "mae": float(err.mean()) if m.sum() else None,
        "max_abs_error": float(err.max()) if m.sum() else None,
        "spearman": spearman(ref[m], pred[m]) if m.sum() else None,
        "seconds": time.time() - t_s7,
        "pass": bool(m.sum() and (err <= tol).all()),
    }
    (out_ds / "s7_full_agreement.json").write_text(json.dumps(full, indent=2), encoding="utf-8")
    if not full["pass"]:
        result.update({"status": "failed_full_s7", "gate": gate, "full": full, "seconds": time.time() - t0})
        (out_ds / "QUARANTINED").write_text("failed full S7 agreement\n", encoding="utf-8")
        return result

    v1 = pd.read_csv(v1_path, dtype=str, keep_default_na=False)
    # preserve original order as global rank 1..n
    if "topB_rank" in v1.columns:
        v1["_rank"] = pd.to_numeric(v1["topB_rank"], errors="coerce")
        v1 = v1.sort_values("_rank", kind="mergesort").reset_index(drop=True)
    else:
        v1["_rank"] = np.arange(1, len(v1) + 1)
    top = v1.head(200).copy()
    if len(top) != 200:
        result.update({"status": "failed_count", "n": len(top), "seconds": time.time() - t0})
        return result

    # historical overlaps: compare where S7 has the same key
    s7_by = {
        triple_key(r.Head, r.Relation, r.Tail): float(pd.to_numeric(r.transe_l2, errors="coerce"))
        for r in s7.itertuples(index=False)
        if np.isfinite(pd.to_numeric(getattr(r, "transe_l2"), errors="coerce"))
    }
    top = top.reset_index(drop=True)
    t_sc = time.time()
    scored = score_candidates(arts, top[["Head", "Relation", "Tail"]]).reset_index(drop=True)
    score_s = time.time() - t_sc
    rows = []
    conflicts = []
    for i in range(len(top)):
        h, rel, t = str(top.loc[i, "Head"]), str(top.loc[i, "Relation"]), str(top.loc[i, "Tail"])
        key = triple_key(h, rel, t)
        eligible = bool(scored.loc[i, "eligible"])
        dist = scored.loc[i, "transe_l2"]
        hist = s7_by.get(key)
        if hist is not None and eligible and np.isfinite(dist):
            if abs(float(dist) - hist) > (GATE["atol"] + GATE["rtol"] * abs(hist)):
                conflicts.append({"key": key, "historical": hist, "supplementary": float(dist)})
        rank_v = top.loc[i, "_rank"]
        try:
            rank_i = int(rank_v) if np.isfinite(float(rank_v)) else i + 1
        except Exception:
            rank_i = i + 1
        rows.append(
            {
                "dataset": ds,
                "head": h,
                "relation": rel,
                "tail": t,
                "candidate_method": "OMNIA+",
                "candidate_rank": rank_i,
                "transe_distance": float(dist) if eligible and np.isfinite(dist) else None,
                "distance_norm": "L2",
                "eligible": eligible,
                "unsupported_reason": None if eligible else str(scored.loc[i, "unsupported_reason"]),
                "checkpoint_sha256": ckpt_hash,
                "config_fingerprint": meta.get("config_fingerprint"),
                "scoring_campaign": CAMPAIGN_ID,
                "threshold_reference": None,
                "historical_filtering_decision": None,
                "historical_s7_distance": hist,
                "source": "historical_s7" if hist is not None else "supplementary",
            }
        )

    if conflicts:
        (out_ds / "overlap_conflicts.json").write_text(json.dumps(conflicts, indent=2), encoding="utf-8")
        result.update({"status": "failed_overlap", "n_conflicts": len(conflicts), "seconds": time.time() - t0})
        (out_ds / "QUARANTINED").write_text("historical overlap mismatch\n", encoding="utf-8")
        return result

    # set threshold reference from import if fingerprint matched
    thr = None
    if man_path.exists():
        thr = (json.loads(man_path.read_text(encoding="utf-8")).get("structural_model") or {}).get("threshold")
    for row in rows:
        row["threshold_reference"] = thr

    scores_path = out_ds / "v1_top200_scores.jsonl"
    with scores_path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    scores_hash = sha256_file(scores_path)
    finite = sum(1 for r in rows if r["transe_distance"] is not None)
    manifest = {
        "dataset": ds,
        "campaign": CAMPAIGN_ID,
        "status": "pass",
        "n_rows": len(rows),
        "n_finite": finite,
        "n_historical_overlap": sum(1 for r in rows if r["historical_s7_distance"] is not None),
        "checkpoint_sha256": ckpt_hash,
        "scores_sha256": scores_hash,
        "device": device,
        "score_seconds": score_s,
        "gate": gate,
        "full_s7": full,
        "meta": meta,
    }
    (out_ds / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    result.update({"status": "pass", "manifest": manifest, "seconds": time.time() - t0})
    return result


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    # CPU is enough; use GPU if available for load speed
    print(f"device={device}", flush=True)
    summary = {"campaign": CAMPAIGN_ID, "device": device, "started": time.time(), "datasets": {}}
    # Predeclare gate before scoring outputs are trusted
    (OUT / "gate_preregistered.json").write_text(json.dumps(GATE, indent=2), encoding="utf-8")

    for ds in DATASETS:
        print(f"\n==== {ds} ====", flush=True)
        try:
            summary["datasets"][ds] = process_dataset(ds, device)
        except Exception as e:
            summary["datasets"][ds] = {"dataset": ds, "status": "error", "error": repr(e)}
            print("ERROR", ds, e, flush=True)
        st = summary["datasets"][ds].get("status")
        print(ds, st, f"{summary['datasets'][ds].get('seconds', 0):.1f}s", flush=True)

    summary["finished"] = time.time()
    summary["elapsed_s"] = summary["finished"] - summary["started"]
    passed = [d for d, r in summary["datasets"].items() if r.get("status") == "pass"]
    summary["passed"] = passed
    summary["failed"] = [d for d in DATASETS if d not in passed]
    (OUT / "campaign_summary.json").write_text(json.dumps(summary, indent=2, default=str), encoding="utf-8")
    print("\nPASS", passed)
    print("FAIL", summary["failed"])
    print(f"elapsed {summary['elapsed_s']:.1f}s")
    return 0 if passed else 2


if __name__ == "__main__":
    raise SystemExit(main())
