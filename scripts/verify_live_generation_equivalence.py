#!/usr/bin/env python3
"""Verify that scope-restricted LIVE generation equals the research pipeline restricted to the scope.

For each dataset and a set of deterministic scopes:
  1. L0: research baseline.fast_omnia_l0.generate_omnia_candidates_fast on the FULL training graph,
     filtered to the scope policy, must equal backend scoped_l0 (set equality).
  2. L1: research generate_rule_candidates (full graph) filtered to the scope must equal scoped_l1,
     including rule_id / confidence / support.
  3. Archived pools (recorded campaign artifacts): every archived pool row of A0_cluster, RULE_only and
     V1_matched whose endpoints satisfy the scope policy must be predicted in-pool by the live run with
     identical sources, rule_id, rule_confidence, rt_freq and pre_score, and no live row may be predicted
     in-pool without being archived. Recorded top-B fusion scores (V1) must equal live v1_rank_score.

Evaluation reference data is never read. Output: icde_evidence/live_generation_equivalence.json.
Usage: python scripts/verify_live_generation_equivalence.py [--datasets WD-singer NELL23K ...]
"""
from __future__ import annotations

import argparse
import json
import random
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "backend"))

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

from app.icde import config  # noqa: E402
from app.icde.dataset_store import get_store  # noqa: E402
from app.icde import generation as gen  # noqa: E402
from app.icde.research import research_import  # noqa: E402

DEFAULT = ["WD-singer", "NELL23K", "CoDEx-S", "FB15K-237-10"]


