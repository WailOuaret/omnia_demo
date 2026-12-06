# Graph exploration release — acceptance (G01–G20)

Branch `release/icde-graph-exploration` (from `release/icde-archive` @ `0171755`, backup tag `backup/icde-release-pre-graph-20261205-1730`).
Archive `6250d0663c3e03ec` (campaign `demo_readiness_20261201`, seed 42, B=200, P=10,000) — unchanged, hashes verified at startup (`health.status = OK`).
Local runs: Windows 11, Python 3.14.3, Node 22.17.1, Chromium (Playwright 1.59), archive service on `127.0.0.1:8012` (8011 was occupied by an older local process, left untouched).

**Status legend:** PASS = automated test passes; PARTIAL = implemented, only part of the requirement is covered by an automated test (gap listed); NOT RUN = needs the deployed preview/production.

| ID | Status | Evidence (test → file) | Notes / remaining gap |
|---|---|---|---|
| G01 | PASS | `test_g01_one_hop_fills_cap_and_counts_are_exact`, `test_g01_seeds_never_silently_dropped`, `test_g01_real_defaults_and_hard_caps` (tests/test_icde_graph_exploration.py); `graphConfig.ts`; `resetView` | One hop now fills the 60-node default (was capped at 24). Caps outside 1..200 / 1..400, hops > 3, > 20 seeds, seeds > node cap, unknown relation → 422. Hard canvas cap 200/400 across all layers. |
| G02 | PASS | `test_g02_search_is_full_graph_and_ids_verbatim` (10 datasets: browse total = manifest entity count; WN18RR `08524735` kept as a string; no-result query) | Duplicate-label badge is the V3 search behaviour (unchanged). |
| G03 | PASS | `test_g03_exact_pairs_no_cartesian_product`, `..._self_loop_once_...`, `..._parallel_relations_...`, `test_g03_invalid_or_empty_selection_never_broadens` (6 cases); e2e asserts every `/expansion` body is exactly `[{P1412, in}]` | Synthetic fixture: out r1, in r2, out r2, in r1, parallel r3, reverse edge, self-loop, hub with 120 neighbours. |
| G04 | PASS | `test_g04_preview_counts_match_independent_recount`, `test_g04_filtered_preview_reports_the_unfiltered_total`, `test_g04_incidence_counts_reconcile_with_neighbourhood`; e2e `G04 the +n badge…` (badge = 4,024 − drawn) | Group neighbour counts are shown as non-additive; self-loop counted once in unions. |
| G05 | PASS | `test_g05_hub_pages_complete_and_deterministic` (3 pages, 120 triples), `test_g05_cursor_is_bound_to_node_and_selection`, `test_g05_real_hub_three_pages_stable` (CoDEx-M English, 144 triples, all verified observed), `test_g05_real_self_loops_once` | Stale/foreign cursor 409, malformed 422, version mismatch 409. |
| G06 | PASS | unit `G06 pages accumulate…`, `G06 a page whose endpoint is already drawn…`, `G06 accept limits…`; backend `test_g06_page_with_no_new_node_but_new_edge`; e2e `G05/G06 exact-pair paged expansion…` (60 → more → more, never replaced) | |
| G07 | PASS (box select: PARTIAL) | unit `G07 collapse keeps nodes another owner reaches…`, `G07 orphaned branches in a cycle…`; e2e collapse → 60, Back → restored | Found and fixed: an orphaned branch kept itself alive (its owner is its own endpoint). Box selection is React Flow's V3 behaviour, not re-tested here. |
| G08 | PASS | `test_g08_two_hop_fanout_bounded`; unit `G08 page plan…`, `G08 protected items that cannot fit…`, `G08/G09 observed selection…` | Manual expansion has no depth limit (only hop 1–3 for automatic traversal). Protected overflow is reported, never drawn partially. |
| G09 | PASS | unit `G09 displayed scope equals the drawn observed nodes…`; backend `test_g09_scope_entity_limit_refused_not_truncated`; ScopePanel definition + dirty label | Scope is derived from the same `selectObserved` the canvas uses; no sort+slice. |
| G10 | PASS | `test_g10_overlay_is_first_k_archived_ranks_per_arm` (3 datasets × K 0/5/10/15, recomputed from parquet), `test_g10_single_arm_list_is_that_arms_topB_only`; e2e `G10 overlay…` | Overlay endpoint has no offset input: the table page cannot change it. Single-arm lists now use that arm's own top-B. |
| G11 | PARTIAL | unit `G11 hidden evidence node is shown temporarily…`; screenshot 12 (recorded rule path) | No automated e2e for "candidate outside draw cap" beyond the protected-selection unit test. |
| G12 | PARTIAL | V3 side-by-side code + per-arm filter of the server overlay; screenshot 13 | No new automated event-storm test. |
| G13 | PASS | V3 e2e `graph positions are stable across stages`, `both scenarios…`; unit `refined graph excludes…` | |
| G14 | PASS (server timeout: PARTIAL) | e2e `G14 dataset switch while the expansion dialog is open…`; `applyExpansionPage` identity checks; op tokens | Retry UI exists; a forced server timeout is not e2e-tested. |
| G15 | PARTIAL | e2e keyboard (Shift+F10 menu, arrow keys, Enter, Tab trap, Escape), mobile 390 bottom sheet + no horizontal scroll; screenshots 390/768/1440 | 200 % zoom, reduced-motion and screen-reader checks not run. 1920 not re-captured. |
| G16 | PASS | `test_g16_session_ownership_token`, `test_g16_session_quota`, V3 `test_session_rules`, `test_sessions_isolated_resumable_and_scoped`; e2e `G16 session export is owner-only` | Token only as header; stored as SHA-256; wrong token = unknown session. Archive hashes unchanged (V3 integrity tests). |
| G17 | PASS | V3 `test_every_dataset_reads_at_capability_level` (10), CoDEx-L hub in G01/perf; missing tracks stay missing (V3 tests) | |
| G18 | PASS (local + remote) | Local gate tests; prod health `compute=disabled` / modules `[]`; legacy `/api/icde/v1` → 410 via Vercel→VPS; Playwright prod compute refused + 0 research hosts on cover route | Origin allowlist left unset on VPS (defaults). |
| G19 | PASS (local API) / PARTIAL (remote) | Local `graph_performance.json`; remote smoke: overview/neighborhood/expansion answered on VPS through Vercel without errors | Browser frame/long-task metrics still not measured; formal remote p95 file not written this deploy. |
| G20 | PASS (remote smoke + e2e) | Preview `omnia-plus-demo-odz8ego6k…` then prod `omnia-plus-demo-lac.vercel.app`; Playwright **15 passed** on production | Visual pile-up CSS fix is in the promoted build; optional screenshot recapture deferred. |

