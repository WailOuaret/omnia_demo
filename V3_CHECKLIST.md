# V3 checklist: defects → implementation → tests → screenshots

Evidence keys:

- **PY**: `tests/test_icde_archive.py` (41 passed). Log: `.icde_logs/v3_pytest_archive.log`.
- **SEL**: `frontend/scripts/test-icde-selectors.mjs` (10 passed).
- **E2E**: `frontend/e2e-archive/icde-archive.spec.ts` (4 passed).
- **CAP**: `frontend/scripts/capture-icde-archive.mjs`, 50/50 checks. Results: `icde_evidence/v3/screenshots/capture_checks.json`.
- **S##**: screenshot `icde_evidence/v3/screenshots/S##_*.png`.

Status words:

- **DONE**: implemented and verified.
- **DONE (data)**: implemented; the remaining limit is a missing HPC artifact.
- **PARTIAL**: part of the requirement has no automated evidence (the gap is stated).

## P0

| ID | Defect | Implementation | Files | Verified by | Status |
|---|---|---|---|---|---|
| P0-01 | Live buttons and local execution in the presentation | Live client removed. `archiveApi.ts` has read and review calls only. The archive service mounts only `/api/icde/archive/v1` and returns 410 for every compute, job, Ollama, adaptation and legacy path. | archiveApi.ts, store.ts, all components, backend/app/icde_archive/app.py | PY `test_compute_and_legacy_routes_are_refused`, `test_archive_service_never_loads_research_or_model_code` (clean process). CAP network gate: 499 requests, 0 forbidden, 0 off-allowlist, 0 external. E2E 1–2. `grep` finds no compute call in `src/icde` | DONE |
| P0-02 | Stale overlay after seed, scope or policy changes | Committed scope is a frozen snapshot, separate from the view. Each request has a key, token, epoch and abort controller. The server echoes the scope and a mismatch is discarded. Early returns invalidate pending requests. | store.ts | CAP "A→B→C→A→C switching with delayed answers…" and "a slower answer for an older scope never replaces…"; E2E 3 | DONE |
| P0-03 | Graph resizes or re-lays out between stages; tiny labels | One persistent canvas outside the stage views. Positions and viewport live in the store and are controlled. Fit happens only on the first graph or an explicit Fit. New nodes go into free slots next to placed neighbours. 13 px labels. | IcdeWorkspace.tsx, IcdeGraph.tsx, selectors.ts | CAP "node positions survive stage and method changes", "dragged node keeps its position", "expansion does not move existing nodes", "evidence focus … without moving"; SEL "stable layout"; E2E 4; S03–S05 | DONE |
| P0-04 | List and graph membership inconsistent | Membership comes from each method's full archived top-B on the server, never from what is drawn. The overlay draws each method's best archived ranks. Counts come from the full scope. | store.py, selectors.ts, CandidatePanels.tsx | PY `test_scope_query_equals_independent_filter` (4 scopes); SEL "overlay … membership is not inferred"; CAP "candidate counts come from the full archived scope" | DONE |
| P0-05 | Structural and semantic views full of unrecorded rows | Exact joins with the S7 TransE pool and the LLM traces. The selected candidate keeps an explicit "not recorded" state. Separate, explicitly chosen track browsers have a way back. The coverage audit is in DATASET_ARTIFACT_AUDIT_V3.md (11/1800 V1 top-200 with TransE; 3 complete chains). | store.py, StepViews.tsx | PY `test_structural_join_is_exact…`, `test_semantic_join_exact…`; CAP structural/semantic checks; S06, S07 | DONE (data) |
| P0-06 | Session decisions and protocol training mixed | "Your review session" (overlay only) and "Recorded adaptation (HPC)" (immutable records) are separate tabs. No learn button. | RefinementView.tsx, sessions.py | PY `test_recorded_adaptation_is_immutable_and_candidate_level`; CAP "choosing a recorded run does not touch the session"; S08, S09 | DONE |
| P0-07 | "Not in training graph" shown before evidence loads | Three states: checking…, verified not observed, observed. Decisions on observed triples are refused (422). | CandidatePanels.tsx, sessions.py | PY `test_session_rules`; S03 | DONE |
| P0-08 | Missing values coerced to zero; mixed-run grouping | Strict pairs are built at archive build (same version, seed, B, P, eligible). Arithmetic is nullable. Recorded and recomputed values sit side by side. Chart, table and CSV share the same pairs. | build_icde_archive.py, EvaluationView.tsx, selectors.ts | PY `test_evaluation_strict_pairs_zero_and_missing`; SEL "nullable arithmetic"; CAP evaluation checks; S11 | DONE |
| P0-09 | Backend down: empty graph and model-service instructions | An explicit "archive service not reachable" notice with the local start command and Retry; no data is shown. Integrity failure gives 409 or 503 with problems. | IcdeWorkspace.tsx, app.py | CAP "archive service down…"; PY integrity tests; S15 | DONE |
| P0-10 | WN18RR ids, WD-singer split overlap, CoDEx-L missing | WN18RR prompts are kept verbatim with an identifier-mismatch warning. Canonical string ids are never trimmed. CoDEx-L tracks are missing with 8 named files. WD-singer overlap is reported (WARN), and the eligible denominator comes from the archive. | store.py, StepViews.tsx, DATASET_ARTIFACT_AUDIT_V3.md | PY `test_semantic_join_exact_and_wn18rr…`, `test_catalog…`; SEL "leading zeros stay distinct"; S12 | DONE |

