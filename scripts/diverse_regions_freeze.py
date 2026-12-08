#!/usr/bin/env python3
"""Freeze diverse_regions_v1 preparation for WD-singer and NELL23K.

Seed policy is frozen BEFORE any semantic outcomes are inspected.
Universe = enumerable A0 scoring_pool ∪ full RULE_only (complete available C∪R proxy),
with provenance classes cluster_only / rule_only / both from set membership
(R∖V1_pool ≡ R∖C per D_SERIES_PROVENANCE_REPORT).
"""
from __future__ import annotations

import csv
import hashlib
import json
import random
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(r"C:\Users\wailo\Desktop\omnia folders")
RUNS = (
    ROOT
    / "omnia-research"
    / "omnia-plus-feedback-next"
    / "campaigns"
    / "demo_readiness_20261201"
    / "runs_full"
)
CKPT = ROOT / "omnia-demo-icde-local" / "runtime_data" / "omnia_panther_ckpts_verified"
OUT_ROOT = ROOT / "omnia-demo-icde-local" / "campaigns"

DATASETS = ["WD-singer", "NELL23K"]
THRESHOLDS = {
    "WD-singer": 5.843656301498413,
    "NELL23K": 5.336637496948242,
}

# Frozen before inspecting new semantic outcomes
REGION_PREP_SEED = 20261208
GENERATION_SEED = 42
N_REGIONS = 30
TARGET_UNIQUE = 2000
PER_REGION_MIN = 30
PER_REGION_MAX = 100
NELL_ATDATE_CAP_FRAC = 0.15  # suppress atdate domination


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_csv(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def hrt(row: dict) -> tuple[str, str, str]:
    return (
        str(row.get("Head") or row.get("head")),
        str(row.get("Relation") or row.get("relation")),
        str(row.get("Tail") or row.get("tail")),
    )


def classify_sources(sources: str) -> str:
    s = str(sources or "")
    has_l0 = "L0" in s or "omnia" in s.lower() or "cluster" in s.lower()
    has_l1 = "L1" in s or "rule" in s.lower()
    if has_l0 and has_l1:
        return "both"
    if has_l1:
        return "rule_only"
    if has_l0:
        return "cluster_only"
    return "unknown"


def build_universe(ds: str) -> dict[tuple[str, str, str], dict]:
    a0 = load_csv(RUNS / ds / "seed42" / "A0_cluster" / "scoring_pool.csv")
    rule = load_csv(RUNS / ds / "seed42" / "RULE_only" / "scoring_pool.csv")
    v1 = load_csv(RUNS / ds / "seed42" / "V1_matched" / "scoring_pool.csv")
    v1_keys = {hrt(r) for r in v1}
    a0_keys = {hrt(r) for r in a0}
    universe: dict[tuple[str, str, str], dict] = {}

    for row in a0:
        k = hrt(row)
        universe[k] = {
            "h": k[0],
            "r": k[1],
            "t": k[2],
            "sources": str(row.get("sources") or "L0_omnia"),
            "rule_id": row.get("rule_id") or None,
            "rule_confidence": row.get("rule_confidence"),
            "rule_support": row.get("rule_support"),
            "rank_score": row.get("rank_score"),
            "provenance_class": "cluster_only",
            "in_a0_pool": True,
            "in_rule_pool": False,
            "in_v1_pool": k in v1_keys,
            "origin": "A0_pool",
        }

    for row in rule:
        k = hrt(row)
        in_v1 = k in v1_keys
        in_a0 = k in a0_keys
        # Exact R∖C ≡ not in V1 pool (verified in provenance report)
        if not in_v1:
            pclass = "rule_only"
        elif in_a0 or in_v1:
            pclass = "both"
        else:
            pclass = "rule_only"
        # If present in V1 with both tag, trust both
        if in_v1:
            pclass = "both"
        prev = universe.get(k)
        if prev is None:
            universe[k] = {
                "h": k[0],
                "r": k[1],
                "t": k[2],
                "sources": str(row.get("sources") or "L1_rule"),
                "rule_id": row.get("rule_id") or None,
                "rule_confidence": row.get("rule_confidence"),
                "rule_support": row.get("rule_support"),
                "rank_score": row.get("rank_score"),
                "provenance_class": pclass,
                "in_a0_pool": in_a0,
                "in_rule_pool": True,
                "in_v1_pool": in_v1,
                "origin": "RULE_only",
            }
        else:
            prev["in_rule_pool"] = True
            prev["provenance_class"] = "both"
            prev["sources"] = "L0_omnia|L1_rule"
            prev["rule_id"] = row.get("rule_id") or prev.get("rule_id")
            prev["rule_confidence"] = row.get("rule_confidence") or prev.get("rule_confidence")
            prev["rule_support"] = row.get("rule_support") or prev.get("rule_support")
            prev["origin"] = "A0∩RULE"

    # Align V1 both tags onto universe when present
    for row in v1:
        k = hrt(row)
        src = str(row.get("sources") or "")
        cls = classify_sources(src)
        if k in universe:
            if cls == "both":
                universe[k]["provenance_class"] = "both"
                universe[k]["sources"] = src
            universe[k]["in_v1_pool"] = True
        elif cls == "both":
            # rare: both in V1 but missing from A0 dump — keep
            universe[k] = {
                "h": k[0],
                "r": k[1],
                "t": k[2],
                "sources": src,
                "rule_id": row.get("rule_id") or None,
                "rule_confidence": row.get("rule_confidence"),
                "rule_support": row.get("rule_support"),
                "rank_score": row.get("rank_score"),
                "provenance_class": "both",
                "in_a0_pool": False,
                "in_rule_pool": True,
                "in_v1_pool": True,
                "origin": "V1_both",
            }
    return universe


def is_atdate(rel: str) -> bool:
    return "atdate" in rel.lower()


def select_prepared(ds: str, universe: dict, rng: random.Random) -> list[dict]:
    by_class: dict[str, list] = defaultdict(list)
    for rec in universe.values():
        by_class[rec["provenance_class"]].append(rec)

    rule_only = list(by_class["rule_only"])
    both = list(by_class["both"])
    cluster = list(by_class["cluster_only"])
    rng.shuffle(rule_only)
    rng.shuffle(both)
    rng.shuffle(cluster)

    selected: dict[tuple[str, str, str], dict] = {}

    def add(rec: dict) -> None:
        k = (rec["h"], rec["r"], rec["t"])
        if k not in selected:
            selected[k] = rec

    # Quotas: always keep all R∖C; reserve Both + cluster_only for diversity
    # WD: 1058 rule_only + ~500 both + ~442 cluster; NELL: 142 + 133 + fill cluster
    both_quota = min(len(both), 500 if ds == "WD-singer" else len(both))
    for rec in rule_only:
        add(rec)
    for rec in both[:both_quota]:
        add(rec)

    # Fill with cluster_only, suppressing NELL atdate domination
    atdate_budget = int(TARGET_UNIQUE * NELL_ATDATE_CAP_FRAC) if ds == "NELL23K" else TARGET_UNIQUE
    atdate_n = sum(1 for r in selected.values() if is_atdate(r["r"]))
    for rec in cluster:
        if len(selected) >= TARGET_UNIQUE:
            break
        if ds == "NELL23K" and is_atdate(rec["r"]):
            if atdate_n >= atdate_budget:
                continue
            atdate_n += 1
        add(rec)

    # Remaining Both if still under target
    if len(selected) < TARGET_UNIQUE:
        for rec in both[both_quota:]:
            if len(selected) >= TARGET_UNIQUE:
                break
            add(rec)

    # If still short, allow remaining cluster (including atdate)
    if len(selected) < TARGET_UNIQUE:
        for rec in cluster:
            if len(selected) >= TARGET_UNIQUE:
                break
            add(rec)

    rows = list(selected.values())
    # Stable order: provenance priority then lexical
    pri = {"rule_only": 0, "both": 1, "cluster_only": 2, "unknown": 3}
    rows.sort(key=lambda r: (pri.get(r["provenance_class"], 9), r["r"], r["h"], r["t"]))
    for i, r in enumerate(rows, 1):
        r["prep_rank"] = i
    return rows


def build_regions(ds: str, prepared: list[dict], rng: random.Random) -> list[dict]:
    """Entity-seeded regions with provenance quotas and 30–100 candidates where available."""
    by_entity: dict[str, list] = defaultdict(list)
    for rec in prepared:
        by_entity[rec["h"]].append(rec)
        if rec["t"] != rec["h"]:
            by_entity[rec["t"]].append(rec)

    # Score entities: prefer those covering rule_only + diversity
    scored = []
    for ent, recs in by_entity.items():
        classes = Counter(r["provenance_class"] for r in recs)
        rels = {r["r"] for r in recs}
        atdate_frac = sum(1 for r in recs if is_atdate(r["r"])) / max(len(recs), 1)
        score = (
            100 * classes.get("rule_only", 0)
            + 40 * classes.get("both", 0)
            + 5 * len(rels)
            + min(len(recs), PER_REGION_MAX)
            - (50 * atdate_frac if ds == "NELL23K" else 0)
        )
        scored.append((score, ent, recs, classes))
    scored.sort(key=lambda x: (-x[0], x[1]))

    regions = []
    used_ents = set()
    covered: set[tuple[str, str, str]] = set()

    for score, ent, recs, classes in scored:
        if len(regions) >= N_REGIONS:
            break
        if ent in used_ents:
            continue
        # Prefer unused rule_only coverage
        uniq = {}
        for r in recs:
            k = (r["h"], r["r"], r["t"])
            uniq[k] = r
        pool = list(uniq.values())
        # Soft quota: take rule_only first, then both, then cluster
        ordered = sorted(
            pool,
            key=lambda r: (
                0 if r["provenance_class"] == "rule_only" else 1 if r["provenance_class"] == "both" else 2,
                0 if (r["h"], r["r"], r["t"]) not in covered else 1,
                r["r"],
                r["h"],
                r["t"],
            ),
        )
        # Cap atdate share inside NELL regions
        chosen = []
        atdate_n = 0
        atdate_cap = max(3, int(PER_REGION_MAX * NELL_ATDATE_CAP_FRAC)) if ds == "NELL23K" else PER_REGION_MAX
        for r in ordered:
            if len(chosen) >= PER_REGION_MAX:
                break
            if ds == "NELL23K" and is_atdate(r["r"]):
                if atdate_n >= atdate_cap:
                    continue
                atdate_n += 1
            chosen.append(r)
        if len(chosen) < PER_REGION_MIN and len(ordered) >= PER_REGION_MIN:
            # fill ignoring atdate cap only if needed to hit min
            for r in ordered:
                if len(chosen) >= PER_REGION_MIN:
                    break
                if r not in chosen:
                    chosen.append(r)
        if len(chosen) < max(10, min(PER_REGION_MIN, len(ordered))):
            continue
        used_ents.add(ent)
        for r in chosen:
            covered.add((r["h"], r["r"], r["t"]))
        regions.append(
            {
                "region_id": f"{ds}::R{len(regions)+1:02d}",
                "seed_entity": ent,
                "policy": "either",
                "n_candidates": len(chosen),
                "provenance_counts": dict(Counter(r["provenance_class"] for r in chosen)),
                "n_relations": len({r["r"] for r in chosen}),
                "relation_histogram": Counter(r["r"] for r in chosen).most_common(12),
                "ids": [
                    {
                        "h": r["h"],
                        "r": r["r"],
                        "t": r["t"],
                        "prep_rank": r["prep_rank"],
                        "provenance_class": r["provenance_class"],
                        "sources": r["sources"],
                        "rule_id": r.get("rule_id"),
                    }
                    for r in chosen
                ],
            }
        )

    # Pad to 30 regions using leftover high-degree entities (min 8 cands)
    if len(regions) < N_REGIONS:
        for score, ent, recs, classes in scored:
            if len(regions) >= N_REGIONS:
                break
            if ent in used_ents:
                continue
            uniq = {(r["h"], r["r"], r["t"]): r for r in recs}
            chosen = list(uniq.values())[:PER_REGION_MAX]
            if len(chosen) < 8:
                continue
            used_ents.add(ent)
            for r in chosen:
                covered.add((r["h"], r["r"], r["t"]))
            regions.append(
                {
                    "region_id": f"{ds}::R{len(regions)+1:02d}",
                    "seed_entity": ent,
                    "policy": "either",
                    "n_candidates": len(chosen),
                    "provenance_counts": dict(Counter(r["provenance_class"] for r in chosen)),
                    "n_relations": len({r["r"] for r in chosen}),
                    "relation_histogram": Counter(r["r"] for r in chosen).most_common(12),
                    "ids": [
                        {
                            "h": r["h"],
                            "r": r["r"],
                            "t": r["t"],
                            "prep_rank": r["prep_rank"],
                            "provenance_class": r["provenance_class"],
                            "sources": r["sources"],
                            "rule_id": r.get("rule_id"),
                        }
                        for r in chosen
                    ],
                }
            )

    # Relation-seeded regions if still short (esp. NELL)
    if len(regions) < N_REGIONS:
        by_rel: dict[str, list] = defaultdict(list)
        for rec in prepared:
            by_rel[rec["r"]].append(rec)
        rel_ranked = sorted(by_rel.items(), key=lambda x: (-len(x[1]), x[0]))
        for rel, recs in rel_ranked:
            if len(regions) >= N_REGIONS:
                break
            if ds == "NELL23K" and is_atdate(rel):
                continue
            # seed = most frequent head in this relation
            heads = Counter(r["h"] for r in recs)
            seed = heads.most_common(1)[0][0]
            if seed in used_ents:
                continue
            chosen = recs[:PER_REGION_MAX]
            if len(chosen) < 8:
                continue
            used_ents.add(seed)
            regions.append(
                {
                    "region_id": f"{ds}::R{len(regions)+1:02d}",
                    "seed_entity": seed,
                    "policy": "either",
                    "n_candidates": len(chosen),
                    "provenance_counts": dict(Counter(r["provenance_class"] for r in chosen)),
                    "n_relations": len({r["r"] for r in chosen}),
                    "relation_histogram": Counter(r["r"] for r in chosen).most_common(12),
                    "ids": [
                        {
                            "h": r["h"],
                            "r": r["r"],
                            "t": r["t"],
                            "prep_rank": r["prep_rank"],
                            "provenance_class": r["provenance_class"],
                            "sources": r["sources"],
                            "rule_id": r.get("rule_id"),
                        }
                        for r in chosen
                    ],
                }
            )
    return regions


def main() -> None:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    camp = OUT_ROOT / f"icde_diverse_regions_v1_{ts}"
    camp.mkdir(parents=True, exist_ok=True)

    # Freeze seed policy first (write before building outcomes beyond deterministic prep)
    seed_policy = {
        "population": "diverse_regions_v1",
        "region_prep_seed": REGION_PREP_SEED,
        "generation_seed": GENERATION_SEED,
        "frozen_before_semantic_inspection": True,
        "n_regions_target": N_REGIONS,
        "per_region_candidates": [PER_REGION_MIN, PER_REGION_MAX],
        "target_unique_per_dataset": TARGET_UNIQUE,
        "membership": "R_minus_V1_pool equals R_minus_C (D_SERIES_PROVENANCE_REPORT)",
        "nell_atdate_cap_fraction": NELL_ATDATE_CAP_FRAC,
        "written_utc": datetime.now(timezone.utc).isoformat(),
    }
    (camp / "SEED_POLICY.json").write_text(json.dumps(seed_policy, indent=2), encoding="utf-8")

    protocol = {
        "campaign_id": camp.name,
        "population": "diverse_regions_v1",
        "parent_archive_id_preserve": "8791fc978e9922ee",
        "source_campaign": "demo_readiness_20261201",
        "seed": GENERATION_SEED,
        "region_prep_seed": REGION_PREP_SEED,
        "score_norm": "L2",
        "keep_rule": "eligible AND finite AND d < tau",
        "thresholds": THRESHOLDS,
        "model_semantic": "mistral:latest",
        "rag_protocol": "structured",
        "no_retrain": True,
        "no_mutate_sequential_T4": True,
    }
    (camp / "protocol.json").write_text(json.dumps(protocol, indent=2), encoding="utf-8")

    coverage_rows = []
    inventory = {"campaign_id": camp.name, "seed_policy": seed_policy, "datasets": {}}
    manifest = {"campaign_id": camp.name, "population": "diverse_regions_v1", "thresholds": THRESHOLDS, "datasets": {}}

    for ds in DATASETS:
        rng = random.Random(REGION_PREP_SEED + (0 if ds == "WD-singer" else 1))
        print("building", ds)
        universe = build_universe(ds)
        class_counts = Counter(r["provenance_class"] for r in universe.values())
        prepared = select_prepared(ds, universe, rng)
        prep_counts = Counter(r["provenance_class"] for r in prepared)
        regions = build_regions(ds, prepared, rng)

        ds_dir = camp / ds
        ds_dir.mkdir(parents=True, exist_ok=True)

        # Write prepared universe / cohort
        cohort_path = ds_dir / "prepared_cohort.jsonl"
        with cohort_path.open("w", encoding="utf-8") as f:
            for r in prepared:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

        regions_path = ds_dir / "regions.json"
        regions_path.write_text(json.dumps({"dataset": ds, "regions": regions}, indent=2), encoding="utf-8")

        # Flat ids for scoring (unique prepared set)
        ids = [{"h": r["h"], "r": r["r"], "t": r["t"], "prep_rank": r["prep_rank"], "provenance_class": r["provenance_class"]} for r in prepared]
        (ds_dir / "cohort_ids.json").write_text(json.dumps(ids, indent=2), encoding="utf-8")

        # Coverage CSV rows
        for reg in regions:
            coverage_rows.append(
                {
                    "dataset": ds,
                    "region_id": reg["region_id"],
                    "seed_entity": reg["seed_entity"],
                    "n_candidates": reg["n_candidates"],
                    "n_relations": reg["n_relations"],
                    "n_rule_only": reg["provenance_counts"].get("rule_only", 0),
                    "n_both": reg["provenance_counts"].get("both", 0),
                    "n_cluster_only": reg["provenance_counts"].get("cluster_only", 0),
                    "top_relations": "|".join(f"{a}:{b}" for a, b in reg["relation_histogram"][:5]),
                }
            )

        inv = {
            "universe_n": len(universe),
            "universe_class_counts": dict(class_counts),
            "prepared_n": len(prepared),
            "prepared_class_counts": dict(prep_counts),
            "n_regions": len(regions),
            "unique_in_regions": len({(x["h"], x["r"], x["t"]) for reg in regions for x in reg["ids"]}),
            "a0_pool_sha256": sha256_file(RUNS / ds / "seed42" / "A0_cluster" / "scoring_pool.csv"),
            "rule_pool_sha256": sha256_file(RUNS / ds / "seed42" / "RULE_only" / "scoring_pool.csv"),
            "v1_pool_sha256": sha256_file(RUNS / ds / "seed42" / "V1_matched" / "scoring_pool.csv"),
            "checkpoint_sha256": sha256_file(CKPT / f"{ds}.pt") if (CKPT / f"{ds}.pt").exists() else None,
            "prepared_cohort_sha256": sha256_file(cohort_path),
        }
        inventory["datasets"][ds] = inv
        manifest["datasets"][ds] = {
            "tau": THRESHOLDS[ds],
            "n_prepared": len(prepared),
            "n_regions": len(regions),
            "prepared_class_counts": dict(prep_counts),
            "regions": [
                {
                    "region_id": r["region_id"],
                    "seed_entity": r["seed_entity"],
                    "n_candidates": r["n_candidates"],
                    "provenance_counts": r["provenance_counts"],
                }
                for r in regions
            ],
            "ids": ids,
        }
        print(
            ds,
            "universe",
            len(universe),
            class_counts,
            "prepared",
            len(prepared),
            prep_counts,
            "regions",
            len(regions),
        )

    # Coverage CSV
    cov_path = camp / "coverage.csv"
    with cov_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(
            f,
            fieldnames=[
                "dataset",
                "region_id",
                "seed_entity",
                "n_candidates",
                "n_relations",
                "n_rule_only",
                "n_both",
                "n_cluster_only",
                "top_relations",
            ],
        )
        w.writeheader()
        w.writerows(coverage_rows)

    (camp / "cohort_inventory.json").write_text(json.dumps(inventory, indent=2), encoding="utf-8")
    (camp / "cohort_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (camp / "CAMPAIGN_PATH.txt").write_text(str(camp), encoding="utf-8")
    print("WROTE", camp)


if __name__ == "__main__":
    main()
