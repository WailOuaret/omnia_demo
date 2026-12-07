# Baseline — final demo redesign

Audit date: 2026-12-07. All facts below were checked on this machine, not taken from earlier reports.

## Revisions

| What | Value | How it was verified |
|---|---|---|
| Source baseline | `9c999bc` "Implement MIMOSA-inspired supervisor redesign for the ICDE demo." (2026-12-07 01:19) | `git log`; work continues on branch `feature/final-demo-redesign` in the separate worktree `omnia-demo-icde-local` |
| Baseline tag | `backup/icde-pre-final-redesign-20261207` → `9c999bc` | `git rev-parse` |
| Deployed production | Vercel project `omnia-plus-demo`, deployment `dpl_C4EQMMQYbE5piu1TPhyUoHCBegSH` (target production, created 2026-12-07 01:22), aliases `https://omnia-plus-demo-lac.vercel.app`, `https://omnia-plus-demo-artifix1.vercel.app` | `vercel inspect`; the production `index.html` loads `assets/index-C66rpa-6.js` and `assets/index-D8SFCC6B.css`, the exact files of a local build of `9c999bc` → **production = baseline `9c999bc`** |
| Archive service | paid VPS behind the Vercel `/api/*` rewrite (root `vercel.json`); `archive_id 6250d0663c3e03ec`, `icde_archive_v3`, 10 datasets, mode `archive`, no research or model module loaded | `GET /api/icde/archive/v1/health` over HTTPS through the production alias; the local service reports the same archive id |
| Backend change since the deployed release | none (`git diff c37d53d 9c999bc -- backend scripts/run_archive_server.py` is empty; this work changes no backend file) | `git diff` |
| Frontend dependencies | unchanged since the baseline (`package.json`, `package-lock.json`, `vite.config.ts`) | `git diff` |

The main checkout (`omnia demo`, branch `main`) holds unrelated uncommitted work and private archives; it was not modified. In this worktree the following pre-existing items were left untouched and are never committed: `icde_evidence/simple_release/network_summary.json` (modified), `_fix_stepviews.py`, `_stepviews_old.tsx`, `_track_tail.txt`, `icde_evidence/simple_release/screenshots_preview/`, `icde_evidence/simple_release/summary_performance_preview.json`, `icde_evidence/v3/release_smoke/`, `runtime_data/archive_sessions/` (review sessions written by the running service).

## Why the previous redesign did not improve the interaction

The `9c999bc` redesign changed the look (centred stepper, new labels) but kept the old always-mounted dashboard. The ten symptoms of the 7 December screenshots (spec §2) reproduce on the baseline build and share three causes:

1. **No workflow state.** Every panel decided its own visibility from scattered store fields, so the toolbar (Explore, Candidates, Original, Proposals, Evidence, Refined, Fit graph, Undo, More, Details, Graph Explorer), the empty inspector, region settings and `Next` rendered before a dataset existed (symptoms 3, 4), and stages could look complete after a click on Next (symptom 10).
2. **Two shells.** Guided and free modes used different headers and copies (old labels "Structural Validation", "Graph Refinement", "Full screen" in guided screenshots; new labels in free mode — symptom 8). The difference came from route-specific components, not from caching: the guided tray and the free toolbar were separate trees.
3. **Graph camera and layout without measurement rules.** The fit ran before nodes were measured, the canvas kept a reserved inspector column, and a one-node graph was fitted to the whole canvas (symptoms 5, 7, 9); low-frequency settings lived in nested scrolling panels with horizontal clipping (symptom 6).

Landing and Get Started (symptoms 1, 2) still carried the architecture illustration, a redundant subtitle line, a long start button and step descriptions. The refinement stage exposed a simulated "Regeneration track" tab and was reachable with zero decisions (symptom 10).

## Initial test status (baseline)

| Suite | Result on the baseline |
|---|---|
| Build (`vite build`, same flags as Vercel) | pass — built from `git archive 9c999bc` for the performance comparison; typecheck not re-run on the baseline |
| Unit (`scripts/test-icde-selectors.mjs`) | not re-run on the baseline; its visibility tests covered the replaced `deriveVisibility` selectors |
| API (`pytest tests/test_icde_archive.py tests/test_icde_comparison_summary.py tests/test_icde_graph_exploration.py`) | 90 passed (backend unchanged; re-run on the final tree with the same result) |
| Browser (`playwright.icde-archive.config.ts`, 4 specs) | written for the baseline shell; against the redesigned interface 22 of 26 fail by design because they drive removed controls (`guide-next`, `session-panel`, `tray-*`, `free-explore`, graph-mode radios, "Start Knowledge Completion"). They were replaced by `icde-final-demo.spec.ts` (A01–A35) and `icde-final-regression.spec.ts` (ported regression checks). |
| Baseline performance (same machine, same archive service) | see `test-results/performance.json` and `final-report.md` |
