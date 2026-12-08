# OMNIA+ demo — scientific verification summary (2026-12-08)

This summary covers what the public demo shows for each stage of the manuscript's workflow
(`OMNIAplus_main_revised.tex`, read-only). It shows how each number was re-derived independently and the result of
that check. Every figure comes from a script output in this folder; nothing was estimated. The stage-by-stage
comparison with the OMNIA paper and the upstream code is in `PAPER_TO_IMPLEMENTATION_MATRIX.md`.

- **Archive served**: `9117623da0c8a674` (`icde_archive_v3`), unchanged by this audit.
- **Demo population**: cohort `diverse_regions_v1`, 2,000 candidates per dataset.

## Verdicts

| Stage | What was verified | Result | Detail |
|---|---|---|---|
| Candidate Generation: counts | For **every entity** of both datasets (10,282 WD-singer, 22,925 NELL23K), the demo-cohort counts per provenance class were compared with the stored pools, and entity search was checked (2,042 / 2,020 searches) | **PASS**: 0 count mismatches, 0 search failures | `coverage/coverage_summary.json`, `ALL_ENTITY_COVERAGE_*.csv` |
| Candidate Generation: C, R, C∪R | Full generation from the run records: clustering 446,626 / 457,829, rules 2,160 / 275, both 1,102 / 133, union 447,684 / 457,971 (WD-singer / NELL23K). Checked \|L0 ∪ L1\| = \|L0\| + \|L1\| − both | **PASS** | `coverage_summary.json::full_generation` |
| Candidate Generation: clusters | A cluster is the set of heads sharing one observed (relation, tail) pattern, kept at size ≥ 2 (upstream `extract_head_cluster`). The inspector rebuilds the clusters that propose a candidate from the training graph | **PASS** (a reconstruction, disclosed in the UI) | browser checks "cluster has real members", "second cluster selectable" |
| Candidate Generation: rules | r1(x,z) ∧ r2(z,y) ⇒ r3(x,y), with recorded support and confidence. Confidence is described as rule reliability on observed paths, never as a probability | **PASS** | browser checks "rule expression …", "confidence stated as not a probability" |
| Structural Filtering | All 4,000 cohort distances recomputed from the TransE checkpoints (max \|Δ\| 8.9e-7 / 5.8e-7). Every decision equals `d < τ`. τ is identical in four independent records. The τ grid and the F1 argmax were re-derived | **PASS** | `THRESHOLD_VERIFICATION.md` |
| Structural Filtering: quality of τ | τ was selected on few labels (34 / 45 validation positives against 500 constructed negatives). F1 at τ is 0.082 / 0.162 | **PARTIAL** (weak calibration, stated) | `THRESHOLD_VERIFICATION.md` §3 |
| Semantic Validation | Embedding-similarity RAG faithful to OMNIA (all-mpnet-base-v2, FAISS, k = 2, upstream template, Mistral T = 0.1). Every prompt, retrieval, answer and parsed verdict was checked: 1,342 / 297 records, 0 label mismatches, 0 parse disagreements, retrieved facts are always observed training triples | **PASS** | `SEMANTIC_VALIDATION_AUDIT.md` |
| Semantic Validation: limitations | 27 WD-singer prompts keep a raw id (no English label exists). 21 retrieved texts differ from the triple labels in whitespace only. Recorded LLM errors are shown as recorded (e.g. Argentina — diplomatic relation — Belgium judged implausible with a wrong explanation) | **PARTIAL** (documented) | `SEMANTIC_VALIDATION_AUDIT.md` §3; ledger A12, A13 |
| Graph Refinement | Accept and Reject are the user's decisions, isolated per session. Undo works. Counts move by exactly the decisions made | **PASS** | browser checks (7 named scopes); `EDGE_session_isolation` |
| Embedding adaptation from feedback | `calibrated_signed` method unchanged. 10 checks pass: parameters change; independent re-scoring agrees; swapped feedback gives a different model; the pretrained checkpoint file is unchanged; no feedback gives no update; the same feedback gives the same model; Undo equals the model trained without the undone decision; Reset returns the pretrained model; probes exclude reviewed triples; the accepted − rejected margin increases. Feedback comes from validation positives and verified negatives; no test label is used | **PASS** (local) | `EMBEDDING_ADAPTATION_VERIFICATION.md` |
| Live adaptation in the public demo | The archive server is compute-disabled by design (no torch, no checkpoints, `/adapt` refused) | **BLOCKED** | `EMBEDDING_ADAPTATION_VERIFICATION.md` §5 |

## What the demo must not claim (and does not)

- The demo shows a **fixed 2,000-candidate cohort per dataset**, not the full pools. The UI says so, and an entity
  with no cohort candidate gets a "true zero" message.
- TransE distance d is not a probability. The rule confidence is not a probability. The UI shows no LLM confidence
  number (browser check "no fabricated confidence/probability number" on every Semantic stage).
- A "plausible" verdict is not an acceptance. Only the participant's review adds a triple.
- The adaptation numbers in the public demo are the manuscript's recorded CoDEx-M results. The local live run uses a
  different checkpoint normalisation, and its numbers are labelled as such.

## Re-running the checks

```
python scripts/final_audit_entity_coverage.py     # coverage/*
python scripts/final_audit_threshold.py           # threshold/*
python scripts/final_audit_semantic.py            # semantic/*
python scripts/final_audit_adaptation.py          # adaptation/*  (local; needs torch and the CoDEx-M checkpoint)
cd frontend && FRONTEND_BASE=<url> AUDIT_TARGET=<name> npx playwright test -c playwright.audit.config.ts
python scripts/final_audit_collect_browser.py docs/final-demo-redesign/final_audit_20261208 local <name>
```
