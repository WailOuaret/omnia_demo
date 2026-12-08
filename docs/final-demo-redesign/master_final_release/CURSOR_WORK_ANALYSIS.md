# What Cursor did — verified analysis (2026-12-08, ~06:00–06:40 local)

Scope: worktree `omnia-demo-icde-local` (branch `feature/final-demo-redesign`), Panther HPC, production
(`omnia-plus-demo-lac.vercel.app` → VPS archive via `/api` rewrite). Every statement below was checked
against files, processes, API responses or scheduler records, not against Cursor's own reports.

## 1. Committed work (git, 2026-12-07 → 2026-12-08 05:17)

| Commit | What it claims | Verified state |
|---|---|---|
| `b663ea0`…`c866bd9` | Sequential T4 archive `8791fc978e9922ee`, F00–F09 ledger; live adaptation BLOCKED | Archive present; production `session_adaptation_available=false` (consistent with the BLOCKED claim). |
| `0faea85`, `e1e616e`, `832969b` | Batch stage navigation, lists stay visible, stage-aware instructions | Present. Batch Next works without a selected row (re-tested). |
| `e06d557` | Removed Advanced options from sidebar | Present — **side effect:** the candidate endpoint policy can no longer be changed in the UI while the default stayed `head` (see §3, Moscow). |
| `42f6b10` | Removed header scenarios/evaluation/About | Present — **side effect:** the workspace had no Home/exit control at all (see §3). |
| `c885175`, `7a933c4` | diverse_regions_v1: genuine rule-only candidates | Present. WD 442/1,058/500 and NELL 1,725/142/133 (C-only/R-only/Both) as reported. Structural retained WD 1,342 / NELL 297 (`filter.json`, keep rule `d < tau`, tau 5.84366 / 5.33664). |
| `03726e6`, `8c13014` | Semantic integrity repair, remeshed archive promoted | Production health: archive `5a4a5425c49d5291` (parent `447707780a5d1372`), diverse totals plausible 1,365 / implausible 274 / retained 1,639 — matches. |
| `517e6c1` | Legend tweak | Present; this is the last commit. |

Production at analysis time: frontend bundle `index-S0lOoeLa.js`, archive `5a4a5425c49d5291`, `mode=archive`,
`status=OK`, adaptation unavailable, no `labeled_semantic` capability.

## 2. Uncommitted work Cursor left behind

* 12 modified files (+820/−254 lines: store, CandidatePanels, StepViews, IcdeGraph, selectors, copy, backend `icde_archive/store.py`).
  Saved verbatim as `cursor_uncommitted_20261208_0605.patch` before any change. **It compiles** (`tsc --noEmit` = 0).
* ~40 untracked `tmp_*.py`, `_tmp_*.py`, `_fix_stepviews.py`, `_stepviews_old.tsx`, `tmp_vps_*.sh` scratch files in the repo root/scripts — not to be committed.
* New scripts: `labeled_semantic_revalidation.py`, `merge_labeled_semantic_campaign.py`, `audit_semantic_id_hallucinations.py`, `verify_labeled_sample.py`, `smoke_labeled_argentina.py`.
* New campaign `campaigns/icde_labeled_semantic_v1_20261208_045550` — **still running** locally (PID 30240, local Ollama `mistral:latest`, 3 threads): WD-singer 533 → growing, NELL23K 30 (sample only until WD completes).

## 3. Problems found (verified)

1. **Opaque-ID hallucination is NOT fixed for most WD-singer prompts.** The "labeled" campaign uses
   `labels.json` whose coverage is 27 % of WD entities (2,790 / 10,282) and 31 % of relations. Of the
   first 533 WD records, **417 (78 %) still contain raw Q-ids for the candidate** and 473 contain raw ids
   in the retrieved context. Only the Argentina–Belgium smoke case happens to be fully labeled. The
   `SEMANTIC_LABEL_CORRECTION_REPORT.md` claim "Resolve entity/relation IDs with verified dataset labels
   before prompt construction" is therefore only partially true. NELL23K is fine (labels are readable concept strings).
