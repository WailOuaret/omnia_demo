#!/usr/bin/env python3
"""Score V1 pool triples missing Option C distances using frozen TransE checkpoints (no retrain)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pandas as pd
import torch

ROOT = Path(r"C:\Users\wailo\Desktop\omnia folders")
CAMP = ROOT / "omnia-demo-icde-local" / "campaigns" / "icde_sequential_demo_20261208_000448"
CKPT_DIR = ROOT / "omnia-demo-icde-local" / "runtime_data" / "omnia_panther_ckpts_verified"
SUPP = ROOT / "omnia-demo-icde-local" / "runtime_data" / "icde_archive_v3" / "supplementary_structural"
BASELINE = ROOT / "omnia-research" / "omnia-plus-feedback-next" / "baseline"
sys.path.insert(0, str(BASELINE))
from corrected_transe import TransEArtifacts, score_candidates  # noqa: E402

THRESHOLDS = {"WD-singer": 5.843656301498413, "NELL23K": 5.336637496948242}


def load_ckpt(ds: str) -> TransEArtifacts:
    path = CKPT_DIR / f"{ds}.pt"
    blob = torch.load(path, map_location="cpu", weights_only=False)
    arts = TransEArtifacts(
        model=blob["model"],
        entity_to_id=blob["entity_to_id"],
        relation_to_id=blob["relation_to_id"],
        device="cpu",
        train_seconds=float(blob.get("train_seconds", 0.0)),
        peak_vram_mb=float(blob.get("peak_vram_mb", 0.0)),
        config_fingerprint=str(blob.get("config_fingerprint", "")),
    )
    if torch.cuda.is_available():
        arts.model = arts.model.to("cuda")
        arts.device = "cuda"
    return arts


def load_supp(ds: str) -> dict[tuple[str, str, str], float]:
    out = {}
    for line in (SUPP / ds / "v1_top200_scores.jsonl").read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        o = json.loads(line)
        out[(o["head"], o["relation"], o["tail"])] = float(o["transe_distance"])
    return out


def main() -> None:
    man = json.loads((CAMP / "cohort_manifest.json").read_text(encoding="utf-8"))
    for ds in ("WD-singer", "NELL23K"):
        print("scoring", ds)
        arts = load_ckpt(ds)
        known = load_supp(ds)
        # Score all T4 ids; reuse known
        ids = man["datasets"][ds]["tiers"]["T4"]["ids"]
        need = [x for x in ids if (x["h"], x["r"], x["t"]) not in known]
        print("  known", len(known), "need", len(need), "device", arts.device)
        new_scores = {}
        if need:
            df = pd.DataFrame([{"Head": x["h"], "Relation": x["r"], "Tail": x["t"]} for x in need])
            scored = score_candidates(arts, df)
            for _, row in scored.iterrows():
                k = (str(row.Head), str(row.Relation), str(row.Tail))
                if bool(row.eligible) and pd.notna(row.transe_l2):
                    new_scores[k] = float(row.transe_l2)
        # merge score map
        all_scores = dict(known)
        all_scores.update(new_scores)
        out_dir = CAMP / ds / "structural"
        out_dir.mkdir(parents=True, exist_ok=True)
        lines = []
        for x in ids:
            k = (x["h"], x["r"], x["t"])
            d = all_scores.get(k)
            lines.append(
                json.dumps(
                    {
                        "h": x["h"],
                        "r": x["r"],
                        "t": x["t"],
                        "v1_rank": x["v1_rank"],
                        "transe_l2": d,
                        "source": "option_c" if k in known else ("new_checkpoint" if d is not None else None),
                    }
                )
            )
        (out_dir / "T4_all_scores.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8")
        # rewrite filters for T3/T4 with new scores
        tau = THRESHOLDS[ds]
        for tier in ("T3", "T4"):
            tier_ids = man["datasets"][ds]["tiers"][tier]["ids"]
            before, retained, filtered_out, unscored = [], [], [], []
            for item in tier_ids:
                k = (item["h"], item["r"], item["t"])
                row = {"h": item["h"], "r": item["r"], "t": item["t"], "v1_rank": item.get("v1_rank"), "tau": tau}
                before.append(row)
                d = all_scores.get(k)
                if d is None:
                    unscored.append({**row, "decision": "unscored", "reason": "missing_distance"})
                    continue
                row["transe_l2"] = d
                row["eligible"] = True
                if d < tau:
                    retained.append({**row, "decision": "retained"})
                else:
                    filtered_out.append({**row, "decision": "filtered_out", "reason": "d_ge_tau"})
            result = {
                "dataset": ds,
                "tier": tier,
                "tau": tau,
                "policy": "paper_grid",
                "keep_rule": "eligible AND finite AND d < tau",
                "counts": {
                    "input": len(before),
                    "retained": len(retained),
                    "filtered_out": len(filtered_out),
                    "unscored_or_ineligible": len(unscored),
                },
                "before": before,
                "retained": retained,
                "filtered_out": filtered_out,
                "unscored": unscored,
            }
            assert result["counts"]["input"] == sum(result["counts"][k] for k in ("retained", "filtered_out", "unscored_or_ineligible"))
            (out_dir / f"{tier}_filter.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
            print(f"  {tier}", result["counts"], "new_scores", len(new_scores))


if __name__ == "__main__":
    main()
