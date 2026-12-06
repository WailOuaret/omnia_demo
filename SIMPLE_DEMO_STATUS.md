# SIMPLE_DEMO_STATUS — simple demo, full-screen graph and completion summary

**Status (2026-12-06): implemented and verified locally; not yet deployed.**
- Production still runs the graph-exploration release (`d943338`).
- Deployment goes through the Cursor handoff `CURSOR_DEPLOY_SIMPLE_RELEASE.md`, backend first, then frontend.
- Gate **U21** (production preview) stays open until that is done. Do not call this release live before then.

## What was built

| Area | Result |
|---|---|
| Simple default flow | Plain wording (Selected entities, Graph region, Top-ranked / Stored candidates, Clustering / Rule-based evidence). One disclosure line. Diagnostics moved to (i). Advanced options and More menus. Original cover and Get Started untouched. |
| Region selection | Selected entities / Visible neighbourhood / Selected nodes; "Use selected nodes"; the stale banner "Region changed — update candidates" (old list kept and marked). |
| Full-screen graph | The same mounted React Flow instance, store, positions and camera (CSS fixed layer + native Fullscreen API on click, CSS fallback). Drawers on demand. Escape order: dialog first. Focus, scroll and scroll-lock restore. Works in all stages and on the summary. |
| Stage inspectors | Structural: raw distance, "Filtering decision not recorded", no gauge. Semantic: verdict first, raw text collapsed, "Retrieved context not recorded". Review buttons only in Graph Refinement. |
| Completion summary | Heading, cards, Original vs refined (side by side / overlay, differences only, full screen), Compare OMNIA / OMNIA+, stacked bars plus table, "Your review" row, changes tabs with paging, search and reveal, JSON/CSV regional export, next actions. |
| Exact accounting | New read-only `POST …/comparison-summary` and `…/comparison-export`. Sets come from the full imported population; null ≠ 0; final unique session additions. See `COMPARISON_ACCOUNTING_AUDIT.md`. |
| Guided scenarios | 1: original graph first → candidates → evidence → structural → semantic → review → summary (plus the separate NELL23K complete-chain example). 2: CoDEx-M review → summary → recorded adaptation. "Scenario paused / Resume guide" appears when the attendee navigates away. |

## Verification (local, real archive)

| Suite | Result |
|---|---|
| Backend ICDE tests | **90 passed** (12 new comparison tests) |
| Selector unit tests | **32 passed** (9 new) |
| Type-check + build | 0 errors |
| Browser e2e | **21 passed** (6 new: full screen ×2, stale region, summary, mobile, deep link / reload / back-forward) |
| Legacy Python suites | 77 passed, 1 skipped, 2 failed: identical to the baseline (COVID-Fact data files absent) |
| Screenshots | 33 real captures at 1440 / 1920 / 768 / 390 and 200 % zoom, 0 failed |
| Network | capture journey: 0 external, 0 compute / forbidden requests |

Gate-by-gate status: `ACCEPTANCE_MATRIX_SIMPLE.md`.
- PARTIAL: U18 (no automated contrast or screen-reader audit) and U19 (no long-task profiling, no remote numbers).
- NOT DONE: U21 (deployment).

## Changed paths

Backend (additive):
- `backend/app/icde_archive/store.py` (`in_scope`, `scope_fingerprint`, `comparison`)
- `backend/app/icde_archive/app.py` (two routes)

Frontend:
- `frontend/src/icde/` — `IcdeWorkspace.tsx`, `store.ts`, `selectors.ts`, `archiveApi.ts`, `archiveTypes.ts`, `icde.css`, new `layout.ts`
- `frontend/src/icde/components/` — new `GraphToolbar.tsx`, `GuideBar.tsx`, `SummaryView.tsx`; changed `IcdeGraph.tsx`, `ScopePanel.tsx`, `CandidatePanels.tsx`, `StepViews.tsx`, `DatasetPicker.tsx`, `RefinementView.tsx`

Tests:
- `tests/test_icde_comparison_summary.py`
- `frontend/scripts/test-icde-selectors.mjs`
- `frontend/e2e-archive/*.spec.ts` (new `icde-simple-fullscreen.spec.ts`)
- `frontend/playwright.icde-archive.config.ts`

Tools:
- `frontend/scripts/capture-simple-demo.mjs`
- `scripts/measure_comparison_summary.py`

Deploy:
- `docker-compose.archive.yml` (image tag `simple-release`)

Docs:
- this file
- `UX_CHANGE_LOG.md`
- `ACCEPTANCE_MATRIX_SIMPLE.md`
- `COMPARISON_ACCOUNTING_AUDIT.md`
- `DEMO_WALKTHROUGH_SIMPLE.md`
- `RELEASE_ROLLBACK_SIMPLE.md`
- `CURSOR_DEPLOY_SIMPLE_RELEASE.md`

Evidence:
- `icde_evidence/simple_release/` (test logs, screenshots and manifest, network summary, summary performance)
- the public-safe ZIP `OMNIA_ICDE_SIMPLE_RELEASE_EVIDENCE_20261206.zip`, kept next to this worktree; it is not committed

Not changed:
- archive data;
- legacy app and `paper-demo` files;
- the scientific method, claims, title, authors and datasets;
- `vercel.json`;
- no new dependency, database migration or graph renderer.

## Before / after

- Before: `icde_evidence/graph_release/screenshots/` (graph-exploration release in production).
- After: `icde_evidence/simple_release/screenshots/` (manifest lists what each image shows).

## Known limitations (honest)

- The summary panes draw the workspace's current observed view. The counting region is frozen at Explore candidates. Expanding afterwards changes the drawing, never the counts.
- The optional stage scrubber (Original → Proposed → … → Reviewed) was not added. The four stages and the summary cover the same story with real records.
- The native Fullscreen API cannot be exercised in headless Chromium; the CSS full-screen path (always applied) was tested. Check native full screen by eye in the preview.
- Missing HPC artifacts stay as before (`MISSING_HPC_ARTIFACTS.md`). Example: the WD-singer guided case has no recorded TransE score, shown as unavailable.
- `test_backend_api.py` must be run with a real stdin (`< NUL`): the agent shell's invalid handles make its subprocess spawn fail.

## Deployment

| Step | State |
|---|---|
| Backup of production code | done: tag `backup/icde-pre-simple-fullscreen-20261206` (= `d943338`) |
| Commit on `release/icde-simple-fullscreen` | done locally (see `git log d943338..HEAD`) |
| Push to `artifix` | **not done** (Cursor, step 4) |
| VPS image `simple-release` | **not done** (Cursor, step 5) |
| Vercel preview + checks | **not done** (Cursor, step 6) |
| Promotion + production checks | **not done** (Cursor, step 7) |
| Previous production (rollback) | Vercel `dpl_E1ognUt24aNdGm2UAFxuKif1rEs7`; VPS image `omnia-icde-archive:graph-release` |