2. **The corrected campaign changed the original OMNIA prompt.** It adds instructions 6 ("add one short
   sentence of justification") and 7 ("Do not invent alternate meanings…") to the verbatim OMNIA
   `RAG_triple` template, and renames the original `-1` ("don't know") outcome to `insufficient`.
   That is a different protocol from the paper's and must be labeled as such.
3. **Retrieval is still not the manuscript's RAG.** Manuscript §II-C promises "triples from the input KG
   through embedding similarity search". Both the historical and the "labeled" campaign use a
   relation/entity-overlap heuristic. Cursor documented this honestly (`embedding_similarity_rag: false`)
   but did not implement the embedding retriever.
4. **Moscow regression still live in production.** Default endpoint policy is `head` (store.ts),
   and Advanced options were removed, so incoming-only entities show zero candidates.
   Production API: Q649 `policy=head` → 0; `policy=either` → 114 (112 retained, 2 filtered out) —
   exactly the expected diverse-v1 incident count.
5. **Navigation defects (user-reported):** browser Back left the demo (URL used `replaceState` only);
   no Home/Start-over in the workspace; going back to an earlier stage and selecting a row, or pressing
   Next with a row selected, reset later stages to "not yet available"; reloading on a later stage always
   fell back to Candidate Generation.
6. **No HPC use in the last two days.** `sacct` since 2026-12-06 shows no jobs; all recent campaigns ran locally.
   Account associations available: `a100/a100_qos`, `qcri/gpulimit`, `h200_coll…/h200_collaborator_qos`.
7. Model digest is hard-coded in the revalidation script rather than read from Ollama per run
   (value matches the local `/api/tags` digest `6577803a…`, so not wrong, but not verified per record).
8. Remaining spec items with no evidence of work: entity-coverage CSV for every entity (M03), suggested-entity
   justification files (M04), live adaptation service (M09/M11), CoDEx-M occupation scenario (M10.1).

## 4. What Claude Code did on top (this session)

| Item | Status | Evidence |
|---|---|---|
| Navigation: Back button beside Next and above the stepper; Home + Start over in header; browser Back/Forward between stages; reached stages stay reachable after going back / selecting a row; reload restores the stage | DONE, tested | `frontend/e2e-archive/icde-navigation.spec.ts` (4/4 pass), screenshots `screenshots_navigation/` |
| Moscow fix: default scope = head OR tail | DONE, tested locally | same spec, test 4; API check above |
| WD-singer label recovery from Wikidata (identifier decoding only, provenance per id, cross-check vs CoDEx labels) | DONE: entities 97.85 % (10,061/10,282), relations 100 %; merged into labels.json (old file kept as labels.codex_only.json) | `scripts/recover_wd_labels.py` → `labels_v2.json` |
| Faithful OMNIA embedding-similarity RAG campaign `icde_embedding_rag_v1_20261208` (upstream template via `ast`, CSVLoader → SemanticChunker → HuggingFaceEmbeddings(all-mpnet-base-v2) → FAISS k=2; ChatPromptTemplate rendering) | DONE: NELL23K 297/297 (job 495700: 54 plausible / 243 implausible); WD-singer 1,342/1,342 (job 495708: 758 / 584); merged as archive `9117623da0c8a674` (parent `bd0d37861ed6534e`), verified locally | `scripts/build_embedding_rag_prompts.py`, `scripts/hpc_rag/*` |
| Same Mistral weights on HPC and local | VERIFIED | identical model/template/params layer digests (`f5074b12…`, `1ff5b64b…`, `ed11eda7…`) |

## 5. Final state at handoff (2026-12-08)

* Local archive `9117623da0c8a674`: health OK, `problems: []`, WD import pin updated. Moscow 114 (112/2, 88/24) and
  Argentina 26 (24/2, 14/10); every retained row comes from `embedding_rag`, with 0 raw-id labels.
  Argentina–Belgium: source `embedding_rag`, labeled embedding-retrieved context, verdict implausible
  (a real Mistral error, kept as recorded).
* Same candidates, three semantic layers (WD-singer):
  - historical opaque-id prompts: 1,286 plausible / 56 implausible;
  - Cursor labeled (structured overlap, modified prompt): 1,155 / 187;
  - faithful OMNIA embedding RAG with readable labels: **758 / 584**.
  The opaque-id layer was strongly biased towards "plausible".
* Cursor's labeled campaign and its archive `bd0d37861ed6534e` are superseded. Its planned VPS promotion of
  `bd0d37861ed6534e` must not happen; deploy `9117623da0c8a674` instead (see the handoff file, T2).
* Remaining tasks: `OMNIAplus_Cursor_Remaining_Tasks_Final_Handoff.md` (worktree root).
