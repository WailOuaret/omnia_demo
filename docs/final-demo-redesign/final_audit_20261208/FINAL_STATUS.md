# OMNIA+ — final status of the conference demo audit (2026-12-08)

- **Production**: https://omnia-plus-demo-lac.vercel.app (frontend `omnia-plus-demo-hhfxkxjcr`, commit `a587530`) →
  VPS image `omnia-icde-archive:final-audit-20261208` → archive `9117623da0c8a674` (compute disabled).
- **Manuscript**: `OMNIAplus_main_revised.tex`, read-only. **No result was invented, no test label was used,
  and no historical archive was modified.**

## 1. Summary

| # | Area (spec §) | Status | Evidence |
|---|---|---|---|
| 1 | Production version verified before and after | PASS | `DEPLOYMENT_AND_ROLLBACK.md`; health = `9117623da0c8a674` before and after |
| 2 | Paper-to-implementation matrix | PASS. 2 PARTIAL rows (τ calibration evidence, 27 label gaps), 1 DIFFERS (2,000-candidate cohort), live adaptation BLOCKED | `PAPER_TO_IMPLEMENTATION_MATRIX.md` |
| 3 | All-entity coverage (every entity of both datasets) | PASS: 0 count mismatches, 0 search failures (10,282 + 22,925 entities) | `ALL_ENTITY_COVERAGE_WD_SINGER.csv`, `ALL_ENTITY_COVERAGE_NELL23K.csv` |
| 4 | ≥ 20 browser-tested scopes per dataset, named scopes included | PASS: 24 + 24 scopes, including Moscow, United Kingdom, Argentina, Violeta Parra, dogs, flowers, window, baseball, moths, families | `SUGGESTED_ENTITY_JUSTIFICATION.md`, `BROWSER_TEST_RESULTS.json` |
| 5 | All stages, with and without a selected row; Next advances the full population | PASS: 44/44 scopes with candidates; 24 pressed Next with a row selected, 20 without | check "Next advances the full population (not one candidate)" |
| 6 | Clustering view (blue edges, real members, multiple clusters) | PASS after fix A7 | `UI_UX_AUDIT.md` §2 |
| 7 | Two-hop rule view (orange path, expression, support, confidence "not a probability") | PASS | `UI_UX_AUDIT.md` §2 |
| 8 | Method summaries C / R / C∪R and filters | PASS | `UI_UX_AUDIT.md` §2 |
| 9 | Structural colours and threshold verification | PASS: 4,000/4,000 distances recomputed, 0 violations. τ calibration evidence is weak (PARTIAL, stated) | `THRESHOLD_VERIFICATION.md` |
| 10 | Semantic colours and RAG audit | PASS: 1,342 + 297 records, 0 mismatches. 27 label gaps and recorded LLM errors are documented | `SEMANTIC_VALIDATION_AUDIT.md` |
| 11 | Wording cleanup | PASS: 0 banned phrases on any stage (the previous production showed "Incident cohort") | `UI_UX_AUDIT.md` §6 |
| 12 | Graph usability | PARTIAL: dense hubs (Moscow, United Kingdom) are hard to read at "Fit graph" (ledger A11) | `UI_UX_AUDIT.md` §7 |
| 13 | Genuine embedding adaptation | PASS locally (10/10 checks: session, immutable checkpoint, Undo, Reset, determinism). Public live adaptation **BLOCKED**: the archive VPS is compute-disabled (no torch, no checkpoint, `/adapt` refused) | `EMBEDDING_ADAPTATION_VERIFICATION.md` |
| 14 | Exceptional cases (empty scope, all filtered, API failure, stale answer, deep links, refresh/history, dataset switch, two sessions, mobile) | PASS (9/9 edge tests locally, on the preview and on production) | `UI_UX_AUDIT.md` §1, §8 |
| 15 | Screenshots per scenario and stage + index | PASS: `evidence/screenshots*/{landing,wd-singer/ID,nell23k/ID,adaptation,evaluation,mobile}` | `SCREENSHOT_INDEX.csv` (0 missing files) |
| 16 | Issue ledger | PASS: 17 audit issues (A1–A17), 5 carried over (B1–B5) | `ISSUE_RESOLUTION_LEDGER.md` |
| 17 | Deploy VPS backend (with rollback) | PASS | `DEPLOYMENT_AND_ROLLBACK.md` |
| 18 | Deploy Vercel frontend (preview gate, promote, rollback) | PASS | same |
| 19 | Push to `agencyartifix/omnia-plus-demo` | PASS (feature branch) | same |
| 20 | Push to `WailOuaret/omnia_demo` | **BLOCKED**: HTTP 403, the machine's GitHub credential (`agencyartifix`) has no write access | same |
| 21 | Re-test production after deploy | PASS: **57/57 tests, 2,169/2,169 checks** against https://omnia-plus-demo-lac.vercel.app (final build `a587530`); the first promotion (`82fc2a6`) also passed 57/57. The only console error is the 503 that the API-failure test injects on purpose | `browser_run_production.log`, target `production` in `BROWSER_TEST_RESULTS.json` |
| 22 | ZIP with SHA256SUMS, no secrets | PASS (secret scan in `scripts/final_audit_package.py`) | `OMNIAplus_Final_Conference_Demo_Audit_20261208.zip` |

