# OMNIA+ — UI/UX audit (final, 2026-12-08)

**Scope.** The ICDE demo workspace (`/icde`) for both datasets, plus the landing (`/paper-demo`), Evaluation and
Adaptation pages, tested at 1600×1000 and on mobile (390×844).

**Method.** Automated browser runs (`frontend/e2e-audit/final-audit.spec.ts`, `final-audit-edge.spec.ts`), with a
screenshot at every step, then a visual review of those screenshots. Every claim below points to a check in
`BROWSER_TEST_RESULTS.json` or a file in `SCREENSHOT_INDEX.csv`.

**Result.** The full suite passes on production after the final deployment: 57/57 tests and 2,169/2,169 checks (`browser_run_production.log`). It also passes locally (`local_final`) and on the preview gates (22/22 and 10/10).

**Status values.**
- PASS: verified in the browser.
- PARTIAL: works, with a stated limitation.
- FAIL: does not work.

## 1. Workflow

| Requirement | Evidence | Status |
|---|---|---|
| Four stages in order: Candidate Generation → Structural Filtering → Semantic Validation → Graph Refinement. Stepper and Back/Next on every stage | every scenario's screenshots `01_…` → `10_…` | PASS |
| **Next advances the full population**, with or without a selected row. Structural shows "Input candidates = scope total", Semantic shows "Retained candidates = Retained" | check "Next advances the full population (not one candidate)" in every scenario. Odd-indexed scenarios press Next *with* a row selected, even-indexed *without* | PASS |
| Back (`← Back: <stage>`), Home and Start over. Browser Back/Forward move between stages | `EDGE_refresh_and_history` 7/7 | PASS |
| Reload keeps the dataset, entity, stage, population and selected candidate | `EDGE_refresh_and_history` | PASS |
| Deep links (`?dataset=&entity=&stage=`) open a valid stage. An invalid entity, stage or dataset does not crash | `EDGE_deep_links` 4/4 | PASS |
| Switching dataset clears the previous scope (no Moscow rows on NELL23K) | `EDGE_dataset_switch` | PASS |
| A late answer for an older scope never overwrites the current one | `EDGE_stale_response` | PASS |
| Two participants are isolated (decisions are per session) | `EDGE_session_isolation` | PASS |
| Every candidate of the entity filtered out (e.g. Violeta Parra, tampa) | Semantic and Refinement keep the panel and **Next**, and say "All N candidates were filtered out by Structural Filtering, so none was sent to the LLM" (`*_semantic_none_retained.png`) | PASS (fixed in this audit, ledger A2) |
| Entity with no candidate in the prepared set (Mark Knopfler, "Brother, Can You Spare a Dime?") | "No candidate triple involves this entity in the demo's prepared candidate set … a true zero, not an error" (`WD_19`, `WD_20`, `NELL_22`, `NELL_23`) | PASS |
| API failure is never shown as "0 candidates" | `EDGE_api_failure_is_not_zero`: a 503 shows an error and Retry, and recovers to All = 114 | PASS |

## 2. Candidate Generation

| Requirement | Evidence | Status |
|---|---|---|
| Method summaries OMNIA (C), Two-hop rules (R), OMNIA+ (C∪R) equal the archive, and C∪R = C + R − both | checks "OMNIA (C) total", "Two-hop rules (R) total", "OMNIA+ (C∪R) total", "\|C∪R\| = \|C\| + \|R\| − \|both\|" in every scope with candidates | PASS |
| Filters All / Clustering only / Rules only / Both methods: counts equal the archive | checks "filter …" | PASS |
| First page of a hub scope shows every provenance class (United Kingdom: 17 both / 17 clustering-only / 16 rules-only) | ledger A1. Production API verified after the backend deploy | PASS |
| Clustering view: shared pattern named, real members (size ≥ 2), members that propagate the relation, blue edges, multiple clusters selectable | checks "cluster shared pattern named", "cluster has real members", "blue shared-pattern edges drawn", "second cluster selectable" (`*_cluster_evidence.png`) | PASS (after ledger A7) |
| Two-hop rule view: expression r1(x,z) ∧ r2(z,y) ⇒ r3(x,y), recorded support and confidence, "not the probability that this candidate is correct", orange observed path | checks "rule expression …", "confidence stated as not a probability", "orange two-hop path edges drawn" (`*_rule_evidence.png`) | PASS |
| A "both methods" candidate opens on its clustering evidence; "Highlight on graph" on the rule card switches to the orange path | `NELL_20` (12 both-only candidates) | PASS |