## Counts (this release, local)

| Suite | Command | Result |
|---|---|---|
| Archive backend | `python -m pytest tests/test_icde_archive.py tests/test_icde_graph_exploration.py -q` | **78 passed** (44 V3 + 34 new) |
| Selector unit | `cd frontend && node scripts/test-icde-selectors.mjs` | **23 passed** (10 V3 + 13 new) |
| Browser e2e | `cd frontend && FRONTEND_BASE=http://127.0.0.1:8011 npx playwright test -c playwright.icde-archive.config.ts` | **15 passed** (8 V3 + 7 new) |
| Typecheck + build | `npm run build` (tsc + vite) | 0 errors |
| Legacy suites | `pytest tests/test_backend_api.py tests/test_backend_units.py tests/test_demo_backend.py tests/test_icde_api.py tests/test_covidfact_status.py` | 77 passed, 1 skipped, 2 failed — both `test_covidfact_status` data-availability checks (raw COVID-Fact / CoDEx sample files absent from this worktree's `data/`). No legacy module changed (`git diff` of `backend/app` outside `icde_archive` is empty). |

Logs: `icde_evidence/graph_release/test_logs/`.

## Deliberate test changes (contract changes, not test-fitting)

- `test_every_dataset_reads_at_capability_level`: `displayed_nodes <= 40` → `<= 60` and `displayed_edges <= 120`. The old bound encoded the 24-neighbour one-hop cap that §3.3 requires removing.
- Session tests send `X-Session-Token` (sessions are now owner-only, §5).
- Selector tests build the model from `selectObserved(...)` (new canonical input); the cap test asserts `overlayRowsSkipped` because optional overlay rows are now skipped whole instead of evicting observed nodes.

## Defects found and fixed during verification

1. **Node cards stacked at the origin** (reproduced locally on the pre-release `release/icde-archive` code path; the same CSS ships in the current public build, which was not checked remotely from here): the legacy global `node-enter` animation keyframes `transform` with `fill-mode: both`, overriding React Flow's inline `translate()`. Fixed in `icde.css` with an opacity-only fade scoped to the workspace.
2. Preview leaked a self-loop into an `in` group when the view filter was `out`.
3. Orphaned expansion branches could keep themselves (or each other, in a cycle) alive after a collapse.
4. Placement fallback was not collision-checked (236 overlaps at 192 nodes); now a bounded, checked scan.
5. Vercel sent unmatched `/api/*` to the SPA (HTML 200). Now every `/api/*` goes to the archive service, which refuses non-archive paths with 410.
