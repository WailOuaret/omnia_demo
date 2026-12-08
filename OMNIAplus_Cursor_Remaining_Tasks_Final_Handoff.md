# OMNIA+ — Cursor continuation prompt (handoff from Claude Code, 2026-12-08)

You are continuing the OMNIA+ ICDE 2027 demonstration release. Do **not** restart the project and do **not**
repeat valid computations. Read this file, then `OMNIAplus_Claude_Code_Master_Final_Conference_Release.md`
(the full specification, in `C:\Users\wailo\Desktop\omnia folders\omnia demo\`) and the manuscript
`OMNIAplus_main_revised.tex` (same folder; **never edit it**). The specification's rules all still apply:
no invented results, no test labels, historical archives untouched, new content ⇒ new archive id,
prepared ≠ live, one canonical record per candidate, verify before deploy.

**Before anything else:** an earlier Cursor session was working in the same worktree today (labeled campaign,
archive `bd0d37861ed6534e`, note "Next: promote VPS archive + UI after production smoke"). That plan is
**superseded** — do not deploy `bd0d37861ed6534e`; deploy `9117623da0c8a674` (§7 T2), which contains it as parent.
Stop any still-running local Ollama revalidation from that session; its results are already superseded (§1.6).

---

## 1. Completed and verified (with evidence) — do not redo

1. **Step navigation (user-reported bug: "come back" to previous step / home / start again).**
   * "← Back: <previous stage>" button beside Next in every action dock and at the left of the stepper
     (`frontend/src/icde/components/StageNav.tsx::StageBackBtn`, `data-testid=prev-stage`).
   * Header: **Home** (`/paper-demo`, `data-testid=home`), **Start over** (`data-testid=start-over`; asks
     for confirmation when review decisions exist, `start-over-yes`); the "OMNIA+" brand also links home.
   * Browser Back/Forward move between stages: each stage/page change is a history entry
     (`syncUrl`/`navigateFromUrl` in `frontend/src/icde/store.ts`, popstate listener in `IcdeWorkspace.tsx`).
   * Stages already opened for the committed region stay reachable after going back or selecting a row
     (`reached` in the store, used by `visibility.ts`). Reloading a later stage restores it (`restoreFromUrl`).
   * Evidence: `frontend/e2e-archive/icde-navigation.spec.ts` — **4/4 pass** locally against archive
     `9117623da0c8a674` and on the Vercel preview against the production API. Screenshots:
     `docs/final-demo-redesign/master_final_release/screenshots_navigation/`, `screenshots_preview_e1w9ojr7z/`.
2. **Moscow regression: root cause and fix.** The default candidate policy was `head`, and Advanced options had been
   removed, so entities that only appear as tails (e.g. Moscow) showed 0 candidates. The default is now `either`
   (head OR tail). Production API proof: Q649 `head` → 0, `either` → 114 (112 retained, 2 filtered out).
3. **Suggested starting points** (`backend/app/icde_archive/app.py::suggestions`).
   * Counts equal the exact scope a click opens (seed as head or tail in the population).
   * A seed is offered only if every retained candidate has a valid semantic verdict.
   * One plain purpose line per card, with no region ids or ranks.
4. **WD-singer label recovery** (`scripts/recover_wd_labels.py` → `runtime_data/icde_import_v1/datasets/WD-singer/labels_v2.json`).
   * Entity coverage 27 % → **97.85 %** (10,061/10,282); relations 31 % → **100 %** (135).
   * CoDEx labels are kept where present; elsewhere Wikidata English labels with `lastrevid` provenance.
   * Cross-check CoDEx vs Wikidata: 2,619 agree / 103 differ (renames/spelling).
   * 221 ids have no English label and fall back to the id.
   * Use: identifier decoding only — never KG evidence.
   * Merged into `labels.json`. The previous file is preserved as `labels.codex_only.json`; the import
     manifest sha and the archive manifest pin were updated (`import_manifest_sha256_previous` kept).
5. **Faithful OMNIA embedding-similarity RAG** — campaign `campaigns/icde_embedding_rag_v1_20261208`
   (manuscript §II-C; upstream `fieng94/OMNIA@ab855bb`, `experiment/prep_llm.py`).
   * Pipeline:
     - template extracted verbatim with `ast` (`template_sha256 83c1a902…` in `protocol.json`);
     - CSVLoader → SemanticChunker(HuggingFaceEmbeddings()) → FAISS (all-mpnet-base-v2, IndexFlatL2) → k=2;
     - query `Head:{h}\t Relation:{r}\t Tail:{t}`; prompt rendered by `ChatPromptTemplate`;
     - Mistral, temperature 0.1, on the A100; index built from the canonical train.tsv only.
   * Code: `scripts/build_embedding_rag_prompts.py`, `scripts/hpc_rag/rag_worker.py`, `scripts/hpc_rag/run_rag.sbatch`.
   * **NELL23K**: 297/297 retained candidates, job **495700** (COMPLETED, `crimv3mgpu018`).
     54 plausible / 243 implausible / 0 uncertain; 0 label gaps.
   * **WD-singer**: 1,342/1,342, job **495708** (COMPLETED, `crimv3mgpu018`).
     **758 plausible / 584 implausible / 0 uncertain**; 27 prompts with residual id gaps.
   * Comparison (same candidates): historical opaque-id prompts gave WD 1,286/56; the earlier Cursor "labeled"
     run gave WD 1,155/187 and NELL 45/252. The opaque-id prompts were strongly biased towards "plausible".
6. **Archive layer `embedding_rag_demo` → archive `9117623da0c8a674`** (parent `bd0d37861ed6534e`, which itself has
   parent `5a4a5425c49d5291` = current VPS production).
   * Code: `scripts/merge_embedding_rag_campaign.py`; in `store.py`: `_load_embedding_rag`,
     `_apply_embedding_rag_partition`, `semantic_for`.
   * This layer is preferred over the labeled/diverse/sequential layers.
   * It rewrites the cohort verdicts, so list counts, filters, graph overlays and inspector read one partition.
     The earlier labeled layer only changed the inspector, so its counts and inspector disagreed.
   * Merge gates:
     - prompts == structural retained set;
     - every candidate attempted;
     - semantic ⊂ retained;
     - one record per candidate (earliest ok attempt, outcome-independent);
     - single model digest.
   * `uncertain` (Score −1) is a valid verdict.
   * **Local verification (archive server :8011):**
     - health `status OK`, `problems: []`, `archive_id 9117623da0c8a674`, `embedding_rag` totals 812 plausible / 827 implausible;
     - Moscow Q649: 114 total (112 retained, 2 filtered, 88 plausible / 24 implausible), all 112 from `embedding_rag`, 0 raw-id labels;
     - Argentina Q414: 26 total (24 / 2, 14 / 10), 0 raw-id labels;
     - Argentina–Belgium `(Q414,P530,Q31)`: source `embedding_rag`, labeled retrieved context (Turkey, United Kingdom, Angola…).
7. **Cursor work analysis**: `docs/final-demo-redesign/master_final_release/CURSOR_WORK_ANALYSIS.md`. It lists the
   defects of the earlier labeled campaign `icde_labeled_semantic_v1_20261208_045550`:
   * 78 % of WD prompts still contained raw Q-ids;
   * the OMNIA prompt was modified with two extra instructions;
   * −1 was renamed to `insufficient`;
   * a structured-overlap retriever was used instead of embedding similarity.
   That campaign is kept as a record and is superseded.

## 2. Remaining tasks and exact status

| Task | Status |
|---|---|
| T1 Promote verified frontend preview to production | READY, blocked by permission (Claude Code may not run `vercel promote`) |
| T2 Deploy archive `9117623da0c8a674` + backend to VPS | READY, blocked by permission (Claude Code may not ssh `atlas-vps`) |
| T3 Rewrite stale e2e suites (`icde-final-demo`, `icde-final-regression`) | NOT STARTED |
| T4 Live feedback adaptation service (M09/M11) | NOT STARTED (needs VPS) |
| T5 Spec items M03, M04, M05, M08 + copy checks | NOT STARTED |
| T6 Cleanup before any push (tmp scripts, large logs) | NOT STARTED |

## 3. Why each task is blocked

* T1, T2: the Claude Code permission system denied `vercel promote` and `ssh atlas-vps`. There is no technical
  blocker: both are fully prepared and verified locally or on the preview.
* T3: time. The old suites assert copy and test ids that changed on 12-08 (37 failures, all pre-existing).
* T4: requires a CPU service on the VPS (T2 first) and a genuine CoDEx-M person case.
* T5: time. No external blocker.

## 4. Repository, branches, commits, modified files

* Worktree: `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local`, branch **`feature/final-demo-redesign`**
  (worktree of `C:\Users\wailo\Desktop\omnia folders\omnia demo`, whose branch is `main`). **Not pushed.**
* Commits by Claude Code:
  - `a369501` "Fix workflow navigation and Moscow scope; add OMNIA embedding-RAG layer";
  - "Merge OMNIA embedding-RAG archive 9117623da0c8a674" — the archive chain, including the parent labeled layer;
  - "Add embedding-RAG campaign evidence and Cursor handoff".
* Remotes: `artifix` = github.com/agencyartifix/omnia-plus-demo (private implementation); public clean repo
  github.com/WailOuaret/omnia_plus_demo (interface code only).
* Left uncommitted on purpose (not Claude Code's; review them):
  - `docs/final-demo-redesign/d_series_provenance/SEMANTIC_LABEL_CORRECTION_REPORT.md`;
  - `icde_evidence/simple_release/network_summary.json`;
  - `campaigns/icde_labeled_semantic_v1_20261208_045550/`;
  - `scripts/verify_labeled_store.py`;
  - the `_tmp_*` / `tmp_*` scripts;
  - the `*.bak` files in `diverse_regions_demo`.
* Not committed because of size: `campaigns/icde_embedding_rag_v1_20261208/hpc_logs/ollama_49570{0,8}.log` (62 MB of
  Ollama server logs). They are kept locally, and copies also exist on the HPC in `~/omnia-icde-rag/campaigns/`.

## 5. Resources and jobs

| Item | Value |
|---|---|
| Local archive API | `python scripts/run_archive_server.py --port 8011` (PowerShell; `python` is not on the Git-Bash PATH) |
| Local frontend | `cd frontend && OMNIA_API_TARGET=http://127.0.0.1:8011 npx vite --port 8012 --strictPort --host 127.0.0.1` |
| Navigation tests | `cd frontend && ICDE_BASE_URL=http://127.0.0.1:8012 npx playwright test -c playwright.icde-archive.config.ts icde-navigation` |
| HPC | `ssh -o BatchMode=yes wouaret@panther-login.qcri.org`; `export PATH=/cm/shared/apps/slurm/current/bin:$PATH`; account `a100`, QoS `a100_qos`, partition `gpu-A100`, `--gres=gpu:A100_80GB:1`. Never compute on the login node; never cancel jobs you did not start. |
| HPC jobs | 495700, 495708 — both COMPLETED. **No job is running or queued** (checked at handoff). |
| HPC RAG tooling | `~/omnia-icde-rag/bin/{rag_worker.py,run_rag.sbatch}`; Ollama `~/ollama/bin/ollama`, models `~/ollama/models`, `mistral:latest` (digest `6577803a…`, identical weight layers to the local model) |
| Vercel | project `artifix1/omnia-plus-demo`, alias `omnia-plus-demo-lac.vercel.app`; CLI `C:\Users\wailo\AppData\Roaming\npm\vercel.cmd` |
| VPS | ssh alias `atlas-vps`; service dir `/opt/omnia-icde-diverse-20261208`; compose project `omnia-icde-archive`, file `docker-compose.archive.yml`; the Vercel `/api/*` rewrite reaches it at `omnia-icde.179.198.195.101.sslip.io` |

## 6. Scientific artifacts, archives, campaigns

* Archive chain:
  - `447707780a5d1372` → `5a4a5425c49d5291` (**VPS production now**);
  - → `bd0d37861ed6534e` (labeled layer, local only, never deployed);
  - → **`9117623da0c8a674`** (embedding-RAG + WD labels, local, verified).
  - Manifest backups: `runtime_data/icde_archive_v3/archive_manifest.json.bak_pre_*`.
* Campaigns:
  - `icde_diverse_regions_v1_20261208_014047` (structural population, unchanged);
  - `icde_sequential_demo_20261208_000448`;
  - `icde_labeled_semantic_v1_20261208_045550` (superseded);
  - **`icde_embedding_rag_v1_20261208`** (current semantic layer).
* Calibrated thresholds in use: WD 5.843656301498413, NELL 5.336637496948242 (validation-only; evidence export missing, T5).

## 7. Exact instructions per remaining task

### T1 — Promote the verified frontend preview
`vercel promote https://omnia-plus-demo-e1w9ojr7z-artifix1.vercel.app --yes`, run in a folder linked to project
`omnia-plus-demo`. Then, in a fresh browser:
`cd frontend && ICDE_BASE_URL=https://omnia-plus-demo-lac.vercel.app npx playwright test -c playwright.icde-archive.config.ts icde-navigation`
→ 4/4 must pass.
If you deploy a newer commit instead:
1. Build from a clean export, because the repo `.vercelignore` does not exclude `campaigns/`, `release_staging/`, `reference_sources/`:
   `git archive <commit> | tar -x -C <tmp>`, then keep only `frontend/ vercel.json .vercelignore .vercel/`.
2. `vercel deploy` (preview) → test → `vercel promote`.

### T2 — Deploy archive `9117623da0c8a674` and the backend to the VPS
Files changed vs the live VPS release (`5a4a5425c49d5291`):
* `backend/app/icde_archive/store.py`, `backend/app/icde_archive/app.py`;
* `runtime_data/icde_archive_v3/archive_manifest.json`;
* `runtime_data/icde_archive_v3/labeled_semantic_demo/**` (the manifest references it);
* `runtime_data/icde_archive_v3/embedding_rag_demo/**`;
* `runtime_data/icde_import_v1/datasets/WD-singer/{labels.json,manifest.json,labels.codex_only.json}`.

**Build the package from the working-copy bytes (tar), never from `git archive` / a fresh clone.** The manifest's sha256
values are of the Windows working copy (CRLF). `.gitattributes` stores `runtime_data/**` as LF, so 89 of 199 manifest
files (mostly the pre-existing `sequential_demo` and `diverse_regions_demo` layers, plus 3 `embedding_rag_demo` files)
would fail integrity if taken from git. Cursor's earlier deploys used the working copy, which is why production works.

Steps (the established `tmp_vps_deploy.sh` pattern):
1. Build a release tgz under `release_staging/`: the previous `omnia-icde-diverse-20261208` package plus the files above.
2. `scp` it to `atlas-vps:/tmp/`.
3. Back up `/opt/omnia-icde-diverse-20261208` to a new `.bak_pre_embedding_rag_<stamp>`.
4. rsync, set a new image tag in `docker-compose.archive.yml`, then
   `docker compose -p omnia-icde-archive -f docker-compose.archive.yml build && docker compose -p omnia-icde-archive -f docker-compose.archive.yml up -d`.

### T3 — Rewrite the stale archive E2E suites
* Files: `frontend/e2e-archive/icde-final-demo.spec.ts` and `icde-final-regression.spec.ts`, last updated 12-07 (`0ad0a0e`).
* Update the assertions to the current UI: instruction copy, About button, `legend-observed` removed, scope-mode radio,
  inspector headings, batch workflow.
* Do so **without weakening the scientific checks**: counts, partitions, no fallback, review semantics.
* A30 must now expect a reload to restore the linked stage.
* WD semantic counts changed with the embedding-RAG layer; take expected values from the API, never hard-code the old ones.

### T4 — Live feedback adaptation (M09/M11)
* The algorithm passed a local smoke: `backend/app/icde/adaptation.py` (calibrated_signed, Adam 1e-4, 50 steps,
  batch 256, clip 1, anchor 1e-4). Evidence:
  `docs/final-demo-redesign/final_conference_release/F06_local_adaptation_smoke.json`.
* Build the CPU-only, rate-limited, session-isolated service from spec §10.3.
* Pick a genuine CoDEx-M person with several occupation candidates (spec §10.1; no test labels).
* Wire "Adapt Embeddings" in Stage 4.
* Set `session_adaptation_available` only after gates G24–G26 pass. Until then, the UI keeps saying the recorded experiments are recorded.

### T5 — Spec items
* **M03:** entity-coverage CSV, one row per WD/NELL entity: degrees, C/R/union, scored, retained, semantic, reason for zero.
* **M04:** `SUGGESTED_ENTITY_JUSTIFICATION.csv/.md`. Export the rows of the server-side suggestion logic (§1.3) with
  tested deep links and screenshots.
* **M05:** calibration evidence: four candidate thresholds, F1 per threshold, validation split only.
* **M08:** cluster-outline / two-hop path overlays in Stage 1 (spec §9.4); verify that Stage 2 draws all retained edges within the cap.
* **Stage 3:** verify the embedding-RAG context note renders ("Observed training triples retrieved by embedding
  similarity (the two nearest facts), as in OMNIA.") and that `uncertain` would render as an orange dashed edge.

### T6 — Before any push
* Delete or ignore the ~40 untracked `tmp_*.py` / `_tmp_*` / `tmp_vps_*.sh` files and never commit them.
* Push `feature/final-demo-redesign` to `artifix` only after T1 and T2 are verified.
* Publish to the public repo only interface code: no runtime data, logs or private paths.

## 8. Unresolved problems

* **Scientific:**
  - Mistral judges Argentina–Belgium *diplomatic relation* implausible even with correct labels and context. This is a
    real model error, recorded as is. Use it in the demo as the reason human review exists; do not override it.
  - 27 WD prompts still contain ids (221 entities have no English Wikidata label).
  - The historical opaque-id semantic results are optimistic (WD 96 % plausible vs 56 % with readable labels).
    Report this honestly if asked; it does not change the paper's tables.
* **UI:** stale e2e suites (T3); responsive screenshots must be re-captured after T2.
* **Archive portability:** manifest sha256 values match the CRLF working copy, not the LF git blobs (89/199 files).
  Fixing this properly = normalise those files to LF, recompute hashes, new archive id, re-verify. Do it only as a
  deliberate new archive version; until then always package from the working copy.
* **Backend:** the production VPS still serves `5a4a5425c49d5291`, without the suggestions fix or the RAG layer (T2).
* **Deployment:** production frontend is still `owdra65rq` (T1). T1 and T2 can be done in either order: the new
  frontend works against the old API (verified on the preview), and the new API is backward compatible.

## 9. Verification gates and acceptance criteria (spec §12)

* **Open:**
  - G01: record the new parent/rollback after T2.
  - G05: entity audit (M03).
  - G08: diversity report.
  - G09: suggestion justification (M04).
  - G11: calibration evidence (M05).
  - G18: overlays (M08).
  - G24–G26: adaptation (T4).
  - G27: copy regression suite (T3).
  - G28: responsive re-capture.
  - G32: production verification after T1 + T2.
  - G33: evidence ZIP with SHA256SUMS.
* **With evidence:**
  - G06: Moscow, verified in the API and the browser.
  - G13: RAG implementation; `protocol.json`, retriever agreement 0 mismatches.
  - G14: semantic integrity; the merge gates.
  - G15: Argentina–Belgium labeled prompt with embedding context.
  - G16: counts computed server-side before pagination.
  - G22: navigation, 4/4.
* **Readiness:**
  - `UI_REGRESSION_READY`: navigation PASS; old suites stale.
  - `SEQUENTIAL_DEMO_READY`: local yes, production after T2.
  - `SUGGESTIONS_READY`: production after T2.
  - `LIVE_ADAPTATION_READY`: NO.
  - Overall `READY_SEQUENTIAL_WITH_RECORDED_ADAPTATION` once T1 + T2 pass.

## 10. Deployment and rollback

* **Frontend:**
  - Deploy: `vercel promote https://omnia-plus-demo-e1w9ojr7z-artifix1.vercel.app --yes`.
  - Rollback: `vercel promote https://omnia-plus-demo-owdra65rq-artifix1.vercel.app --yes`.
* **VPS deploy (T2), then check:**
  - `curl https://omnia-plus-demo-lac.vercel.app/api/icde/archive/v1/health` → `status OK`,
    `archive_id 9117623da0c8a674`, `parent_archive_id bd0d37861ed6534e`, `embedding_rag` block present, `problems: []`.
  - The sha256 of every new file on the VPS equals the local one.
  - `POST /datasets/WD-singer/candidates {"entities":["Q649"],"policy":"either","population":"diverse_regions_v1"}` →
    total 114, counts retained 112 / filtered 2 / plausible 88 / implausible 24.
  - Q414 → 26 (24 / 2, 14 / 10).
  - `GET /datasets/WD-singer/candidate?h=Q414&r=P530&t=Q31` → `semantic.source == "embedding_rag"`.
* **VPS rollback:** restore the `.bak_pre_embedding_rag_<stamp>` directory and the previous image tag, then
  `docker compose -p omnia-icde-archive -f docker-compose.archive.yml up -d`. Health must show `5a4a5425c49d5291`.
* **Never:** prune Docker, or delete other services or rollback directories.