## 3. Structural Filtering

| Requirement | Evidence | Status |
|---|---|---|
| Retained / Filtered out counts and the batch summary equal the archive; the selected record's decision agrees with its d and τ (3 decimals) | checks "retained", "filtered out", "batch summary shown", "filter … count", "Retained: decision consistent with d and τ", "Filtered out: decision consistent with d and τ" | PASS |
| Observed edges grey, retained dashed green, filtered-out dashed red; the selected edge is emphasised and its arrowhead stays in proportion | checks "observed edges grey", "green dashed retained edges drawn", "red dashed filtered-out edges drawn", "selected … edge emphasised (thicker)" (recorded stroke rgb(185,28,28), 4.8 px). Arrowhead fix: ledger A16 | PASS |
| d/τ bar: the marker sits left of τ for retained, right of τ for filtered out | `*_structural_*_selected.png` | PASS |

## 4. Semantic Validation

| Requirement | Evidence | Status |
|---|---|---|
| Plausible / Implausible / Uncertain counts equal the archive (embedding-RAG layer) and sum to Retained | checks "retained sent to the LLM", "plausible", "implausible", "uncertain", "plausible + implausible + uncertain = retained", "filter … count", "plausible/implausible edges drawn" | PASS |
| The selected candidate shows its verdict; no fabricated confidence or probability number anywhere | checks "selected Plausible candidate shows verdict Plausible", "selected Implausible candidate shows verdict Implausible", "no fabricated confidence/probability number" | PASS |
| The retrieved KG facts (k = 2) are shown separately from the LLM explanation | visual review of `*_semantic_*_selected.png` (not an automated check); content verified for every record by `SEMANTIC_VALIDATION_AUDIT.md` | PASS |
| A plausible verdict is not an acceptance ("only your review adds a triple to the graph") | right panel text | PASS |

## 5. Graph Refinement

| Requirement | Evidence | Status |
|---|---|---|
| The queue holds the retained candidates; nothing is decided before review; Accept + Reject update the counts; the accepted triple is drawn solid green; Undo removes the last decision | checks "review queue = retained", "pending = retained before any decision", "decided = 0", "after accept + reject: decided 2", "after accept + reject: pending retained − 2", "accepted triple drawn solid green", "Undo removes the last decision" (7 named scopes with retained candidates) | PASS |

## 6. Wording

The banned list (`final-audit.spec.ts::BANNED`) was checked on every stage of every scenario: "Incident cohort",
"Assessments available", "Select a candidate triple to continue", "Score: 1", internal arm and pool names
(`diverse_regions`, `A0_cluster`, `RULE_only`, `V1_matched`, `scoring_pool`, `LIVE_LOCAL`), `undefined` and `NaN`.
**0 hits locally.** The previous production frontend showed "Incident cohort" (baseline run
`browser_results_production_before/WD_01.json`).

## 7. Graph usability

| Item | Status | Note |
|---|---|---|
| The first view is capped at 40 observed nodes; "N more reachable within 1 hop" and the 1/2/3-hop control are shown | PASS | header text checked in every scenario |
| Large hubs (Moscow 114, United Kingdom 258) | PARTIAL | At "Fit graph", Structural and Semantic draw up to 50 candidate edges around one hub, and the labels are too small to read. Selecting a row emphasises its edge. Zoom, Fit graph and the Graph Explorer are available. There is no automatic zoom on selection in these stages, so the population view stays visible (ledger A11) |
| Node badges (+N hidden neighbours) can overlap edge labels in very dense clusters (e.g. families (amphibian), cluster of 10) | PARTIAL | cosmetic; the graph can be dragged and zoomed |
| Minimap appears above 40 nodes | PASS | |

## 8. Mobile (390×844)

There is no horizontal overflow on the landing page or the Generation stage. On Structural, **Next** is reachable and
changes the stage (`EDGE_mobile` 3/3). The four-column stepper wraps its labels onto two lines. The graph remains usable
with touch zoom, but at this width the demo is best presented on a laptop. **Status: PASS (functional), PARTIAL
(presentation).**