## 2. Browser test totals

| Run | Target | Tests | Passed | Checks passed / failed |
|---|---|---|---|---|
| `local` (first full run) | Vite dev server + local archive server | 57 | 52 | 2,158 / 5 |
| `local_rerun` (after fixes) | same | 8 | 8 | 413 / 0 |
| `local_final` (local with the re-runs) | same | 57 | **57** | 2,164 / 0 |
| `preview_dpyenos34` (stopped; superseded by the arrowhead fix) | Vercel preview + production API | 11 | 11 | 153 / 0 |
| `preview_bqxfye4zr` (gate before the first promotion) | Vercel preview + production API | 22 | **22** | 639 / 0 |
| `production_dzql9f1o3` (first promotion, `82fc2a6`) | https://omnia-plus-demo-lac.vercel.app | 57 | **57** | 2,163 / 0 |
| `preview_hldaiutvw` (gate before the second promotion) | Vercel preview + production API | 10 | **10** | 521 / 0 |
| **`production` (final, `a587530`)** | https://omnia-plus-demo-lac.vercel.app | 57 | **57** | **2,169 / 0** |
| `production_before` (baseline, stopped) | previous production frontend | 11 | 6 | 54 / 26 |

There are 57 tests: 24 WD-singer scopes, 24 NELL23K scopes and 9 edge cases. 1,572 screenshots are indexed in
`SCREENSHOT_INDEX.csv`, with 0 missing files. Every production record reports archive `9117623da0c8a674`.

The first full local run had 5 failing scopes (WD_05, WD_07, WD_13, NELL_10, NELL_20):
- 4 came from the evidence auto-focus defect (ledger A7), now fixed in code;
- NELL_20 came from the test not pressing "Highlight on graph" for a both-methods candidate (a test fix).

All 5 pass when re-run (`local_rerun`). The production-before run, against the old frontend, failed on deep links,
refresh restore, session isolation and the "Incident cohort" wording; it was stopped once the backend was redeployed.

## 3. What changed in this audit (code)

| Commit | Change |
|---|---|
| `dc2a516` | `mix` interleave of hub lists (A1); all-filtered stages keep their panel and Next (A2); true-zero wording (A3); deep-link scope (A4); emphasised selected edges (A5); τ and d to 3 decimals (A6); evidence auto-focus for already-read rows (A7); Wikimedia project items removed from suggestions (A8); default node cap 40 (test updated); Playwright audit suite and verification scripts |
| `82fc2a6` | Arrowheads of emphasised edges kept in proportion (A16) |
| `a587530` | d and τ to 3 decimals in the refinement inspector and the edge tooltip (A17); browser check added; collector merges re-runs |
| docs commit | this folder, `OMNIAplus_Cursor_Final_Remaining_Tasks.md` |

## 4. Open items (owner: see `OMNIAplus_Cursor_Final_Remaining_Tasks.md`)

1. Push to `WailOuaret/omnia_demo` with the owner's credential (R1).
2. **Both GitHub repos are public.** The pushed branch contains the HPC username and hostname, and local Windows
   paths, in docs and HPC logs. These were already present before this audit; there are no credentials. Scrubbing
   them is the owner's decision (R2).
3. Three backend tests assert pre-cohort archive behaviour; they already failed at `30c8d8e` (R3).
4. Old `e2e-archive` suites are stale; `e2e-audit` supersedes them (R4).
5. Public live adaptation needs a separate CPU service (R5, BLOCKED by design).
6. Graph readability on hubs and the mobile presentation (R6, R7, PARTIAL).

## 5. Warning about concurrent deployments

Earlier today Cursor also deployed this project: archive `9117623da0c8a674`, frontend `omnia-plus-demo-9hpmcl6xm`.
This audit's deployment replaced that frontend and backend image. Rollback targets are in
`DEPLOYMENT_AND_ROLLBACK.md` §2. Anyone deploying next must start from commit `a587530` or later, or the fixes A1–A17
will be lost.
