#!/usr/bin/env python3
"""Opt-in LOCAL reproduction of a campaign TransE checkpoint for live structural scoring.

The campaign checkpoints (cache/models/<ds>/transe_s42_d50_e40.pt) live on Panther and are
not on this machine. This script re-runs the *research* code path unchanged
(baseline/corrected_transe.train_and_score, pykeen TransE, dim 50, 40 epochs, seed 42,
lr 0.05, p_norm 1) on the verified local copy of the same training graph, exactly as
scripts/run_v3.py does for the scoring pool before L3 retrieval (= the V1 scoring pool),
with D_cal positives from data_adapters.data_roles.split_dev_roles.

It then reports agreement with the recorded run:
  * config_fingerprint equality (graph + hyper-parameters)
  * threshold / n_kept vs the recorded TransE stage
  * per-triple transe_l2 agreement on the recorded S7 scoring pool (Spearman, MAE, max |d|)

The result is labelled LOCAL_REPRODUCTION everywhere in the demo. It is NOT the Panther file.

Usage:  python scripts/reproduce_transe_checkpoint.py --dataset WD-singer
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from backend.app.icde import config as icfg  # noqa: E402
from backend.app.icde.research import research_imports  # noqa: E402


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def read_split(path: Path) -> pd.DataFrame:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.rstrip("\r")
        if not line.strip():
            continue
        p = line.split("\t")
        rows.append((p[0].strip(), p[1].strip(), p[2].strip()))
    return pd.DataFrame(rows, columns=["Head", "Relation", "Tail"]).drop_duplicates(["Head", "Relation", "Tail"]).reset_index(drop=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    ds = args.dataset
    mf = icfg.import_dir() / "datasets" / ds / "manifest.json"
    if not mf.exists():
        print(f"dataset not imported: {mf}", file=sys.stderr)
        return 2
    manifest = json.loads(mf.read_text(encoding="utf-8"))
    sm = manifest.get("structural_model") or {}
    if not sm.get("config_fingerprint"):
        print("no recorded TransE stage for this dataset; nothing to reproduce", file=sys.stderr)
        return 3

    R = research_imports()
    corrected = R["corrected_transe"]
    roles_mod = R["data_roles"]

    canon = icfg.CAMPAIGN / "manifests" / "canonical" / ds
    train = read_split(canon / "train.tsv")
    dev = read_split(canon / "valid.tsv")
    observed = set(zip(train.Head, train.Relation, train.Tail))
    roles = roles_mod.split_dev_roles(dev, seed=42)
    d_cal = roles["D_cal"]
    d_cal_pos = set(zip(d_cal["Head"], d_cal["Relation"], d_cal["Tail"])) if len(d_cal) else set()
    dev_pos = set(zip(dev.Head, dev.Relation, dev.Tail))

    run_dir = icfg.CAMPAIGN / "runs_full" / ds / "seed42"
    v1_pool = pd.read_csv(run_dir / "V1_matched" / "scoring_pool.csv", dtype={"Head": str, "Relation": str, "Tail": str}, keep_default_na=False)
    s7_pool_path = run_dir / "S7_adaptive" / "scoring_pool.csv"

    out_dir = icfg.checkpoint_dir(ds)
    out_dir.mkdir(parents=True, exist_ok=True)
    ckpt = out_dir / "transe_s42_d50_e40.pt"
    if ckpt.exists() and args.force:
        ckpt.unlink()

    t0 = time.time()
    scored, meta, arts = corrected.train_and_score(
        train,
        v1_pool[["Head", "Relation", "Tail"]],
        d_cal_pos or (dev_pos - observed),
        embedding_dim=50,
        epochs=40,
        seed=42,
        cache_path=str(ckpt),
    )
    elapsed = time.time() - t0
    thr_local = (meta.get("threshold") or {}).get("threshold")
    rec_thr = sm.get("threshold")
    rec_transe = (manifest.get("arms", {}).get("S7_adaptive") or {}).get("transe") or {}

    agreement = {}
    if s7_pool_path.exists():
        s7 = pd.read_csv(s7_pool_path, dtype={"Head": str, "Relation": str, "Tail": str}, keep_default_na=False)
        s7 = s7[pd.to_numeric(s7["transe_l2"], errors="coerce").notna()].reset_index(drop=True)
        local = corrected.score_candidates(arts, s7[["Head", "Relation", "Tail"]])
        a = pd.to_numeric(s7["transe_l2"], errors="coerce").to_numpy(float)
        b = local["transe_l2"].to_numpy(float)
        m = np.isfinite(a) & np.isfinite(b)
        ra = pd.Series(a[m]).rank().to_numpy()
        rb = pd.Series(b[m]).rank().to_numpy()
        spearman = float(np.corrcoef(ra, rb)[0, 1]) if m.sum() > 2 else None
        keep_rec = a[m] < float(rec_thr) if rec_thr is not None else None
        keep_loc = b[m] < float(thr_local) if thr_local is not None else None
        agreement = {
            "n_compared": int(m.sum()),
            "spearman_rho": spearman,
            "pearson_r": float(np.corrcoef(a[m], b[m])[0, 1]) if m.sum() > 2 else None,
            "mean_abs_diff": float(np.mean(np.abs(a[m] - b[m]))),
            "max_abs_diff": float(np.max(np.abs(a[m] - b[m]))),
            "keep_decision_agreement": float(np.mean(keep_rec == keep_loc)) if keep_rec is not None and keep_loc is not None else None,
            "reference": "recorded transe_l2 in runs_full/<ds>/seed42/S7_adaptive/scoring_pool.csv",
        }

    report = {
        "status": "LOCAL_REPRODUCTION",
        "dataset": ds,
        "checkpoint": str(ckpt),
        "checkpoint_sha256": sha256_file(ckpt),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "code": "baseline/corrected_transe.train_and_score (research repo, unmodified)",
        "device": meta.get("device"),
        "train_seconds_local": meta.get("train_seconds"),
        "wall_seconds": elapsed,
        "config_fingerprint_local": meta.get("config_fingerprint"),
        "config_fingerprint_recorded": sm.get("config_fingerprint"),
        "fingerprint_match": meta.get("config_fingerprint") == sm.get("config_fingerprint"),
        "threshold_local": thr_local,
        "threshold_recorded": rec_thr,
        "n_scored_local": meta.get("n_scored"),
        "n_kept_local": meta.get("n_kept"),
        "n_scored_recorded": rec_transe.get("n_scored"),
        "n_kept_recorded": rec_transe.get("n_kept"),
        "score_agreement_on_recorded_S7_pool": agreement,
        "note": "Same code, graph and hyper-parameters as the campaign; weights differ from the Panther "
        "checkpoint whenever GPU kernels / library versions differ. Agreement figures above are measured, "
        "not assumed.",
    }
    (out_dir / "reproduction_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