## P1

| ID | Defect | Implementation | Verified by | Status |
|---|---|---|---|---|
| P1-01 | Unreadable graph, Q/P ids, no relation labels | Verified dataset labels are used, with the id shown once if unlabelled. The relation-labels toggle shows labels on selected, hovered and evidence edges. Every edge can be inspected. | S03–S05; CAP | DONE (some relations, e.g. WD-singer P22, have no label in the dataset mapping: shown as id) |
| P1-02 | Wasted desktop space; mobile sidebar before graph | Graph-first grid, collapsible explorer, presenter mode, mobile stage select and bottom tabs. | CAP overflow at 390/768/1280/1440/1920 and 125 % zoom; graph in first screen at 390/768; S13, S14 | DONE (200 % text size not tested) |
| P1-03 | No pin, box selection, expansion preview | Context menu and inspector actions (seed, select, pin, preview, collapse, isolate, hide, candidates touching). Preview shows exact per-relation counts. Shift-drag box selection drives the "Selected" scope. | CAP context menu + preview + apply; S05a–c | PARTIAL: pin, collapse and box-select have no automated check |
| P1-04 | Search shows stale suggestions | Results are invalidated on each keystroke, requests are abortable, pages are real, Enter only picks a current result, and same-name entities are flagged. | CAP stale-Enter, keyboard, same label, no match; PY search tests (V2 suite kept) | DONE |
| P1-05 | Accepted edge drawn twice | One logical edge per exact directed triple. The refined graph is observed plus unique accepted additions. | SEL "accepted candidate is one logical edge", "refined graph excludes…"; CAP "refined graph draws no rejected prediction"; S08 | DONE |
| P1-06 | L0/L1 badges and arrows imply execution or gating | Source support ("source L0+L1") is a separate badge from method membership. The stage strip shows availability, not a gate chain. | S03; SEL stage summary | DONE |

## Spec sections (summary)

| Section | Status | Note |
|---|---|---|
| §1 execution policy | DONE | 410 gate, clean-process import test, network allowlist |
| §3 safety, local only | DONE | V2 kept in tag `icde-v2-live-snapshot-20261205`; nothing pushed or deployed |
| §4 artifact recovery | DONE (data) | 36 adaptation records: 32 candidate-level HPC runs plus 4 aggregates. 19 missing artifacts listed in MISSING_HPC_ARTIFACTS.md |
| §4.4 indexed store | DONE (deviation) | Kept the existing sha-verified numpy CSR and parquet import, read-only, instead of SQLite. Equivalent indexed reads, no second graph database |
| §5 API | DONE | Separate `/api/icde/archive/v1` router; standard-library + pandas reader; loopback only |
| §6 state | DONE | |
| §7 layout | DONE | |
| §8 graph | DONE / PARTIAL | Graph core verified; pin, collapse and box-select have no automated check |
| §9–§14 panels | DONE | |
| §15 evaluation | DONE | |
| §16 a11y | DONE / PARTIAL | Keyboard, focus, reduced motion and 125 % zoom tested; 200 % text and a screen reader not tested |
| §18 scenarios | DONE | Guided buttons Scenario 1 and Scenario 2; walkthrough in DEMO_WALKTHROUGH_V3.md |
| §19 tests | DONE | PY 41, SEL 10, E2E 4, CAP 50; legacy regression with the flag off (A01) |