def scopes_for(store, n=25, seed=7):
    deg = store.degree
    order = np.argsort(-deg, kind="stable")
    hub = int(order[0])
    rr, tt = store.out_edges(hub)
    hh, _ = store.in_edges(hub)
    neigh = [hub] + [int(x) for x in list(dict.fromkeys(tt.tolist() + hh.tolist())) if x != hub][: n - 1]
    rng = random.Random(seed)
    rand = rng.sample(range(store.nE), n)
    low = [int(i) for i in np.where((deg >= 1) & (deg <= 3))[0][:n]]
    mid = [int(i) for i in order[len(order) // 2 : len(order) // 2 + n]]
    return {
        "hub_neighbourhood": [store.entities[i] for i in neigh],
        "random_seed7": [store.entities[i] for i in rand],
        "sparse_degree_1_3": [store.entities[i] for i in low],
        "median_degree": [store.entities[i] for i in mid],
    }


def in_policy(h, t, scope, policy):
    if policy == "head":
        return h in scope
    if policy == "both":
        return h in scope and t in scope
    return h in scope or t in scope


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--datasets", nargs="*", default=DEFAULT)
    ap.add_argument("--out", default=str(REPO / "icde_evidence" / "live_generation_equivalence.json"))
    args = ap.parse_args()
    fast_l0 = research_import("fast_l0")
    report = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "datasets": {}, "all_pass": True}
    for ds in args.datasets:
        store = get_store(ds)
        t0 = time.time()
        train = gen.research_train_frame(store)
        full_l0 = fast_l0.generate_omnia_candidates_fast(train)
        l0_set = set(zip(full_l0["Head"], full_l0["Relation"], full_l0["Tail"]))
        t_l0 = time.time() - t0
        l1info = gen.global_l1(store)
        rg = research_import("rule_generator")
        ref_l1 = rg.generate_rule_candidates(train, **gen.L1_PARAMS)
        ref_l1_map = {
            (h, r, t): (rid, float(c), int(s))
            for h, r, t, rid, c, s in zip(ref_l1["Head"], ref_l1["Relation"], ref_l1["Tail"], ref_l1["rule_id"], ref_l1["rule_confidence"], ref_l1["rule_support"])
        }
        cands = store.candidates
        ds_rep = {
            "dataset_version": store.version,
            "research_full_l0": len(l0_set),
            "research_full_l0_seconds": round(t_l0, 2),
            "research_full_l1": len(ref_l1_map),
            "l1_global_cap_reached": l1info["capped"],
            "scopes": {},
        }
        for sname, scope_ids in scopes_for(store).items():
            for policy in ("head", "either", "both"):
                scope = set(scope_ids)
                live = gen.live_generate(store, scope_ids, policy=policy)
                rows = {(x["head"], x["relation"], x["tail"]): x for x in live["rows"]}
                live_l0 = {k for k, x in rows.items() if x["has_l0"]}
                live_l1 = {k: (x["rule_id"], x["rule_confidence"], x["rule_support"]) for k, x in rows.items() if x["has_l1"]}
                exp_l0 = {k for k in l0_set if in_policy(k[0], k[2], scope, policy)}
                exp_l1 = {k: v for k, v in ref_l1_map.items() if in_policy(k[0], k[2], scope, policy)}
                l0_ok = live_l0 == exp_l0
                l1_ok = live_l1 == exp_l1
                arm_checks = {}
                for arm, flag, prefix in (("A0_cluster", "a0_in_pool", "a0"), ("RULE_only", "rule_in_pool", None), ("V1_matched", "v1_in_pool", "v1")):
                    sub = cands[(cands["arm"] == arm) & (cands["pool_rank"] > 0)]
                    sub = sub[[in_policy(h, t, scope, policy) for h, t in zip(sub["head"], sub["tail"])]]
                    rec_keys = set(zip(sub["head"], sub["relation"], sub["tail"]))
                    pred = {k for k, x in rows.items() if x.get(flag) is True}
                    undetermined = {k for k, x in rows.items() if flag in x and x.get(flag) is None}
                    if arm == "A0_cluster":
                        pred = {k for k in pred if rows[k]["has_l0"]}
                    if arm == "RULE_only":
                        pred = {k for k in pred if rows[k]["has_l1"]}
                    missing = rec_keys - pred - undetermined
                    extra = pred - rec_keys
                    mism = []
                    for rec in sub.itertuples(index=False):
                        k = (rec.head, rec.relation, rec.tail)
                        x = rows.get(k)
                        if x is None:
                            continue
                        if arm == "V1_matched":
                            exp_src = x["sources"]
                            if str(rec.sources) != exp_src:
                                mism.append([*k, "sources", str(rec.sources), exp_src])
                            if x["v1_pre_score"] is not None and abs(float(rec.pre_score) - x["v1_pre_score"]) > 1e-9:
                                mism.append([*k, "pre_score", float(rec.pre_score), x["v1_pre_score"]])
                            if abs(float(rec.rt_freq or 0) - x["rt_freq_union"]) > 1e-9:
                                mism.append([*k, "rt_freq", float(rec.rt_freq or 0), x["rt_freq_union"]])
                            if bool(rec.in_topB) and abs(float(rec.rank_score) - x["v1_rank_score"]) > 1e-9:
                                mism.append([*k, "topB_rank_score", float(rec.rank_score), x["v1_rank_score"]])
                        if arm in ("V1_matched", "RULE_only") and x["has_l1"]:
                            if str(rec.rule_id) != x["rule_id"] or abs(float(rec.rule_confidence) - x["rule_confidence"]) > 1e-12:
                                mism.append([*k, "rule", f"{rec.rule_id}:{rec.rule_confidence}", f"{x['rule_id']}:{x['rule_confidence']}"])
                        if arm == "A0_cluster" and abs(float(rec.pre_score) - x.get("a0_pre_score", -1)) > 1e-9:
                            mism.append([*k, "a0_pre_score", float(rec.pre_score), x.get("a0_pre_score")])
                    ok = not missing and not extra and not mism and not (undetermined & rec_keys)
                    arm_checks[arm] = {
                        "archived_pool_rows_in_scope": len(rec_keys),
                        "live_predicted_in_pool": len(pred),
                        "missing": len(missing),
                        "extra": len(extra),
                        "field_mismatches": len(mism),
                        "undetermined_live_rows": len(undetermined),
                        "undetermined_archived_rows": len(undetermined & rec_keys),
                        "examples": {"missing": sorted(missing)[:3], "extra": sorted(extra)[:3], "mismatch": mism[:3]},
                        "pass": ok,
                    }
                passed = l0_ok and l1_ok and all(v["pass"] for v in arm_checks.values())
                report["all_pass"] &= passed
                ds_rep["scopes"][f"{sname}/{policy}"] = {
                    "scope_size": len(scope),
                    "live_l0": len(live_l0),
                    "research_l0_in_scope": len(exp_l0),
                    "l0_equal": l0_ok,
                    "live_l1": len(live_l1),
                    "research_l1_in_scope": len(exp_l1),
                    "l1_equal": l1_ok,
                    "live_seconds": live["seconds"],
                    "archived_pool_checks": arm_checks,
                    "pass": passed,
                }
                print(ds, sname, policy, "L0", l0_ok, len(live_l0), "L1", l1_ok, len(live_l1),
                      {a: (v["pass"], v["archived_pool_rows_in_scope"], v["missing"], v["extra"], v["field_mismatches"]) for a, v in arm_checks.items()}, flush=True)
        report["datasets"][ds] = ds_rep
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print("ALL_PASS", report["all_pass"], "->", args.out)
    return 0 if report["all_pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
