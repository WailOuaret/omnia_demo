#!/usr/bin/env python3
"""Audit prepared region vs full incident cohort for diverse_regions_v1 seeds.

Derives counts from regions.json, prepared_cohort.jsonl, and structural/filter.json.
Scientific scope for WD Q34266 uses committed either-policy scoped L0/L1 generation.
"""
from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.icde.dataset_store import get_store  # noqa: E402
from backend.app.icde import generation  # noqa: E402

CAMP = ROOT / "campaigns" / "icde_diverse_regions_v1_20261208_014047"
OUT = ROOT / "docs" / "final-demo-redesign" / "d_series_provenance" / "region_vs_incident_audit.json"

WD_SEEDS = ("Q145", "Q34266", "Q649", "Q15180")
NELL_SEEDS = (
    "concept_sportsleague_mlb",
    "concept_buildingfeature_window",
    "concept_sportsleague_nfl",
    "concept_disease_arthritis",
    "concept_sportsteam_bills",
    "concept_book_new",
    "concept_country_england",
)


def load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def structural_index(ds: str) -> dict[tuple[str, str, str], str]:
    filt = json.loads((CAMP / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
    idx: dict[tuple[str, str, str], str] = {}
    for bucket in ("retained", "filtered_out"):
        for row in filt.get(bucket, []):
            k = (row["h"], row["r"], row["t"])
            idx[k] = row.get("decision") or bucket
    return idx


def incident_rows(prepared: list[dict], seed: str) -> list[dict]:
    return [r for r in prepared if r["h"] == seed or r["t"] == seed]


def partition(rows: list[dict]) -> dict[str, int]:
    return dict(Counter(r.get("provenance_class") for r in rows))


def structural_breakdown(rows: list[dict], st_idx: dict) -> dict:
    by_prov_ret: dict[str, int] = defaultdict(int)
    by_prov_filt: dict[str, int] = defaultdict(int)
    unknown = 0
    for r in rows:
        k = (r["h"], r["r"], r["t"])
        decision = st_idx.get(k)
        p = r.get("provenance_class") or "unknown"
        if decision == "retained":
            by_prov_ret[p] += 1
        elif decision == "filtered_out":
            by_prov_filt[p] += 1
        else:
            unknown += 1
    return {
        "retained_by_provenance": dict(by_prov_ret),
        "filtered_out_by_provenance": dict(by_prov_filt),
        "structural_unknown": unknown,
        "retained_total": sum(by_prov_ret.values()),
        "filtered_total": sum(by_prov_filt.values()),
    }


def region_for_seed(regions: list[dict], seed: str) -> dict | None:
    for reg in regions:
        if reg.get("seed_entity") == seed:
            return reg
    return None


def scientific_scope_wd(seed: str) -> dict:
    """Committed scientific scope: policy=either on single-entity scope (regions.json policy)."""
    store = get_store("WD-singer")
    if seed not in store.e2i:
        return {"seed": seed, "status": "entity_not_in_vocab"}
    scope = {store.e2i[seed]}
    cap = 50_000_000
    l0, truncated = generation.scoped_l0(store, scope, "either", cap)
    l1 = generation.scoped_l1(store, scope, "either")
    l1_keys = set(l1.keys())
    union = l0 | l1_keys
    both = l0 & l1_keys
    return {
        "seed": seed,
        "policy": "either",
        "scoped_l0_truncated": truncated,
        "omnia_clustering_total": len(l0),
        "two_hop_rule_total": len(l1_keys),
        "omnia_plus_union": len(union),
        "overlap_both_layers": len(both),
        "cluster_only_layer": len(l0 - l1_keys),
        "rule_only_layer": len(l1_keys - l0),
        "note": (
            "omnia_clustering_total = |scoped L0|; two_hop_rule_total = |scoped L1|; "
            "omnia_plus_union = |L0 ∪ L1| (cluster_only+both and rule_only+both partition the union)."
        ),
    }


def audit_dataset(ds: str, seeds: tuple[str, ...]) -> dict:
    prepared = load_jsonl(CAMP / ds / "prepared_cohort.jsonl")
    regions_doc = json.loads((CAMP / ds / "regions.json").read_text(encoding="utf-8"))
    regions = regions_doc["regions"]
    st_idx = structural_index(ds)
    seed_reports = []

    for seed in seeds:
        reg = region_for_seed(regions, seed)
        inc = incident_rows(prepared, seed)
        entry = {
            "seed_entity": seed,
            "region_id": reg["region_id"] if reg else None,
            "prepared_region": {
                "n_candidates": reg["n_candidates"] if reg else 0,
                "provenance_counts": reg.get("provenance_counts") if reg else {},
                "n_relations": reg.get("n_relations") if reg else 0,
            },
            "incident_cohort": {
                "n_candidates": len(inc),
                "provenance_partition": partition(inc),
            },
            "structural_on_incident": structural_breakdown(inc, st_idx),
        }
        if ds == "WD-singer" and seed == "Q34266":
            entry["scientific_scope_Q34266"] = scientific_scope_wd(seed)
        seed_reports.append(entry)

    return {
        "dataset": ds,
        "campaign_id": CAMP.name,
        "n_prepared_total": len(prepared),
        "seeds_audited": list(seeds),
        "seeds": seed_reports,
    }


def main() -> int:
    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "campaign_id": CAMP.name,
        "wd_seeds_fixed": list(WD_SEEDS),
        "nell_seeds_sample": list(NELL_SEEDS),
        "datasets": {
            "WD-singer": audit_dataset("WD-singer", WD_SEEDS),
            "NELL23K": audit_dataset("NELL23K", NELL_SEEDS),
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print("WROTE", OUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())