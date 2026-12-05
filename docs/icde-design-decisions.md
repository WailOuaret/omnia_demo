# OMNIA+ICDE local demo — design decisions

Each decision states what was chosen, why, and how it is checked. Paths are relative to the worktree unless noted.

## 1. Isolation and opt-in

- **Separate worktree and branch** (`demo/icde-interactive-local`), local baseline tag, full-history backup bundle. The original checkout, `/paper-demo` and `/workbench` are untouched.
- **Two flags, both default off.** Backend `OMNIA_ICDE_ENABLE=1` mounts `/api/icde/v1`; with it off the package is not even imported. Frontend `VITE_ICDE_INTERACTIVE=true` or `?icde=1` enables `/icde`, which is a lazy chunk. Checks: `test_flag_controls_mount`; legacy suites rerun with flags off (see `ACCEPTANCE_MATRIX.md`, A01).
- **Separate ports and data folder** (8011/5180; `omnia-icde-local-data/`). Sessions, adaptation results and local checkpoints are written only there.

## 2. Artifacts: import once, verify always

- `scripts/import_icde_artifacts.py` copies the needed campaign outputs (train graph, candidate files, labels, LLM traces, evaluation) into `icde_import_v1/datasets/<ds>/` with a manifest: sha256 per file, split counts, source paths and checks. The app never reads the campaign folder directly.
- Checks recompute what can be recomputed (split counts, TransE config fingerprint from the local graph, hits@200 per arm, eligible-positive denominators, no duplicates, no training triples among candidates, top-B ⊆ pool, LLM trace ↔ candidate alignment). Result: 0 FAIL. WARN and MISSING items are listed in `DATASET_ARTIFACT_AUDIT.md`.
- **At every load** the store re-verifies each file's sha256 against the manifest. A malformed manifest or altered file gives HTTP 409 `DATASET_INTEGRITY_FAILED` with the list of problems, an "integrity failed" badge in the dataset picker, and `INTEGRITY_FAILED` rows in the evaluation view. Nothing is served from that copy (test: `test_corrupted_or_malformed_import_is_refused_explicitly`).

## 3. Prepared replay vs live local run

- **Prepared replay** shows the archived campaign rows (seed 42, B = 200, P = 10,000) that touch the chosen scope, with their global ranks. It is labelled `PREPARED REPLAY` everywhere.
- **Live local run** recomputes L0 and L1 candidates and the fusion ranking for the scope with the research functions, imported read-only and unmodified. It runs as a cancellable job with progress, and is labelled `LIVE LOCAL RUN`.
- There is no silent fallback: an unavailable stage says `UNAVAILABLE` with the reason, and never shows replay data in its place.

## 4. Live generation semantics

- **Rules and clusters are learned on the full observed training graph.** The scope only decides which candidates are returned: head in scope, head or tail in scope, or both. This matches how the campaign generated candidates, so scoped results are exact subsets of the full run.
- L1 is computed once per dataset and cached, with the research settings: min support 3, min confidence 0.1, at most 50,000 candidates, and hub bridges with in×out > 2,500 skipped. L0 is computed exactly for the scope.
- Ranking reproduces `select_scoring_pool` and `rank_original_fusion(use_type=False)`. Whether a live candidate would enter the archived pool is decided against the archived pool boundary. Exact ties are compared with a tolerance of 1e‑12, because the archived CSV keeps about 16 significant digits. When the archived pool's maximum rt-frequency is 0, membership of L0-only rows is reported as undetermined rather than guessed.
- Check: `scripts/verify_live_generation_equivalence.py` compares live output with the research functions and the archived pools on 4 scope types (hub neighbourhood, random seed, sparse degree 1–3, median degree) × 3 policies × 5 datasets (WD-singer, NELL23K, CoDEx-S, FB15K-237-10, WN18RR). Result: 60/60 PASS (`icde_evidence/live_generation_equivalence.json`).
- Display caps are 60 nodes / 120 edges by default and 200 / 400 at most; omitted neighbours show as `+n` badges. The graph draws each method's in-scope top 15 candidates, and the list shows all of them.

