#!/usr/bin/env python3
"""Freeze nested T1–T4 V1 cohort manifests for WD-singer and NELL23K (read campaign artifacts only)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pandas as pd

ROOT = Path(r"C:\Users\wailo\Desktop\omnia folders")
RESEARCH = ROOT / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201"
RUNS = RESEARCH / "runs_full"
CAMP = ROOT / "omnia-demo-icde-local" / "campaigns" / "icde_sequential_demo_20261208_000448"
CKPT = ROOT / "omnia-demo-icde-local" / "runtime_data" / "omnia_panther_ckpts_verified"
SUPP = ROOT / "omnia-demo-icde-local" / "runtime_data" / "icde_archive_v3" / "supplementary_structural"

DATASETS = ["WD-singer", "NELL23K"]
TIERS = {"T1": 40, "T2": 200, "T3": 500, "T4": 1000}
THRESHOLDS = {
    "WD-singer": 5.843656301498413,
    "NELL23K": 5.336637496948242,
}


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def triple_key(row) -> tuple[str, str, str]:
    return (str(row["Head"]), str(row["Relation"]), str(row["Tail"]))


def load_ordered_v1(ds: str) -> list[dict]:
    """Authoritative order: candidates.csv (top-200), then remaining scoring_pool by file order."""
    base = RUNS / ds / "seed42" / "V1_matched"
    cand = pd.read_csv(base / "candidates.csv")
    pool = pd.read_csv(base / "scoring_pool.csv")
    seen: set[tuple[str, str, str]] = set()
    ordered: list[dict] = []
    for _, row in cand.iterrows():
        k = triple_key(row)
        if k in seen:
            continue
        seen.add(k)
        ordered.append(
            {
                "h": k[0],
                "r": k[1],
                "t": k[2],
                "sources": str(row.get("sources", "")),
                "rule_id": None if pd.isna(row.get("rule_id")) else str(row.get("rule_id")),
                "rule_confidence": None if pd.isna(row.get("rule_confidence")) else float(row.get("rule_confidence")),
                "rule_support": None if pd.isna(row.get("rule_support")) else int(row.get("rule_support")),
                "rt_freq": None if pd.isna(row.get("rt_freq")) else int(row.get("rt_freq")),
                "has_l0": bool(row.get("has_l0")) if "has_l0" in row and not pd.isna(row.get("has_l0")) else None,
                "has_l1": bool(row.get("has_l1")) if "has_l1" in row and not pd.isna(row.get("has_l1")) else None,
                "has_l3": bool(row.get("has_l3")) if "has_l3" in row and not pd.isna(row.get("has_l3")) else None,
                "v1_rank": len(ordered) + 1,
                "from": "candidates_topB",
            }
        )
    for _, row in pool.iterrows():
        k = triple_key(row)
        if k in seen:
            continue
        seen.add(k)
        ordered.append(
            {
                "h": k[0],
                "r": k[1],
                "t": k[2],
                "sources": str(row.get("sources", "")),
                "rule_id": None if pd.isna(row.get("rule_id")) else str(row.get("rule_id")),
                "rule_confidence": None if pd.isna(row.get("rule_confidence")) else float(row.get("rule_confidence")),
                "rule_support": None if pd.isna(row.get("rule_support")) else int(row.get("rule_support")),
                "rt_freq": None if pd.isna(row.get("rt_freq")) else int(row.get("rt_freq")),
                "has_l0": None,
                "has_l1": None,
                "has_l3": None,
                "v1_rank": len(ordered) + 1,
                "from": "scoring_pool_extension",
            }
        )
    return ordered


def coverage(rows: list[dict]) -> dict:
    heads = {x["h"] for x in rows}
    tails = {x["t"] for x in rows}
    rels = {x["r"] for x in rows}
    return {
        "n": len(rows),
        "n_heads": len(heads),
        "n_tails": len(tails),
        "n_relations": len(rels),
        "n_endpoints": len(heads | tails),
    }


def main() -> None:
    CAMP.mkdir(parents=True, exist_ok=True)
    inventory = {"campaign_id": CAMP.name, "datasets": {}, "selection_policy": {
        "description": "Nested prefixes of V1_matched: first N from candidates.csv (top-B order), then scoring_pool file order. No outcome-based selection.",
        "tiers": TIERS,
    }}
    manifest = {"campaign_id": CAMP.name, "thresholds": THRESHOLDS, "datasets": {}}

    for ds in DATASETS:
        ordered = load_ordered_v1(ds)
        ckpt = CKPT / f"{ds}.pt"
        cand_path = RUNS / ds / "seed42" / "V1_matched" / "candidates.csv"
        pool_path = RUNS / ds / "seed42" / "V1_matched" / "scoring_pool.csv"
        supp = SUPP / ds / "v1_top200_scores.jsonl"
        inv = {
            "eligible_pool_size": len(ordered),
            "topB_size": min(200, len(ordered)),
            "candidates_sha256": sha256_file(cand_path),
            "scoring_pool_sha256": sha256_file(pool_path),
            "checkpoint_sha256": sha256_file(ckpt) if ckpt.exists() else None,
            "checkpoint_path": str(ckpt),
            "supplementary_top200_sha256": sha256_file(supp) if supp.exists() else None,
            "coverage_full_pool": coverage(ordered),
            "tier_coverage": {},
        }
        tiers_out = {}
        for tier, n in TIERS.items():
            if len(ordered) < n:
                rows = ordered[:]
                status = "UNDERFILLED"
            else:
                rows = ordered[:n]
                status = "OK"
            # nested prefix check
            if tier != "T1":
                prev_n = list(TIERS.values())[list(TIERS.keys()).index(tier) - 1]
                assert [tuple(x[k] for k in "hrt") for x in rows[:prev_n]] == [
                    tuple(x[k] for k in "hrt") for x in ordered[:prev_n]
                ]
            tiers_out[tier] = {
                "n_requested": n,
                "n_actual": len(rows),
                "status": status,
                "ids": [{"h": x["h"], "r": x["r"], "t": x["t"], "v1_rank": x["v1_rank"], "from": x["from"]} for x in rows],
                "coverage": coverage(rows),
            }
            inv["tier_coverage"][tier] = {**coverage(rows), "status": status}
        # write per-dataset ordered pool
        ds_dir = CAMP / ds
        ds_dir.mkdir(parents=True, exist_ok=True)
        (ds_dir / "v1_ordered_pool.jsonl").write_text(
            "\n".join(json.dumps(x, ensure_ascii=False) for x in ordered) + "\n",
            encoding="utf-8",
        )
        inventory["datasets"][ds] = inv
        manifest["datasets"][ds] = {
            "tau": THRESHOLDS[ds],
            "threshold_policy": "paper_grid",
            "tiers": {t: {k: v[k] for k in ("n_requested", "n_actual", "status", "ids", "coverage")} for t, v in tiers_out.items()},
        }
        print(ds, "pool", len(ordered), {t: tiers_out[t]["n_actual"] for t in TIERS})

    (CAMP / "cohort_inventory.json").write_text(json.dumps(inventory, indent=2), encoding="utf-8")
    (CAMP / "cohort_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    protocol = {
        "campaign_id": CAMP.name,
        "parent_archive_id": "5bf6dd828646c1f5",
        "source_campaign": "demo_readiness_20261201",
        "seed": 42,
        "score_norm": "L2",
        "keep_rule": "eligible AND finite AND d < tau",
        "thresholds": THRESHOLDS,
        "model_semantic": "mistral:latest",
        "no_retrain": True,
    }
    (CAMP / "protocol.json").write_text(json.dumps(protocol, indent=2), encoding="utf-8")
    print("Wrote", CAMP / "cohort_manifest.json")


if __name__ == "__main__":
    main()
