# OMNIA+ICDE V3 — local status (recorded HPC results only)

Status on 2026-12-05. **Local only, waiting for your approval.** Nothing was pushed, merged or deployed, and the public site, `/paper-demo`, `/workbench` and the original checkout are unchanged.

## Open it

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
python scripts/run_archive_server.py --port 8011
```

Then open **http://127.0.0.1:8011/icde?icde=1**. One process serves both the page and the recorded data.

| Item | Value |
|---|---|
| Mode | `archive`: indexed reads of recorded results and session-local review; compute disabled (410) |
| Archive | `omnia-icde-local-data\icde_archive_v3\`, id `6250d0663c3e03ec`; campaign `demo_readiness_20261201`, seed 42, B = 200, P = 10,000 |
| Needs | Python with fastapi, uvicorn, pandas, pyarrow, numpy. No internet, GPU, Ollama or model weights |
| Branch, commits | `demo/icde-interactive-local`; V2 snapshot `ad0ad79` (tag `icde-v2-live-snapshot-20261205`); V3 = the commit that adds this file (`git log -1` on the branch) |

## What changed from V2

- **Execution.** The presentation is a separate archive-only service. Live generation, local TransE, Ollama calls and embedding updates are gone from `/icde`; the service refuses them even when called directly.
- **Tracks.** Structural and semantic stages show the recorded campaign tracks: TransE distances from the S7 pool, and LLM traces for the top-40 OMNIA+ candidates. Where a candidate has no record, the page says so; it never fills the gap.
- **Feedback.** Graph Refinement separates your session review (an overlay; nothing is trained) from 36 recorded CoDEx-M adaptation records:
  - 30 corrected-protocol HPC runs and 2 historical runs, with per-triple scores, declines and controls;
  - 4 aggregate-only records (the V5 selection lock and transfer analyses).
- **Graph.** The workspace is graph-first with one persistent canvas. Positions stay put across stages, and each fact is one edge. You can focus on evidence and preview an expansion with exact counts. A context menu and side-by-side comparison are available.
- **Evaluation.** It uses strict matched pairs: missing values are never shown as zero, a recorded zero is shown as zero, and declines are visible.

## Verification (V3 runs only)

| Check | Result |
|---|---|
| Archive API tests (`tests/test_icde_archive.py`) | 41 passed |
| Selector unit tests | 10 passed |
| Archive e2e (`playwright.icde-archive.config.ts`) | 4 passed |
| Full browser run with request allowlist (`capture-icde-archive.mjs`) | 50/50 checks; 499 requests, 0 compute/legacy/external |
| Archive build audit | 248 PASS, 1 WARN (WN18RR prompt ids), 9 MISMATCH (TransE keep counts, disclosed), 1 MISSING (CoDEx-L S7), 0 FAIL |
| Legacy, flag off | regression scripts identical to the pre-work baseline; legacy Playwright 8 passed / 8 failed, the same failing tests as before any ICDE work (`baseline_playwright.log` vs `v3_post_playwright_legacy.log`); 197 legacy source files byte-identical to main 1840405 |
| Performance (this laptop) | start to health 2.4 s; RSS 119 → 539 MB; API p95 ≤ 105 ms; selection p95 63 ms (n = 24) |

The per-criterion results are in **ACCEPTANCE_MATRIX_V3.md**, defect by defect in **V3_CHECKLIST.md**, and file by file in **CODE_AUDIT_V3.md**.

## Not complete — please decide

These requirements are not fully met. None of them can be fixed without new HPC artifacts or your decision.

1. **Recorded TransE for OMNIA+ candidates.** Only 11 of 1,800 OMNIA+ top-200 candidates (nine datasets) have a recorded TransE distance. The per-row keep decision was never saved, and the saved rows do not reproduce the recorded kept counts. The demo shows distance and threshold and says "keep decision not recorded".
   - A complete same-candidate chain (generation + TransE + LLM) exists for 3 candidates: NELL23K ×2, CoDEx-S ×1.
2. **V5 `calibrated_signed` (+3.80 pp) per-triple data** is not on this machine. Only the aggregate is shown. The older +2.09 pp has no source record. See MISSING_HPC_ARTIFACTS.md (19 items).
3. **CoDEx-L** has no S7, TransE or LLM artifacts (8 files missing). Generation, exploration and evaluation work.
4. **Not covered by automated checks:** pin, collapse and box selection (implemented), 200 % text scaling, screen reader, and same-tab reload reattachment in the browser (the API resume is tested).
5. **Missing labels.** Some relations have no label in the dataset mappings (e.g. WD-singer P22), so their ids are shown. No external labels were fetched.

## Files

| What | Where |
|---|---|
| Presenter script | DEMO_WALKTHROUGH_V3.md |
| How to switch off or go back | ROLLBACK_V3.md |
| What was recorded, per dataset | DATASET_ARTIFACT_AUDIT_V3.md |
| Missing artifacts | MISSING_HPC_ARTIFACTS.md |
| Paper wording proposals (paper untouched) | PAPER_ALIGNMENT_NOTES.md |
| Design decisions | docs/icde-design-decisions.md |
| Screenshots (1440 px, DPR 2, plus 390/768/1280/1920) | `icde_evidence/v3/screenshots/` |
| Evidence bundle | `_icde_local_backups\20261205\icde_v3_evidence_20261205.zip` |
| V2 documents (superseded) | `docs/v2/` |
