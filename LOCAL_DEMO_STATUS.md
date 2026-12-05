# OMNIA+ICDE local interactive demo — status

Status on 2026-12-05. **Local only, waiting for approval.** Nothing was pushed, merged or deployed, and the public website, `/paper-demo`, `/workbench` and the original checkout are unchanged.

## Open it

| What | Where |
|---|---|
| Demo (production build) | **http://127.0.0.1:5181/icde?icde=1** |
| Same, Vite dev server | http://127.0.0.1:5180/icde?icde=1 |
| Backend API (flag on) | http://127.0.0.1:8011/api/icde/v1/health |
| Code | worktree `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local`, branch `demo/icde-interactive-local` (local only) |
| Data written by the demo | `C:\Users\wailo\Desktop\omnia folders\omnia-icde-local-data\` |
| How to start, how to present | `DEMO_WALKTHROUGH.md` |
| How to switch off or remove | `ROLLBACK.md` |

## What the demo does

**Scenario 1: explore and validate missing candidates, including sparse KGs.**

- Pick any of the 10 datasets, search entities and choose seeds, then explore a 1–3 hop neighbourhood. Caps, direction and relation filters, expand, collapse and isolate are available.
- See which missing facts OMNIA and OMNIA+ propose for that scope. Results come either as prepared campaign results or as a live local recomputation.
- See why each candidate was generated: L0 cluster witnesses and L1 rules with observed paths.
- Then look at TransE (recorded, or the local reproduction where one exists) and the LLM (recorded, or a live mistral call).

**Scenario 2: refine the KG through feedback.**

- Accept, reject, mark uncertain or correct candidates; the decisions appear on the graph. Undo, reset and export (JSON/CSV) are available, and the session survives a reload.
- On CoDEx-M, **Learn from feedback** runs the validated `calibrated_signed` objective on the real TransE checkpoint. It shows before/after scores on the reviewed triples, on frozen unreviewed probes and on held-out D_dev AP, with parameter hashes and an independent rescoring check.

**Evaluation Performance view.** Hits@200 and recall@200 for every dataset and method, recomputed from the imported files, with negative results flagged and missing values shown as missing.

## Status by capability

| Capability | Status | Where it works |
|---|---|---|
| Dataset import with sha256 manifests, re-verified at every load | IMPLEMENTED_AND_TESTED_LIVE | all 10 (CoDEx-L: 8 campaign artifacts missing, listed by name) |
| Entity search, neighbourhood exploration, scopes | IMPLEMENTED_AND_TESTED_LIVE | all 10 |
| Prepared replay (archived OMNIA / OMNIA+ / RULE_only / S7 rows, global ranks) | TESTED_PREPARED_REPLAY | all 10 (S7 missing for CoDEx-L) |
| Live scoped L0 + L1 + fusion ranking | IMPLEMENTED_AND_TESTED_LIVE | all 10; equivalence with the research code checked on 5 datasets (60/60) |
| Provenance (cluster witnesses, rule paths) | IMPLEMENTED_AND_TESTED_LIVE | all 10 |
| Structural (TransE) recorded scores | TESTED_PREPARED_REPLAY | 9 (not CoDEx-L); only the S7 scoring pool has scores |
| Structural local reproduction | PARTIAL | WD-singer only, and it agrees poorly with the recorded run (ρ = 0.127), so it is labelled illustrative |
| Semantic (LLM) recorded verdicts | TESTED_PREPARED_REPLAY | 9 (not CoDEx-L) |
| Semantic live verdicts (mistral:latest, research prompt and parser) | IMPLEMENTED_AND_TESTED_LIVE | any dataset while Ollama and mistral are available; 10/10 agreement with recorded on WD-singer |
| Review sessions (decide, correct, undo, reset, export, reload) | IMPLEMENTED_AND_TESTED_LIVE | all 10 |
| Learn from feedback (real embedding update) | IMPLEMENTED_AND_TESTED_LIVE | CoDEx-M only; the others report UNAVAILABLE with the reason |
| Evaluation Performance view | IMPLEMENTED_AND_TESTED_LIVE | all 10 (CoDEx-L S7 shown as missing) |

The per-criterion view (A01–A16) is in `ACCEPTANCE_MATRIX.md`. Two items are **PARTIAL**: A07 has no automated check that the stage counts reconcile, and A08 has no local TransE that matches the recorded scores. Nothing is BLOCKED.

## Verification

| Check | Result |
|---|---|
| ICDE API tests (`tests/test_icde_api.py`) | 33 passed |
| Browser capture, full flow on the production build (`capture_checks.json`) | 24/24 checks passed |
| Browser capture, keyboard / reduced motion / reload / backend down (`icde_extra/capture_checks.json`) | 8/8 checks passed |
| Live generation vs research functions | 60/60 PASS |
| Import checks | 0 FAIL over 10 datasets |
| LLM prompt reconstruction | 320/320 byte-identical on 8 datasets (WN18RR: campaign dropped leading zeros; CoDEx-L: no traces) |
| Legacy regression with the flags off | same pass/fail sets as before the work (Playwright 8/8, regression scripts identical, pytest failures need data only in the original checkout) |

Measured learning results (CoDEx-M, local checkpoint `9f591cf6…`, one review seed):

| Run | D_dev AP before → after |
|---|---|
| Session with 4 decisions (2 accept, 2 reject) | 0.7437 → 0.7360 (−0.76 pp) |
| Validated protocol replay, 100 labelled reviews | 0.7437 → 0.7578 (+1.41 pp) |

Both values are the same on CPU and GPU. The lock's multi-seed +3.80 pp was measured on a different checkpoint (`980d93a0…`, not on this machine) and is not claimed.

Local timings on this laptop (not production latencies):

- Candidate selection: p95 87–129 ms over three runs.
- 2-hop neighbourhood: p95 ≤ 172 ms.
- Entity search: p95 ≤ 70 ms.
- First live run per dataset: 0.25–9.0 s, because it builds the rule index. Later runs: 30 ms–1 s typical.

Details are in `icde_evidence/performance.json` and `capture_checks.json`.

## Problems found on this machine, and what was done

1. **Two Ollama instances on port 11434.**
   - A WSL Ollama relay (not started by this work, model qwen3.5:4b only) took `127.0.0.1:11434`.
   - The Windows Ollama, which has mistral:latest, still answers on `[::1]:11434`. The backend is started with `OMNIA_ICDE_OLLAMA_HOST=[::1]:11434`.
   - Nothing was stopped or changed in WSL.
2. **GPU memory.** mistral needs about 4.3 GB of the 8 GB GPU.
   - The backend used to keep a CUDA context for the small TransE models, and mistral then failed with "CUDA out of memory". The backend now runs those models on the CPU by default (`OMNIA_ICDE_TORCH_DEVICE`), with identical results.
   - The UI shows such failures as **call failed** with the message, and the button retries them.
   - The first mistral load can still fail once with a CUDA "PTX JIT compilation failed" error; the second attempt worked.
3. **System memory.** The WSL VM holds about 18 GB of commit memory.
   - With the backend, mistral and the test suite all loaded, Windows ran out of commit memory. The symptoms were explicit `MemoryError` and "paging file is too small" errors, never wrong results.
   - The flag-off servers on 8000 and 4173 were stopped after the regression run, and mistral is unloaded after use. The final test run was clean.
   - For the live demo, close the WSL workload if you can.

## Not done, and needs your decision

- **No push, merge, deploy or public-site update.** The local commits on `demo/icde-interactive-local` are the only git changes.
- The evidence bundle `_icde_local_backups/20261205/icde_local_evidence_20261205.zip` contains local Windows paths and machine details. Remove those before sharing it outside this machine.
- Options if you want more evidence:
  - a local TransE reproduction for more datasets (about minutes per dataset on this GPU);
  - running the equivalence script on the other 5 datasets;
  - a multi-seed protocol replay for CoDEx-M.

  None of these was started automatically.
