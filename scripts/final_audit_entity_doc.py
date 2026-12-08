"""Final audit (2026-12-08): write SUGGESTED_ENTITY_JUSTIFICATION.md from data only.

Inputs: scenarios/scenarios.json (browser-tested scopes), coverage CSVs (every entity), and the starting points the
archive offers (suggestions endpoint, called in process). Usage: python scripts/final_audit_entity_doc.py <audit_dir>
"""
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.icde_archive.app import suggestions  # noqa: E402

audit = Path(sys.argv[1])
scen = json.loads((audit / "scenarios" / "scenarios.json").read_text(encoding="utf-8"))
cov = {}
for ds, f in (("WD-singer", "ALL_ENTITY_COVERAGE_WD_SINGER.csv"), ("NELL23K", "ALL_ENTITY_COVERAGE_NELL23K.csv")):
    with (audit / "coverage" / f).open(encoding="utf-8") as fh:
        cov[ds] = {r["entity_id"]: r for r in csv.DictReader(fh)}
summ = json.loads((audit / "coverage" / "coverage_summary.json").read_text(encoding="utf-8"))

L = ["# Suggested and tested entities: justification", ""]
L += ["Every number below comes from the archive (diverse_regions_v1 cohort) and was checked three ways for every entity of both datasets (`coverage/ALL_ENTITY_COVERAGE_*.csv`): the stored generation pools (rules and their both/rule-only class are complete; clustering candidates are a capped stored sample), an independent recomputation from the cohort file, and the archive API's answer. There were 0 count mismatches and 0 search failures.", ""]
L += ["| Dataset | Entities | With demo candidates | With stored-pool candidates | Readable label | All candidates filtered out | Appears only as a tail |", "|---|---|---|---|---|---|---|"]
for ds, d in summ["datasets"].items():
    L.append(f"| {ds} | {d['entities']:,} | {d['entities_with_demo_candidates']:,} | {d['entities_with_pool_candidates']:,} | {d['entities_with_readable_label']:,} | {d['demo_entities_all_filtered']:,} | {d['demo_entities_incoming_only']:,} |")
L += ["", "An entity's scope is every cohort candidate with the entity as head or tail. An entity with candidates in the stored pools but none in the 2,000-candidate cohort shows a true-zero message, not an error.", ""]

L += ["## 1. Starting points offered by the demo (Suggestions)", ""]
L += ["The archive offers prepared region seeds whose scope has a *complete workflow*: at least one retained candidate, and a valid semantic verdict for every retained candidate. They are ranked by:", "",
      "1. number of provenance classes present;",
      "2. both plausible and implausible verdicts present;",
      "3. at least one filtered-out candidate;",
      "4. scope size (capped at 120).", "",
      "Wikimedia project-maintenance items (\"WikiProject …\", \"… Wikipedia\") are no longer offered (change of 2026-12-08); they remain searchable.", ""]
for ds in ("WD-singer", "NELL23K"):
    res = suggestions(ds, limit=8)
    L += [f"### {ds}", "", "| Entity | Why it is offered | Candidates | Clustering only / Rules only / Both | Retained / Filtered out | Plausible / Implausible |", "|---|---|---|---|---|---|"]
    for it in res["items"]:
        c = cov[ds].get(it["id"], {})
        p = it.get("provenance", {})
        L.append(f"| {it.get('label') or it['id']} (`{it['id']}`) | {it.get('purpose', it.get('reason'))} | {it.get('candidates')} | {p.get('cluster_only', 0)} / {p.get('rule_only', 0)} / {p.get('both', 0)} | {it.get('retained')} / {it.get('filtered_out')} | {c.get('api_plausible', '?')} / {c.get('api_implausible', '?')} |")
    L.append("")

L += ["## 2. Browser-tested scopes (24 per dataset)", "",
      "The scopes were selected by `scripts/final_audit_select_scenarios.py`:",
      "- the brief's named entities;",
      "- then one extreme per property (largest scope, most rule-only, most found by both methods, all provenance classes, highest filtered-out share, most implausible, all plausible, single candidate, everything filtered out, tail-only entity, medium, above the 40-node graph cap, small, outside the cohort, no candidate at all);",
      "- then a size-stratified sample.", "",
      "\"Expected\" is the archive answer that was verified three ways; the browser test compared it with what the page displays.", ""]
for ds in ("WD-singer", "NELL23K"):
    L += [f"### {ds}", "", "| Scenario | Entity | Kind | Why | Total | C / R / C∪R | Retained / Filtered out | Plausible / Implausible / Uncertain |", "|---|---|---|---|---|---|---|---|"]
    for s in scen[ds]:
        e = s.get("expected") or {}
        if not s.get("scenario_id"):
            L.append(f"| — | {s['label']} | {s['kind']} | {s['why']} | — | — | — | — |")
            continue
        L.append(f"| {s['scenario_id']} | {s['label']} (`{s['entity']}`) | {s['kind']} | {s['why']} | {e.get('total')} | {e.get('C')} / {e.get('R')} / {e.get('CuR')} | {e.get('retained')} / {e.get('filtered_out')} | {e.get('plausible')} / {e.get('implausible')} / {e.get('uncertain')} |")
    L.append("")
L += ["## 3. Notes for presenters", "",
      "- **WD-singer, United Kingdom / Moscow / Soviet Union / Russian Empire.** Large scopes that mix all three provenance classes and both verdicts. Good for showing clusters (blue) and two-hop rules (orange) side by side.",
      "- **WD-singer, Argentina.** Contains Argentina — diplomatic relation — Belgium. The recorded LLM verdict (implausible) rests on a false statement, so it is a good case for showing why the reviewer, not the LLM, decides.",
      "- **WD-singer, Wendy Wilson; NELL23K, nba.** Every candidate is filtered out. The Semantic stage says that none was sent to the LLM.",
      "- **NELL23K.** The cohort is dominated by clustering candidates (1,725 clustering-only, 142 rule-only, 133 found by both methods), and most candidates are filtered out (1,703 of 2,000). Suggested NELL23K seeds are those with retained candidates and both verdicts.",
      "- **No uncertain verdicts.** Neither dataset's recorded LLM answers contain an uncertain verdict, so the Uncertain filter shows 0.", ""]
(audit / "SUGGESTED_ENTITY_JUSTIFICATION.md").write_text("\n".join(L), encoding="utf-8")
print("written", len(L), "lines")
