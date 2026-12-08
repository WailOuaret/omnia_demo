"""Final audit (2026-12-08): coverage of every canonical entity of WD-singer and NELL23K.

For each entity it compares three independent sources:
  1. the stored generation pools of the source campaign: R = the complete two-hop rule pool; "both" = rule candidates
     that clustering also generated (recorded as sources L0|L1 in the fused V1 pool, complete); C_stored = the stored
     clustering candidates (A0 pool and the V1 pool's clustering rows: a capped sample of the full clustering set, whose
     size is reported from the run records),
  2. counts derived directly from the prepared demo cohort files (cohort.jsonl + embedding-RAG verdicts),
  3. the archive backend's actual answer (Archive.candidates, in process, policy "either" = head OR tail).
Entity search is checked for every entity that has demo candidates and for a fixed random sample of the rest.

Writes ALL_ENTITY_COVERAGE_<DS>.csv and coverage_summary.json. Read-only: changes no archive file.
Usage: python scripts/final_audit_entity_coverage.py --out docs/final-demo-redesign/final_audit_20261208/coverage
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.icde_archive import paths  # noqa: E402
from backend.app.icde_archive.store import Archive  # noqa: E402

RUNS = ROOT.parent / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201" / "runs_full"
ARCH = ROOT / "runtime_data" / "icde_archive_v3"
DATASETS = ("WD-singer", "NELL23K")


def pool_keys(path: Path) -> set:
    keys = set()
    with path.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            h = row.get("h") or row.get("head") or row.get("Head")
            r = row.get("r") or row.get("relation") or row.get("Relation")
            t = row.get("t") or row.get("tail") or row.get("Tail")
            keys.add((str(h), str(r), str(t)))
    return keys


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--search-sample", type=int, default=300)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    arch = Archive(paths.ARCHIVE_DIR, paths.IMPORT_DIR)
    summary = {"archive_id": arch.archive_id, "datasets": {}}
    rng = random.Random(20261208)
    for ds in DATASETS:
        t0 = time.time()
        st = arch.store(ds)
        R = pool_keys(RUNS / ds / "seed42" / "RULE_only" / "scoring_pool.csv")
        both_set, v1_l0 = set(), set()
        with (RUNS / ds / "seed42" / "V1_matched" / "scoring_pool.csv").open(encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                k = (row["Head"], row["Relation"], row["Tail"])
                src = set((row.get("sources") or "").split("|"))
                if "L0_omnia" in src:
                    v1_l0.add(k)
                    if "L1_rule" in src:
                        both_set.add(k)
        C = pool_keys(RUNS / ds / "seed42" / "A0_cluster" / "scoring_pool.csv") | v1_l0 | both_set
        gen = json.loads((RUNS / ds / "seed42" / "V1_matched" / "result.json").read_text(encoding="utf-8"))["generation"]
        full = {"clustering_generated": gen["l0"], "rules_generated": gen["l1"], "union_generated": gen["generated_union"],
                "both_generated": gen["l0"] + gen["l1"] - gen["generated_union"]}
        assert full["both_generated"] == len(both_set), (full, len(both_set))
        uni = defaultdict(Counter)
        for k in C | R:
            cls = "both" if k in both_set else "rule_only" if k in R else "cluster_only"
            for e in {k[0], k[2]}:
                uni[e][cls] += 1
        # independent expected values from the cohort files (embedding-RAG verdicts for retained rows)
        sem = json.loads((ARCH / "embedding_rag_demo" / ds / "semantic_by_key.json").read_text(encoding="utf-8"))
        exp = defaultdict(Counter)
        with (ARCH / "diverse_regions_demo" / ds / "cohort.jsonl").open(encoding="utf-8") as f:
            for line in f:
                row = json.loads(line)
                dec = row.get("decision")
                verdict = (sem.get(row["key"]) or {}).get("verdict") if dec == "retained" else None
                for e in {row["head"], row["tail"]}:
                    c = exp[e]
                    c["total"] += 1
                    c[row["provenance_class"]] += 1
                    c[dec or "unscored"] += 1
                    if verdict in ("plausible", "implausible", "uncertain"):
                        c[verdict] += 1
                    elif dec == "retained":
                        c["retained_no_verdict"] += 1
        with_cands = {e for e, c in exp.items() if c["total"]}
        others = [e for e in st.entities if e not in with_cands]
        search_set = with_cands | set(rng.sample(others, min(a.search_sample, len(others))))
        rows = []
        mism = Counter()
        for i, e in enumerate(st.entities):
            ei = st.e2i[e]
            lab = st.ent_labels.get(e)
            x = exp.get(e, Counter())
            if x["total"]:
                api = arch.candidates(ds, [e], "either", None, "diverse_regions_v1", "compare", 0, 1)
                cnt, prov, meth = api["counts"], api["provenance_totals"], api["method_totals"]
                api_vals = {
                    "api_total": api["scope_total_unfiltered"], "api_cluster_only": prov.get("cluster_only", 0), "api_rule_only": prov.get("rule_only", 0),
                    "api_both": prov.get("both", 0), "api_retained": cnt.get("retained", 0), "api_filtered_out": cnt.get("filtered_out", 0),
                    "api_plausible": cnt.get("plausible", 0), "api_implausible": cnt.get("implausible", 0), "api_uncertain": cnt.get("uncertain", 0),
                    "api_C": meth.get("omnia_C", 0), "api_R": meth.get("rules_R", 0), "api_CuR": meth.get("omnia_plus_CuR", 0),
                }
            else:
                api_vals = {k: 0 for k in ("api_total", "api_cluster_only", "api_rule_only", "api_both", "api_retained", "api_filtered_out", "api_plausible",
                                           "api_implausible", "api_uncertain", "api_C", "api_R", "api_CuR")}
            exp_vals = {
                "exp_total": x["total"], "exp_cluster_only": x["cluster_only"], "exp_rule_only": x["rule_only"], "exp_both": x["both"],
                "exp_retained": x["retained"], "exp_filtered_out": x["filtered_out"], "exp_plausible": x["plausible"], "exp_implausible": x["implausible"],
                "exp_uncertain": x["uncertain"], "exp_C": x["cluster_only"] + x["both"], "exp_R": x["rule_only"] + x["both"], "exp_CuR": x["total"],
            }
            match = all(api_vals["api_" + k[4:]] == v for k, v in exp_vals.items())
            if not match:
                mism["counts"] += 1
            search_ok = ""
            if e in search_set:
                by_id = st.search_entities(e, limit=5)["items"]
                ok = any(it["id"] == e for it in by_id)
                if lab:
                    by_lab = st.search_entities(lab, limit=20)["items"]
                    ok = ok and any(it["id"] == e for it in by_lab)
                search_ok = "PASS" if ok else "FAIL"
                if not ok:
                    mism["search"] += 1
            u = uni.get(e, Counter())
            u_union = u["cluster_only"] + u["rule_only"] + u["both"]
            if u_union == 0:
                reason = "no candidate generated by clustering or rules"
            elif x["total"] == 0:
                reason = "in the stored generation pools but not in the prepared demo cohort"
            elif x["retained"] == 0:
                reason = "all demo candidates filtered out structurally"
            else:
                reason = ""
            rows.append({
                "dataset": ds, "entity_id": e, "label": lab or "", "label_readable": int(bool(lab)),
                "out_degree": int(st.out_deg[ei]), "in_degree": int(st.in_deg[ei]),
                "pool_C_stored": u["cluster_only"] + u["both"], "pool_R": u["rule_only"] + u["both"], "pool_both": u["both"],
                "pool_cluster_only_stored": u["cluster_only"], "pool_rule_only": u["rule_only"], "pool_CuR_stored": u_union,
                **exp_vals, **api_vals, "counts_match": "PASS" if match else "FAIL", "search": search_ok, "reason_if_zero_or_empty": reason,
            })
        cols = list(rows[0].keys())
        fn = out / f"ALL_ENTITY_COVERAGE_{ds.upper().replace('-', '_')}.csv"
        with fn.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            w.writerows(rows)
        n_with = sum(1 for r in rows if r["exp_total"])
        summary["datasets"][ds] = {
            "entities": len(rows),
            "entities_with_demo_candidates": n_with,
            "entities_with_pool_candidates": sum(1 for r in rows if r["pool_CuR_stored"]),
            "entities_with_readable_label": sum(r["label_readable"] for r in rows),
            "stored_pool_unique_candidates": len(C | R), "stored_pool_C": len(C), "pool_R": len(R), "pool_both": len(both_set),
            "full_generation": full,
            "pool_note": "R and both are complete; clustering candidates are a stored, capped sample (A0 pool + fused V1 pool) of the full clustering generation",
            "count_mismatches": mism["counts"], "search_checked": len(search_set), "search_failures": mism["search"],
            "demo_entities_all_filtered": sum(1 for r in rows if r["exp_total"] and not r["exp_retained"]),
            "demo_entities_incoming_only": sum(1 for r in rows if r["exp_total"] and r["out_degree"] == 0),
            "seconds": round(time.time() - t0, 1),
            "file": fn.name,
        }
        print(ds, json.dumps(summary["datasets"][ds]))
    (out / "coverage_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