## 5. Provenance ("why was it generated?")

- Witnesses are recomputed from the training graph only. For L0: another head that shares a relation–tail pattern and already has the candidate's relation–tail. For L1: the rule, its confidence and supports, and up to four observed paths. Paths through hub bridges the generator skipped are marked `hub`.
- Prepared-replay rows show the union of generator sources over all arms. RULE_only never runs L0, so its row says `L1_rule` even when the V1 row says `L0_omnia|L1_rule` (regression test `test_replay_sources_are_the_union_over_arms`).

## 6. Structural validation (TransE)

- **RECORDED:** the campaign saved TransE distances only for the S7 scoring pool, so most OMNIA/OMNIA+ top-200 candidates have no recorded score, and the UI says so.
- **LOCAL_REPRODUCTION** (WD-singer): the same research code, graph (config fingerprint matches) and hyper-parameters, re-trained here. It agrees poorly with the recorded scores (Spearman ρ = 0.127, keep/filter agreement 65.2 %, thresholds 5.558 vs 5.844), so its scores are shown as illustrative, with that disclosure, and never as campaign results.
- The structural gate in front of the LLM is available only where a local reproduction exists. The recorded campaign did not gate the LLM, and the UI states this.

## 7. Semantic validation (LLM)

- Live calls use the research prompt builder and parser (`llm_validation`), temperature 0.1, against local Ollama with the campaign's model, `mistral:latest`.
- Prompt fidelity, checked offline (`scripts/verify_llm_prompt_reconstruction.py`): rebuilt prompts are byte-identical to the recorded ones on 8 datasets (320/320). For WN18RR all 40 differ only because the campaign dropped leading zeros from WordNet ids; the demo sends the correct ids. CoDEx-L has no recorded traces.
- Live smoke test (`scripts/smoke_semantic_live.py`, WD-singer, top 10): 10/10 verdicts equal the recorded ones. With 10 triples, all of them "plausible", this shows the live path works; it says nothing about accuracy.
- Another installed model can be chosen only explicitly (`OMNIA_ICDE_OLLAMA_MODEL`). Its verdicts are labelled with the model name and a "not comparable with recorded" notice. If Ollama or the model is missing, the stage reports `UNAVAILABLE` and shows no verdict.
- A call that fails (for example Ollama reporting CUDA out of memory) shows **call failed** with the error text, never a verdict. A notice gives the first error, and the same button retries only the failed and unjudged rows.

## 8. Review sessions

- Accept, reject, uncertain or correct, with an optional note. Unknown entities or relations and identity corrections are rejected with 422. Deciding on an already-observed triple gives a warning. A new decision on the same triple replaces the previous one, so there is one active decision per triple. Undo, reset and an audit history are kept, and decisions export as JSON or CSV with the dataset version.
- Sessions are files under `omnia-icde-local-data/sessions/` and survive a backend restart. The browser keeps the session id per dataset (`localStorage`) and sends it back when the dataset opens, so a page reload reattaches to the same session. The backend still runs the integrity check first, and reattaches only if the id is well formed (12 hex characters) and belongs to the same dataset and import version. Otherwise it starts a new, empty session. The imported dataset is never modified; the "refined graph" is an overlay.
- Recording a decision is not learning. The UI says this next to the decision buttons and above the learning step.

## 9. Learn from feedback (CoDEx-M only)

