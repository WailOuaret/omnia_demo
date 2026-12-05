# Missing HPC artifacts

These artifacts are needed for a complete recorded presentation but are not on this machine. Nothing was rerun to fill them; the interface shows each as missing.

| # | Artifact | Expected location / source | Why it matters |
|---|---|---|---|
| 1 | V5 calibrated_signed per-run scores (reviewed batch, probe scores before/after) | HPC runs referenced by V5 MATCHED_ROWS_POINTER.json / runs_pointers | candidate-level playback of the selected objective |
| 2 | paper's earlier retrospective +2.09 pp adaptation result | unknown run directory | the paper cites it; no source record was found locally |
| 3 | WD-singer: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 0/200 V1 top-B triples are in the S7 scoring pool |
| 4 | NELL23K: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 3/200 V1 top-B triples are in the S7 scoring pool |
| 5 | FB15K-237-10: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 0/200 V1 top-B triples are in the S7 scoring pool |
| 6 | FB15K-237-20: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 4/200 V1 top-B triples are in the S7 scoring pool |
| 7 | FB15K-237-50: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 0/200 V1 top-B triples are in the S7 scoring pool |
| 8 | FB15K-237: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 0/200 V1 top-B triples are in the S7 scoring pool |
| 9 | CoDEx-S: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 3/200 V1 top-B triples are in the S7 scoring pool |
| 10 | CoDEx-M: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 1/200 V1 top-B triples are in the S7 scoring pool |
| 11 | WN18RR: TransE scores for OMNIA+ top-B candidates | a structural run scoring the V1 top-B (not produced by the campaign) | only 0/200 V1 top-B triples are in the S7 scoring pool |
| 12 | CoDEx-L: S7_adaptive/COMPLETE.json | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 13 | CoDEx-L: S7_adaptive/candidates.csv | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 14 | CoDEx-L: S7_adaptive/result.json | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 15 | CoDEx-L: S7_adaptive/scoring_pool.csv | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 16 | CoDEx-L: full_summary | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 17 | CoDEx-L: llm_summary | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 18 | CoDEx-L: llm_traces | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |
| 19 | CoDEx-L: stage_status | demo_readiness_20261201/runs_full/CoDEx-L/... | campaign run incomplete for this stage |

To add any of them: copy the files read-only next to the campaign, rerun `python scripts/build_icde_archive.py` (preparation only), restart the archive service. The build re-verifies and re-hashes everything.

## Re-check for the graph exploration release (2026-12-05) — search only, nothing rerun

Searched the local folders under `omnia folders/` (research tree, HPC transfer folders, evidence packages) by file name and content.

| # | Finding | Effect on the demo |
|---|---|---|
| 1 | `omnia-research/icde-demo-2027/scenarios/feedback_v4p1_calibrated_signed.json` is a **V4.1** replay (CoDEx-M, run `runs/feedback_v4p1/locked/calibrated_signed/bud_100/rev43/710e2c201bf98dac`, 5 of 100 recorded reviews, classification-pool AP +4.12 pp). It is **not** the V5 calibrated_signed per-triple trace. | Not imported. Using it as "the paper's method" would mix methods. Still missing. |
| 2 | Source of the paper's **+2.09 pp**: `omnia-research/omnia-plus-feedback-next/analysis/v6/SUPERVISOR_SUMMARY.md` and `ICDE_SCIENTIFIC_RECOMMENDATION.md` cite the **V5b retrospective +2.095 pp** (classification result; V6 D_dev R100 mean +1.35 pp). | Origin identified for author review (`PAPER_ALIGNMENT_NOTES.md`). Its per-triple trace is still not on this machine, so the UI keeps showing the aggregate only. |
| 3 | No saved per-row TransE keep decisions, no retrieved RAG context, no CoDEx-L S7/LLM outputs were found. | Unchanged: shown as not recorded / missing. |

The archive (`6250d0663c3e03ec`) was not rebuilt; all hashes are unchanged.
