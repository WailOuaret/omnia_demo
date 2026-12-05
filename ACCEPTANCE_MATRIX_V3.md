# Acceptance matrix V3 — recorded HPC results only

Status words:

- **PASS**: implemented and verified on the real archive service and app.
- **PASS (data)**: passes; part of the content is a missing HPC artifact, shown as missing.
- **PARTIAL**: a named part has no automated evidence.
- **BLOCKED**: none.

V2 results (33 API tests, 32 browser checks) are not reused here; every number below comes from a V3 run.

Logs:

- `.icde_logs/v3_pytest_archive.log`: 41 passed.
- `.icde_logs/v3_selectors.log`: 10 passed.
- `.icde_logs/v3_e2e_archive.log`: 4 passed.
- `.icde_logs/v3_capture.log` and `icde_evidence/v3/screenshots/capture_checks.json`: 50/50 checks.
- `icde_evidence/v3/performance_archive.json`.
- Legacy runs: `.icde_logs/v3_post_*.log`.

| ID | Requirement (short) | Status | Evidence | Gap |
|---|---|---|---|---|
| A01 | Old routes unchanged with the flag off; rollback; no deployment | PASS | `?icde=0` redirects to `/paper-demo` (CAP). With the flag off, the legacy backend answers 404 for `/api/icde/v1/health` and `/api/icde/archive/v1/health`. `test:regression`, `test:live-mode`, `test:overrides` and `test:real-demo` give identical OK/FAIL lines to the pre-work baseline. Legacy Playwright: 8 passed / 8 failed, the same failing tests as before any ICDE work (`baseline_playwright.log` vs `v3_post_playwright_legacy.log`). CODE_AUDIT_V3.md: 197 legacy files byte-identical to main 1840405. Nothing pushed or deployed. | Pre-existing legacy failures are unchanged, not fixed |
| A02 | Ten verified manifests; explicit missing list; corruption fails | PASS | PY `test_catalog_lists_ten_datasets…`, `test_changed_archive_file_is_reported`, `test_malformed_manifest_is_unavailable_not_served`, `test_corrupted_import_file_gives_409`. CoDEx-L lists its 8 missing files (MISSING_HPC_ARTIFACTS.md #12–19). | — |
| A03 | Search exact strings, duplicates, pagination, keyboard, errors, stale/debounce, A→B→A | PASS | CAP: same-label Nena (Q153996, Q739570), no match, stale Enter ignored, keyboard choice, A→B→C→A→C race with delayed answers. E2E 3. | — |
| A04 | Multi-seed, box select, expansion preview with counts, pin/isolate/collapse/restore, edge inspector, stable positions, hard caps | PARTIAL | CAP: context menu, preview with exact counts, apply adds observed neighbours, positions stable across stages, method and drag. SEL: caps count every drawn element; parallel, reverse and self-loop edges. S05a–c. | Pin, collapse and shift-drag box selection are implemented but have no automated check |
| A05 | Scope freeze and exact archive retrieval; no generation; no hidden labels | PASS | PY `test_scope_query_equals_independent_filter` (head/either/both × top-B/pool on 3 datasets), `test_scope_echo_and_relation_filter`. The client discards mismatched echoes. Suggestions come from archived ranks only. | — |
| A06 | Archived ranks and membership; overlay K independent; no fabricated source | PASS | PY membership and global-rank equality in the scope test; SEL overlay test; S03 ("OMNIA+ only", "OMNIA not in stored pool", "global #7"). | — |
| A07 | Same selection and graph across stages; explicit track switch; counts reconcile; no fabricated gate | PASS | CAP: positions stable; structural track switch and back-to-candidate; counts from full scope. SEL stage summary. Stage strip shows availability, not a gate. | — |
| A08 | Exact archived TransE row, score, threshold, checkpoint; missing ≠ filter; sample browse; no local reproduction | PASS (data) | PY `test_structural_join_is_exact_and_never_claims_a_keep_decision`. CAP structural checks. S06. | The keep flag per row was not saved, and the rule applied to saved rows does not reproduce the recorded n_kept (9 MISMATCH rows). It is shown as "not recorded". Only 11/1800 V1 top-200 rows have TransE |
| A09 | Archived prompt, verdict, raw; no gate claim; WN18RR warning; failures; no Ollama | PASS | PY `test_semantic_join_exact_and_wn18rr_identifiers_kept_verbatim`; CAP semantic check (verdict, model, verbatim answer); S07. No Ollama request in 499 page requests. | Retrieved context was not recorded by the campaign (stated in the UI) |
| A10 | Accept/reject/uncertain/correct, duplicates, invalid, observed, one edge, undo/reset/export, isolation, revision | PASS | PY `test_session_rules`, `test_sessions_isolated_resumable_and_scoped`; SEL one logical edge, refined graph; CAP decisions, refined graph without rejections, undo, export link. Tabs are isolated by default (`sessionStorage`); "Resume last session" is opt-in. | Same-tab reload reattachment was not re-checked in the V3 browser run (the API resume is tested) |
| A11 | Recorded adaptation playback immutable; exact sources; no update; session does not change records; local records excluded | PASS (data) | PY `test_recorded_adaptation_is_immutable_and_candidate_level` (records.json sha unchanged after decisions; AP check; reviewed ∩ probes = ∅; declines present). CAP decline in red; session revision unchanged. S09, S09b. Local −0.76 / +1.41 pp results are not in the archive. | V5 `calibrated_signed` (+3.80 pp) is aggregate-only; the paper's +2.09 pp has no local source (MISSING #1–2) |
| A12 | Strict pairs; null ≠ zero; real zero; negatives; chart, table and CSV agree; S7 separate; AP distinct | PASS | PY `test_evaluation_strict_pairs_zero_and_missing` (FB15K-237 = 0, declines NELL23K, FB15K-237-50, FB15K-237, CSV rows); CAP (10 matched, 7 higher, 3 lower; sparse 5/3/2; CoDEx-L S7 missing); S11. | — |
| A13 | Backend down, corrupt or malformed, read retry, no stale archive, offline CPU demo, compute denied | PASS | PY integrity tests and 410 refusals; CAP archive-down notice with Retry and no data (S15); the service is CPU-only and loopback, with no model weights or daemon used. | The internet connection was not physically cut; the gate shows 0 non-loopback requests |
| A14 | 390/768/1280/1440/1920, 125 % zoom, keyboard, reduced motion, no offscreen UI, real screenshots | PASS | CAP: overflow 0 at all five widths and at 125 %; graph in the first screen at 390/768; focus outline; arrow keys in radio groups; reduced motion; S13_*, S14. | 200 % text scaling and screen-reader use not tested |
| A15 | p50/p95 with n ≥ 20, memory, caps and paging, no production claim | PASS | `icde_evidence/v3/performance_archive.json`: cold start to health 2.4 s; RSS 119 MB at start, 539 MB with 4 datasets loaded. API p95 ≤ 105 ms for every operation, CoDEx-L 2-hop included. Selection in the browser: p50 51 ms, p95 63 ms (n = 24). | Local laptop numbers only |
| A16 | Both guided scenarios, free exploration, all ten datasets, disconnected, no hidden live fallback | PASS | CAP scenario 1 and scenario 2 flows; "all ten datasets … at capability level"; E2E 1; PY `test_every_dataset_reads_at_capability_level` × 10. | Gate-based offline proof (see A13) |

Additional V3 gates:

| Gate | Result |
|---|---|
| Archive service imports no research, torch, LLM or V2 live module (clean process, every route exercised) | PASS (PY) |
| Direct compute and legacy requests refused (`/candidates/live`, `/structural/score`, `/semantic/run`, `/ollama`, `/sessions/*/adapt`, `/jobs`, `/api/icde/v1/*`, `/api/pipeline/*`) | PASS: 410 (PY, E2E) |
| Page requests during the full capture | 499: 0 forbidden, 0 off-allowlist, 0 external |
| Archive files unchanged after use | PASS: startup sha check OK; records.json sha unchanged after session writes (PY) |
| Ollama | Not used. The Windows Ollama started during V2 is not running; port 11434 belongs to the user's WSL relay, which was left untouched and never contacted |
