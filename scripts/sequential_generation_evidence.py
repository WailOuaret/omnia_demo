#!/usr/bin/env python3
"""Reconstruct RT cluster memberships and collect A0/RULE/V1 evidence for sequential cohorts."""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import pandas as pd

ROOT = Path(r"C:\Users\wailo\Desktop\omnia folders")
CAMP = ROOT / "omnia-demo-icde-local" / "campaigns" / "icde_sequential_demo_20261208_000448"
RUNS = ROOT / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201" / "runs_full"
CANON = ROOT / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201" / "manifests" / "canonical"
DATASETS = ["WD-singer", "NELL23K"]


def load_train(ds: str) -> pd.DataFrame:
    p = CANON / ds / "train.tsv"
    df = pd.read_csv(p, sep="\t", header=None, names=["Head", "Relation", "Tail"], dtype=str)
    return df.drop_duplicates()


def build_rt_clusters(train: pd.DataFrame) -> dict[tuple[str, str], list[str]]:
    """Original OMNIA: heads sharing (relation,tail), size>=2."""
    groups: dict[tuple[str, str], list[str]] = defaultdict(list)
    for _, row in train.iterrows():
        groups[(row["Relation"], row["Tail"])].append(row["Head"])
    out = {}
    for k, heads in groups.items():
        uniq = sorted(set(heads))
        if len(uniq) >= 2:
            out[k] = uniq
    return out


def load_arm(ds: str, arm: str) -> set[tuple[str, str, str]]:
    p = RUNS / ds / "seed42" / arm / "candidates.csv"
    df = pd.read_csv(p)
    return {(str(r.Head), str(r.Relation), str(r.Tail)) for r in df.itertuples()}


def main() -> None:
    man = json.loads((CAMP / "cohort_manifest.json").read_text(encoding="utf-8"))
    for ds in DATASETS:
        print("generation evidence", ds)
        train = load_train(ds)
        clusters = build_rt_clusters(train)
        a0 = load_arm(ds, "A0_cluster")
        rules = load_arm(ds, "RULE_only")
        v1 = load_arm(ds, "V1_matched")
        # Observed facts for exclusion checks
        observed = {(r.Head, r.Relation, r.Tail) for r in train.itertuples()}
        gen_dir = CAMP / ds / "generation"
        gen_dir.mkdir(parents=True, exist_ok=True)
        # Persist compact cluster index for cohort endpoints
        endpoints = set()
        for tier, tb in man["datasets"][ds]["tiers"].items():
            for it in tb["ids"]:
                endpoints.add(it["h"])
                endpoints.add(it["t"])
        relevant = []
        for (rel, tail), heads in clusters.items():
            if any(h in endpoints for h in heads) or tail in endpoints:
                relevant.append({"relation": rel, "tail": tail, "heads": heads, "size": len(heads)})
        (gen_dir / "cluster_memberships_relevant.json").write_text(
            json.dumps({"n_clusters_full": len(clusters), "n_relevant": len(relevant), "clusters": relevant}, indent=2),
            encoding="utf-8",
        )
        # Cohort provenance for T1–T4
        for tier, tb in man["datasets"][ds]["tiers"].items():
            rows = []
            for it in tb["ids"]:
                k = (it["h"], it["r"], it["t"])
                # cluster key for this candidate's (r,t)
                ck = (it["r"], it["t"])
                members = clusters.get(ck, [])
                rows.append(
                    {
                        **it,
                        "in_a0_topB": k in a0,
                        "in_rule_topB": k in rules,
                        "in_v1_topB": k in v1,
                        "in_observed": k in observed,
                        "cluster_size_for_rt": len(members),
                        "cluster_heads_sample": members[:12],
                    }
                )
            # overlap accounting at this budget
            keys = [(x["h"], x["r"], x["t"]) for x in tb["ids"]]
            only_cluster = sum(1 for k in keys if k in a0 and k not in rules)
            only_rule = sum(1 for k in keys if k in rules and k not in a0)
            both = sum(1 for k in keys if k in a0 and k in rules)
            # Note: truncated top-B identity ≠ full-pool provenance
            summary = {
                "tier": tier,
                "n": len(keys),
                "in_a0_topB": sum(1 for k in keys if k in a0),
                "in_rule_topB": sum(1 for k in keys if k in rules),
                "overlap_a0_and_rule_topB": both,
                "a0_only_topB": only_cluster,
                "rule_only_topB": only_rule,
                "note": "Top-B membership is not exclusive generation provenance; full-pool may differ.",
            }
            (gen_dir / f"{tier}_provenance.jsonl").write_text(
                "\n".join(json.dumps(x) for x in rows) + "\n", encoding="utf-8"
            )
            (gen_dir / f"{tier}_overlap.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
            print(f"  {tier}", summary)
        meta = {
            "n_train_triples": int(len(train)),
            "n_clusters_size_ge2": len(clusters),
            "a0_topB": len(a0),
            "rule_topB": len(rules),
            "v1_topB": len(v1),
        }
        (gen_dir / "summary.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