- Only CoDEx-M has what the validated protocol needs locally: a `kge_torch` TransE checkpoint (sha `9f591cf6…`) and the labelled CoDEx-M valid± split with ICDE roles (seed 42). Every other dataset reports `UNAVAILABLE` with that reason.
- **Objective:** `calibrated_signed` from `feedback_update_v4`, unmodified: mean softplus(−(s⁺−b)/T) + mean softplus((s⁻−b)/T) + γ‖θ−θ₀‖², with γ = 1e‑4, Adam lr 1e‑4, 50 steps, batch 256, gradient clip 1, entity norm 1, seed 42. A correction counts as reject(original) plus accept(corrected).
- **Fixed normalization:** b = median and T = max(IQR, 0.05) of the frozen model's scores on D_cal. They are recomputed for the local checkpoint because the lock's b/T belong to a different checkpoint (`980d93a0…`, not on this machine); both values are shown.
- **Before/after:** reviewed triples (trained on), frozen unreviewed probes captured when learning starts (never trained on, and reviewed triples are removed from them), and AP on the held-out D_dev with reviewed triples excluded. The result also carries the parameter sha256 before and after, the weight drift, and an independent NumPy rescoring of the reviewed triples from the raw weight tables.
- Batches with no accept, reject or correct decision (empty or uncertain-only) are refused with 422 before any job starts. A result becomes `stale` as soon as decisions change.
- **Reported as measured, including negatives.** A 4-decision session gave AP 0.7437 → 0.7360 (−0.76 pp); the protocol replay with 100 labelled reviews gave 0.7437 → 0.7578 (+1.41 pp), from one review seed on this machine. The lock's multi-seed +3.80 pp was measured on another checkpoint and is not claimed.
- The recorded S7 "feedback track" is something else: graph regeneration with simulated oracle labels, residual re-ranker `NOT_FITTED`. It is shown as recorded and never called embedding learning.

## 10. Evaluation Performance

- Hits@200 and recall@200 per dataset and method are recomputed from the imported candidate files against the canonical reference split and shown next to the recorded values (all equal).
- `reference_keys_for_evaluation()` is the only reader of held-out reference triples. A test replaces it with a function that raises, then runs generation, evidence, replay, semantic and adaptation paths, and checks their source code does not name it.
- Missing values are shown as `missing`, never as 0 (CoDEx-L S7). Rows where OMNIA+ scores below OMNIA, or S7 below OMNIA+, at the same budget are flagged `negative result`. A computed summary sentence names the datasets where OMNIA+ is lower (NELL23K, FB15K-237-50, FB15K-237).

## 11. Interface

- Four workflow steps plus a separate Evaluation Performance view, with a stage strip (L0 → L1 → fusion → TransE → LLM → review → learn). Each stage tile shows its status word and count and is clickable.
- Edge encoding is never colour alone: observed edges are solid grey, candidates dashed (blue for both methods, purple OMNIA+ only, orange OMNIA only), accepted solid green, rejected dotted red, corrected purple. Candidate rows carry text badges for their source (L0, L1, L0+L1) and, in Compare, their method membership.
- Keyboard: entity search with arrow keys and Enter, segmented controls as radio groups, focus-visible outlines, `aria-live` run status; reduced motion respected.
- Selection stays consistent across steps: the selected candidate's provenance panel follows the user through all steps, and is cleared when a new run no longer lists that candidate.
- **No stale responses.** Each kind of request (neighbourhood, replay, live run, structural scoring, session) carries a sequence number in the store, and only the latest one may write its answer. Session-bound actions check that the session is still the current one. Switching dataset four times in a row leaves only the last dataset's seeds, graph and session (capture check).
- Narrow screens: card headers wrap and the stage strip scrolls inside its own box, so there is no horizontal page overflow down to 390 px.

## 12. Runtime resources on a laptop

- The small TransE models (WD-singer local reproduction, CoDEx-M adaptation) run on the **CPU by default** (`OMNIA_ICDE_TORCH_DEVICE=cpu`; `cuda` or `auto` to change). On the 8 GB laptop GPU, a CUDA context in the backend left too little memory for mistral (about 4.3 GB). With the CPU default, the session and protocol results are the same as the earlier GPU runs (−0.76 pp and +1.41 pp).
- The Ollama endpoint is configurable (`OMNIA_ICDE_OLLAMA_HOST`). On this machine a WSL Ollama relay holds `127.0.0.1:11434` with a different model set, so the demo uses the Windows Ollama on `[::1]:11434`.
- With the WSL VM holding about 18 GB, the machine can run out of commit memory when the backend, mistral and the test suite all run at once. The failures then show as explicit errors (`MemoryError`, "paging file is too small"), never as wrong results. See `LOCAL_DEMO_STATUS.md`.
