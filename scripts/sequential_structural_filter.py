#!/usr/bin/env python3
"""Apply frozen paper_grid thresholds to sequential cohort tiers using Option C distances."""
from __future__ import annotations

import json
from pathlib import Path

CAMP = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local\campaigns\icde_sequential_demo_20261208_000448")
SUPP = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local\runtime_data\icde_archive_v3\supplementary_structural")
THRESHOLDS = {
    "WD-singer": 5.843656301498413,
    "NELL23K": 5.336637496948242,
}


def load_supp(ds: str) -> dict[tuple[str, str, str], dict]:
    path = SUPP / ds / "v1_top200_scores.jsonl"
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        o = json.loads(line)
        k = (str(o["head"]), str(o["relation"]), str(o["tail"]))
        out[k] = o
    return out


def filter_tier(ds: str, tier: str, ids: list[dict], scores: dict) -> dict:
    tau = THRESHOLDS[ds]
    before, retained, filtered_out, unscored = [], [], [], []
    for item in ids:
        k = (item["h"], item["r"], item["t"])
        row = {
            "h": item["h"],
            "r": item["r"],
            "t": item["t"],
            "v1_rank": item.get("v1_rank"),
            "tau": tau,
        }
        before.append(row)
        s = scores.get(k)
        if s is None:
            unscored.append({**row, "decision": "unscored", "reason": "missing_distance"})
            continue
        d = float(s["transe_distance"])
        eligible = bool(s.get("eligible", True))
        row.update(
            {
                "transe_l2": d,
                "eligible": eligible,
                "distance_source": s.get("source"),
                "scoring_campaign": s.get("scoring_campaign"),
            }
        )
        if not eligible:
            unscored.append({**row, "decision": "ineligible", "reason": s.get("unsupported_reason") or "ineligible"})
        elif d < tau:
            retained.append({**row, "decision": "retained"})
        else:
            filtered_out.append({**row, "decision": "filtered_out", "reason": "d_ge_tau"})
    n, r, f, u = len(before), len(retained), len(filtered_out), len(unscored)
    assert n == r + f + u, (n, r, f, u)
    return {
        "dataset": ds,
        "tier": tier,
        "tau": tau,
        "policy": "paper_grid",
        "keep_rule": "eligible AND finite AND d < tau",
        "counts": {"input": n, "retained": r, "filtered_out": f, "unscored_or_ineligible": u},
        "before": before,
        "retained": retained,
        "filtered_out": filtered_out,
        "unscored": unscored,
    }


def main() -> None:
    man = json.loads((CAMP / "cohort_manifest.json").read_text(encoding="utf-8"))
    summary = {}
    for ds, block in man["datasets"].items():
        scores = load_supp(ds)
        print(ds, "supplementary scores", len(scores))
        out_dir = CAMP / ds / "structural"
        out_dir.mkdir(parents=True, exist_ok=True)
        cal = {
            "dataset": ds,
            "tau": THRESHOLDS[ds],
            "policy": "paper_grid",
            "source": "S7_adaptive result.json / archive_manifest threshold_policy=paper_grid",
            "comparator": "d < tau",
        }
        (CAMP / ds / "calibration").mkdir(parents=True, exist_ok=True)
        (CAMP / ds / "calibration" / "threshold.json").write_text(json.dumps(cal, indent=2), encoding="utf-8")
        ds_sum = {}
        for tier, tblock in block["tiers"].items():
            # T3/T4 may lack scores beyond 200 — mark unscored until GPU scoring
            result = filter_tier(ds, tier, tblock["ids"], scores)
            path = out_dir / f"{tier}_filter.json"
            path.write_text(json.dumps(result, indent=2), encoding="utf-8")
            # also write jsonl partitions for T1 convenience
            if tier == "T1":
                for name in ("retained", "filtered_out", "unscored"):
                    lines = "\n".join(json.dumps(x) for x in result[name])
                    (out_dir / f"T1_{name}.jsonl").write_text(lines + ("\n" if lines else ""), encoding="utf-8")
            ds_sum[tier] = result["counts"]
            print(f"  {tier}: {result['counts']}")
        summary[ds] = ds_sum
    (CAMP / "structural_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
