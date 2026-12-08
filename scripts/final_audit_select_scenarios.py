"""Final audit (2026-12-08): pick the browser-test scopes (>=20 per dataset) from the full entity coverage CSVs,
with a recorded, data-based justification for each. Usage: python scripts/final_audit_select_scenarios.py <coverage_dir> <out_json>"""
import csv, json, sys
from pathlib import Path

cov, out = Path(sys.argv[1]), Path(sys.argv[2])
NAMED = {
    "WD-singer": [("Moscow", "Q649"), ("United Kingdom", None), ("Argentina", None), ("Violeta Parra", None)],
    "NELL23K": [("dogs", None), ("flowers", None), ("buildingfeature_window", None), ("baseball", None), ("moths", None), ("families", None)],
}


def load(name):
    with (cov / name).open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        for k, v in r.items():
            if k.startswith(("api_", "exp_", "pool_")) or k in ("out_degree", "in_degree"):
                r[k] = int(v or 0)
    return rows


res = {}
for ds, fname in (("WD-singer", "ALL_ENTITY_COVERAGE_WD_SINGER.csv"), ("NELL23K", "ALL_ENTITY_COVERAGE_NELL23K.csv")):
    rows = load(fname)
    by_id = {r["entity_id"]: r for r in rows}
    picked, seen = [], set()

    def add(r, why, kind):
        if r is None or r["entity_id"] in seen:
            return False
        seen.add(r["entity_id"])
        picked.append({"scenario_id": f"{'WD' if ds == 'WD-singer' else 'NELL'}_{len(picked) + 1:02d}", "dataset": ds, "entity": r["entity_id"],
                       "label": r["label"] or r["entity_id"], "kind": kind, "why": why,
                       "expected": {k[4:]: r[k] for k in r if k.startswith("api_")}, "pool_CuR": r["pool_CuR_stored"]})
        return True

    for lab, eid in NAMED[ds]:
        r = by_id.get(eid) if eid else None
        if r is None:
            cands = [x for x in rows if (x["label"] or "").strip().lower() == lab.lower()]
            if not cands:
                cands = [x for x in rows if lab.lower() in (x["label"] or "").lower() or lab.lower() in x["entity_id"].lower()]
            cands.sort(key=lambda x: -x["api_total"])
            r = cands[0] if cands else None
        if r is None:
            picked.append({"scenario_id": None, "dataset": ds, "entity": None, "label": lab, "kind": "named", "why": "requested in the brief; no matching entity in the dataset", "expected": None})
        else:
            add(r, f"requested in the brief ({lab}); {r['api_total']} candidates in the demo cohort", "named")
    nz = [r for r in rows if r["api_total"] > 0]

    def best(key, why, kind, flt=lambda r: True):
        c = [r for r in nz if flt(r) and r["entity_id"] not in seen]
        if c:
            r = max(c, key=key)
            add(r, why(r), kind)

    best(lambda r: r["api_total"], lambda r: f"largest demo scope ({r['api_total']} candidates)", "largest")
    best(lambda r: r["api_rule_only"], lambda r: f"most rule-only candidates ({r['api_rule_only']})", "rule_only", lambda r: r["api_rule_only"] > 0)
    best(lambda r: r["api_both"], lambda r: f"most candidates found by both methods ({r['api_both']})", "both", lambda r: r["api_both"] > 0)
    best(lambda r: (r["api_rule_only"] > 0) + (r["api_cluster_only"] > 0) + (r["api_both"] > 0), lambda r: f"all provenance classes present (C-only {r['api_cluster_only']}, R-only {r['api_rule_only']}, both {r['api_both']})", "mixed_provenance",
         lambda r: r["api_rule_only"] > 0 and r["api_cluster_only"] > 0 and r["api_both"] > 0)
    best(lambda r: (r["api_filtered_out"] / r["api_total"], r["api_total"]), lambda r: f"highest filtered-out share ({r['api_filtered_out']}/{r['api_total']})", "filtered_heavy", lambda r: r["api_total"] >= 5)
    best(lambda r: (r["api_filtered_out"], r["api_retained"]), lambda r: f"most filtered-out candidates ({r['api_filtered_out']}) with retained ones too", "filtered_mixed", lambda r: r["api_retained"] > 0)
    best(lambda r: (r["api_implausible"], -r["api_total"]), lambda r: f"most implausible verdicts ({r['api_implausible']})", "implausible")
    best(lambda r: (r["api_uncertain"], -r["api_total"]), lambda r: f"most uncertain verdicts ({r['api_uncertain']})", "uncertain", lambda r: r["api_uncertain"] > 0)
    best(lambda r: (r["api_plausible"] / max(r["api_retained"], 1), r["api_total"]), lambda r: f"all retained candidates judged plausible ({r['api_plausible']}/{r['api_retained']})", "all_plausible", lambda r: r["api_retained"] >= 5)
    best(lambda r: -r["api_total"], lambda r: "single candidate (minimal scope)", "single", lambda r: r["api_total"] == 1)
    best(lambda r: r["api_total"], lambda r: f"every candidate filtered out ({r['api_total']}); semantic stage must show none sent to the LLM", "all_filtered", lambda r: r["api_retained"] == 0)
    best(lambda r: r["api_total"], lambda r: f"entity appears only as a tail (out-degree 0, in-degree {r['in_degree']})", "incoming_only", lambda r: r["out_degree"] == 0)
    best(lambda r: (r["api_total"] if 20 <= r["api_total"] <= 40 else 0), lambda r: f"medium scope ({r['api_total']}) that fits on two pages", "medium", lambda r: 20 <= r["api_total"] <= 40)
    best(lambda r: r["api_total"], lambda r: f"scope larger than the 40-node graph cap ({r['api_total']}) — tests drawn vs total", "above_cap", lambda r: r["api_total"] > 60)
    best(lambda r: r["api_R"], lambda r: f"most rule candidates overall (R={r['api_R']})", "rules_R", )
    best(lambda r: -abs(r["api_total"] - 8), lambda r: f"small scope ({r['api_total']}) fitting one page", "small", lambda r: 5 <= r["api_total"] <= 10)
    # entity with full-pool candidates but none in the 2,000-candidate demo cohort (empty-state wording)
    c = [r for r in rows if r["api_total"] == 0 and r["pool_CuR_stored"] > 0 and r["label_readable"] == "1"]
    if c:
        r = max(c, key=lambda r: r["pool_CuR_stored"])
        add(r, f"has {r['pool_CuR_stored']} candidates in the stored generation pools but none in the demo cohort (empty-state wording)", "outside_cohort")
    c = [r for r in rows if r["pool_CuR_stored"] == 0 and r["label_readable"] == "1" and r["out_degree"] > 3]
    if c:
        r = max(c, key=lambda r: r["out_degree"])
        add(r, "well-connected entity with no generated candidate at all (zero is a true zero, not an error)", "no_candidates")
    # fill to >= 22 with diverse mid-sized scopes, spread by size
    rest = sorted([r for r in nz if r["entity_id"] not in seen and r["label_readable"] == "1"], key=lambda r: -r["api_total"])
    step = max(1, len(rest) // 12)
    i = 0
    while len([p for p in picked if p["scenario_id"]]) < 24 and i < len(rest):
        r = rest[i]
        add(r, f"size-stratified sample (rank {i + 1} of {len(rest)} by candidate count; {r['api_total']} candidates)", "stratified")
        i += step
    res[ds] = picked

out.write_text(json.dumps(res, indent=1), encoding="utf-8")
for ds, p in res.items():
    print(ds, len(p))
    for x in p:
        e = x["expected"] or {}
        print(" ", x["scenario_id"], x["entity"], (x["label"] or "")[:30], x["kind"], e.get("total"), "|", x["why"][:90])
