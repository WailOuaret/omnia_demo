"""Final audit (2026-12-08): verify Structural Filtering for the demo cohort (diverse_regions_v1).

For WD-singer and NELL23K:
  1. the threshold tau is the same in every record (protocol, filter.json, sequential calibration, HPC S7 result);
  2. the paper_grid calibration is arithmetically reproduced (grid = median +/- 0.5, mean +/- 0.5; tau = argmax F1);
  3. every stored distance is recomputed independently with numpy from the verified checkpoint: d = ||e_h + r - e_t||_2;
  4. every stored decision obeys the keep rule (finite AND d < tau);
  5. what the archive API serves (in-process Archive) equals the stored row (distance, tau, decision).
Also reports the checkpoint's training norm (p_norm) next to the scoring norm, the calibration label provenance and
the rows whose distance is within 1e-3 of tau (where a 3-decimal display could look equal).
Usage: python scripts/final_audit_threshold.py --out <dir>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
RESEARCH = ROOT.parent / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201" / "runs_full"
CAMP = ROOT / "campaigns" / "icde_diverse_regions_v1_20261208_014047"
SEQ = ROOT / "campaigns" / "icde_sequential_demo_20261208_000448"
RT = ROOT / "runtime_data" / "icde_archive_v3" / "diverse_regions_demo"
CKPT = ROOT / "runtime_data" / "omnia_panther_ckpts_verified"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def f1(scores, y, thr):
    pred = scores < thr
    tp = int((pred & (y == 1)).sum()); fp = int((pred & (y == 0)).sum()); fn = int((~pred & (y == 1)).sum())
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    return 2 * p * r / (p + r) if p + r else 0.0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    out = Path(ap.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)
    import torch
    from backend.app.icde_archive import paths  # noqa: E402
    from backend.app.icde_archive.store import Archive  # noqa: E402

    arch = Archive(paths.ARCHIVE_DIR, paths.IMPORT_DIR)
    protocol = json.loads((CAMP / "protocol.json").read_text(encoding="utf-8"))
    sums = {ln.split()[-1]: ln.split()[0] for ln in (CKPT / "SHA256SUMS.txt").read_text(encoding="utf-16" if (CKPT / "SHA256SUMS.txt").read_bytes()[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8").splitlines() if ln.strip()}
    report = {"keep_rule": protocol.get("keep_rule"), "score_norm": protocol.get("score_norm"), "datasets": {}}
    for ds in ("WD-singer", "NELL23K"):
        r = {}
        # 1) tau in every record
        s7 = json.loads((RESEARCH / ds / "seed42" / "S7_adaptive" / "result.json").read_text(encoding="utf-8"))["transe"]
        cal = s7["threshold"]
        filt = json.loads((RT / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
        seqcal = json.loads((SEQ / ds / "calibration" / "threshold.json").read_text(encoding="utf-8"))
        taus = {"protocol.json": protocol["thresholds"][ds], "runtime filter.json": filt["tau"], "sequential calibration/threshold.json": seqcal["tau"], "HPC S7_adaptive result.json": cal["threshold"]}
        tau = float(protocol["thresholds"][ds])
        r["tau_sources"] = taus
        r["tau_all_equal"] = len({float(v) for v in taus.values()}) == 1
        r["policy"] = filt.get("policy")
        # 2) calibration arithmetic
        mean, median = float(cal["mean"]), float(cal["median"])
        grid = [median - 0.5, median + 0.5, mean - 0.5, mean + 0.5]
        stored = [float(g["threshold"]) for g in cal["grid"]]
        best = max(cal["grid"], key=lambda g: g["f1"])
        r["calibration"] = {
            "policy": cal.get("policy"),
            "n_pos": cal.get("n_pos"), "n_neg": cal.get("n_neg"),
            "label_provenance": dict(Counter(cal.get("label_provenance") or [])),
            "mean": mean, "median": median,
            "grid": cal["grid"],
            "grid_reproduced": all(abs(a - b) < 1e-9 for a, b in zip(grid, stored)),
            "tau_is_argmax_f1": abs(float(best["threshold"]) - tau) < 1e-9,
            "best_f1": best["f1"],
            "source": str((RESEARCH / ds / "seed42" / "S7_adaptive" / "result.json").relative_to(ROOT.parent)),
            "note": "F1 on 'scores < thr' with validation positives vs constructed negatives (labelled CONSTRUCTED_NEGATIVE); the per-triple calibration scores are not stored, so F1 values are quoted from the record, the grid and the argmax are re-derived.",
        }
        # 3) independent recomputation from the verified checkpoint
        ck = CKPT / f"{ds}.pt"
        blob = torch.load(ck, map_location="cpu", weights_only=False)
        sd = blob["model"].state_dict()
        E = sd["entity_representations.0._embeddings.weight"].numpy().astype(np.float64)
        R = sd["relation_representations.0._embeddings.weight"].numpy().astype(np.float64)
        e2i, r2i = blob["entity_to_id"], blob["relation_to_id"]
        r["checkpoint"] = {
            "file": str(ck.relative_to(ROOT)), "sha256": sha(ck), "sha256_listed": sums.get(ds), "sha256_matches_list": sums.get(ds) == sha(ck),
            "class": type(blob["model"]).__name__, "embedding_dim": blob.get("embedding_dim"), "epochs": blob.get("epochs"), "lr": blob.get("lr"), "seed": blob.get("seed"),
            "training_p_norm": blob.get("p_norm"), "scoring_norm": "L2",
            "config_fingerprint": blob.get("config_fingerprint"), "hpc_config_fingerprint": s7.get("config_fingerprint"),
            "fingerprint_matches_calibration_run": blob.get("config_fingerprint") == s7.get("config_fingerprint"),
        }
        rows = [json.loads(x) for x in (RT / ds / "cohort.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
        diffs, dec_bad, near, missing, nonfinite = [], [], [], 0, 0
        for row in rows:
            h, rel, t, d = row["head"], row["relation"], row["tail"], row.get("transe_l2")
            if d is None or not math.isfinite(float(d)):
                nonfinite += 1
                continue
            d = float(d)
            if h in e2i and rel in r2i and t in e2i:
                dn = float(np.linalg.norm(E[e2i[h]] + R[r2i[rel]] - E[e2i[t]], ord=2))
                diffs.append(abs(dn - d))
            else:
                missing += 1
            expect = "retained" if d < tau else "filtered_out"
            if row.get("decision") != expect:
                dec_bad.append({"key": row["key"], "d": d, "decision": row.get("decision")})
            if abs(d - tau) < 1e-3:
                near.append({"key": row["key"], "d": d, "tau": tau, "decision": row.get("decision")})
        dd = np.array(diffs) if diffs else np.array([np.nan])
        r["cohort"] = {
            "rows": len(rows), "decisions": dict(Counter(x.get("decision") for x in rows)),
            "recomputed": len(diffs), "ids_missing_in_checkpoint": missing, "nonfinite_or_missing_distance": nonfinite,
            "max_abs_diff_recomputed_vs_stored": float(np.nanmax(dd)), "mean_abs_diff": float(np.nanmean(dd)),
            "recomputation_agrees_1e-4": bool(np.nanmax(dd) < 1e-4),
            "decision_rule_violations": dec_bad[:20], "n_decision_rule_violations": len(dec_bad),
            "rows_within_1e-3_of_tau": near,
            "distance_min_max": [min(float(x["transe_l2"]) for x in rows), max(float(x["transe_l2"]) for x in rows)],
        }
        # 5) what the API serves
        ents = sorted({x["head"] for x in rows} | {x["tail"] for x in rows})
        page = arch.candidates(ds, ents, "either", None, "diverse_regions_v1", "V1", 0, 100000)
        by_key = {x["key"]: x for x in rows}
        mism = []
        for sr in page["rows"]:
            src = by_key.get(sr["key"])
            st = sr.get("structural") or {}
            if src is None:
                mism.append({"key": sr["key"], "why": "served row not in cohort"})
                continue
            if st.get("filtering_decision") != src["decision"]:
                mism.append({"key": sr["key"], "why": "decision", "served": st.get("filtering_decision"), "stored": src["decision"]})
            if st.get("transe_l2") is not None and abs(float(st["transe_l2"]) - float(src["transe_l2"])) > 1e-9:
                mism.append({"key": sr["key"], "why": "distance", "served": st.get("transe_l2"), "stored": src["transe_l2"]})
            if st.get("threshold") is not None and abs(float(st["threshold"]) - tau) > 1e-9:
                mism.append({"key": sr["key"], "why": "threshold", "served": st.get("threshold")})
        r["api"] = {"served_rows": len(page["rows"]), "total": page["total"], "counts": page["counts"], "mismatches": mism[:20], "n_mismatches": len(mism),
                    "example_structural_fields": sorted((page["rows"][0].get("structural") or {}).keys()) if page["rows"] else []}
        r["status"] = "PASS" if (r["tau_all_equal"] and r["calibration"]["grid_reproduced"] and r["calibration"]["tau_is_argmax_f1"] and r["cohort"]["recomputation_agrees_1e-4"]
                                 and not dec_bad and not mism and len(page["rows"]) == len(rows)) else "FAIL"
        report["datasets"][ds] = r
        print(ds, r["status"], "tau", tau, "recomputed", len(diffs), "maxdiff", r["cohort"]["max_abs_diff_recomputed_vs_stored"], "rule violations", len(dec_bad),
              "api mism", len(mism), "served", len(page["rows"]), "near tau", len(near), "p_norm", blob.get("p_norm"), "fp match", r["checkpoint"]["fingerprint_matches_calibration_run"],
              "labels", r["calibration"]["label_provenance"], "f1", r["calibration"]["best_f1"])
    (out / "threshold_verification.json").write_text(json.dumps(report, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
