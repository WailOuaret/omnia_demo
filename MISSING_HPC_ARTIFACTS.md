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
