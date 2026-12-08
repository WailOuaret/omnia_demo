# OMNIA+ — Cursor continuation prompt after the final audit (Claude Code, 2026-12-08)

You are continuing the OMNIA+ ICDE 2027 demonstration release after the final exhaustive audit. **Do not restart
and do not repeat verified work.**

Read first:
1. this file;
2. `docs/final-demo-redesign/final_audit_20261208/FINAL_STATUS.md`;
3. `docs/final-demo-redesign/final_audit_20261208/ISSUE_RESOLUTION_LEDGER.md`.

The manuscript `OMNIAplus_main_revised.tex` (in `C:\Users\wailo\Desktop\omnia folders\omnia demo\`) is
authoritative and must **never be edited**.

Standing rules:
- no invented results;
- no test labels;
- historical archives untouched;
- new content means a new archive id;
- prepared ≠ live;
- verify before deploy;
- never cancel jobs you did not start;
- never compute on the HPC login node.

## 0. State at hand-off

| Item | Value |
|---|---|
| Worktree / branch | `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local`, `feature/final-demo-redesign` (worktree of `omnia demo`, branch `main`) |
| Audit commits | `dc2a516` (code + audit suite), `82fc2a6` (arrowhead fix), `a587530` (3-decimal d/τ everywhere), then the docs commit (see `git log`) |
| Production frontend | `https://omnia-plus-demo-lac.vercel.app` → `omnia-plus-demo-hhfxkxjcr-artifix1.vercel.app` (commit `a587530`) |
| Production backend | VPS `atlas-vps`, `/opt/omnia-icde-diverse-20261208`, image `omnia-icde-archive:final-audit-20261208`, archive `9117623da0c8a674` |
| Rollback | `docs/final-demo-redesign/final_audit_20261208/DEPLOYMENT_AND_ROLLBACK.md` §2 |
| Audit evidence | `docs/final-demo-redesign/final_audit_20261208/` and `OMNIAplus_Final_Conference_Demo_Audit_20261208.zip` (in the worktree root) |

## 1. Completed and verified — do not redo

- Paper-to-implementation matrix; all-entity coverage for both datasets (0 mismatches).
- Threshold verification: 4,000 distances recomputed, 0 violations.
- Semantic RAG audit: 1,639 records, 0 parse or label mismatches.
- Local adaptation verification: 10/10 checks.
- Browser audit: 48 scopes + 9 edge cases, run locally, on the preview and on production (see `FINAL_STATUS.md` for the counts).
- Fixes A1–A8, A16 and A17 from the ledger are in production.

## 2. Remaining tasks (in priority order)

### R1 — Push to `WailOuaret/omnia_demo` (BLOCKED for Claude Code)
`git push origin feature/final-demo-redesign` returned HTTP 403: the machine's GitHub credential is
`agencyartifix`, which has no write access to `WailOuaret/omnia_demo`.

The owner must push with their own credential, or add `agencyartifix` as a collaborator. Do not change the remote URL
to embed a token.

### R2 — Decide whether to scrub HPC identifiers from the public repos
Both GitHub repos are **public**. The branch already contained, before this audit, 10 files with the HPC username
and local Windows paths. The pushed commits add a few more:
- the HPC host and username in `OMNIAplus_Cursor_Remaining_Tasks_Final_Handoff.md`;
- `campaigns/icde_embedding_rag_v1_20261208/hpc_logs/*`, which show `/export/home/<user>/…`.

No credentials or keys are in them; this was checked. If the owner wants them gone, rewriting history is the owner's
decision. Do not force-push without explicit approval.

### R3 — Three stale backend tests (they already failed at `30c8d8e`)
`tests/test_icde_archive.py`:
- `test_structural_join_is_exact_and_never_claims_a_keep_decision`
- `test_semantic_join_exact_and_wn18rr_identifiers_kept_verbatim`
- `test_candidate_server_filters_and_echo`

They assert the pre-cohort archive behaviour:
- no keep decision;
- semantic state taken from the historical `llm_records.json`;
- every `has_llm` row "recorded".

The `diverse_regions` and `embedding_rag_demo` layers intentionally record keep decisions (`d < τ`) and override
verdicts.

Rewrite the assertions to target the historical layer explicitly (e.g. a population other than `diverse_regions_v1`),
or assert the new layer's documented behaviour. **Do not weaken the exactness checks.**

`python -m pytest -q tests/test_icde_archive.py tests/test_icde_graph_exploration.py` gives 75 passed, 3 failed.

### R4 — Stale archive E2E suites (handoff T3, still not started)
`frontend/e2e-archive/icde-final-demo.spec.ts` and `icde-final-regression.spec.ts` assert copy and test ids from
12-07. Either:
- port their remaining scientific checks into `frontend/e2e-audit/final-audit.spec.ts`, which supersedes them; or
- update them.

Take expected values from the API, never hard-coded.

### R5 — Live embedding adaptation in the public demo (BLOCKED by design)
The archive VPS is compute-disabled: no torch, no checkpoints, and `/adapt` returns FORBIDDEN. The algorithm is
verified locally (`EMBEDDING_ADAPTATION_VERIFICATION.md`). A public live update needs:
- a separate CPU service: rate-limited, session-isolated, immutable checkpoint, Undo/Reset;
- the CoDEx-M checkpoint on the VPS;
- the gates in the master spec §10.3.

Until then the UI correctly shows the recorded results.

### R6 — Graph readability on hubs (ledger A11, PARTIAL)
Moscow (114) and United Kingdom (258) are unreadable at "Fit graph" in Structural and Semantic. Options:
- auto-fit to the selected edge's endpoints on row selection, with a "Back to population" button;
- hide unselected candidate labels above N edges.

Keep the population view as the default.

### R7 — Mobile presentation (PARTIAL)
On mobile the app is functional, but the stepper wraps and the graph is small. Optional: collapse the stepper to
"Step k of 4" below 480 px.

## 3. How to re-verify after any change

```
# backend + frontend locally
python scripts/run_archive_server.py --port 8011
cd frontend && OMNIA_API_TARGET=http://127.0.0.1:8011 npx vite --port 8012 --strictPort
# full browser audit (57 tests, about 20 minutes)
cd frontend && FRONTEND_BASE=http://127.0.0.1:8012 AUDIT_TARGET=local npx playwright test -c playwright.audit.config.ts
# one scenario
ONLY=WD_01 AUDIT_TARGET=local npx playwright test -c playwright.audit.config.ts final-audit.spec.ts
# collect
python scripts/final_audit_collect_browser.py docs/final-demo-redesign/final_audit_20261208 local production
```
Deploy exactly as in `DEPLOYMENT_AND_ROLLBACK.md`. Back up first, use a new image tag, and test the preview before
`vercel promote`. Then re-run the audit against production.
