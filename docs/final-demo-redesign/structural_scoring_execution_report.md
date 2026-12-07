# Structural scoring execution report (Option C)

**Campaign:** `icde_struct_top200_20261207_v1`  
**Date:** 2026-12-07  
**Device:** local CUDA (RTX 4060)  
**Elapsed scoring wall-clock:** **42.2 s** (9/9 datasets)

## Checkpoint verification

Nine Panther `transe_s42_d50_e40.pt` files transferred under `runtime_data/omnia_panther_ckpts_verified/`. Local SHA-256 matched remote for all nine. CoDEx-L left unchanged (no original checkpoint).

## S7 compatibility gates (preregistered)

Tolerance: `atol=1e-5`, `rtol=1e-5`, min sample 50, min Spearman 0.99.  
Full S7 pool (10,000 rows) also scored per dataset after sample pass.

| Dataset | Gate sample | Full S7 allclose | MAE (full) | Max abs err | Overlap V1∩S7 | Status |
|---|---:|---:|---:|---:|---:|---|
| WD-singer | 60/60 | 1.0 | 7.24e-08 | 4.77e-07 | 0 | PASS |
| NELL23K | 60/60 | 1.0 | 7.03e-08 | 9.54e-07 | 3 | PASS |
| FB15K-237-10 | 60/60 | 1.0 | 7.00e-08 | — | 0 | PASS |
| FB15K-237-20 | 60/60 | 1.0 | 8.67e-08 | — | 4 | PASS |
| FB15K-237-50 | 60/60 | 1.0 | 8.95e-08 | — | 0 | PASS |
| FB15K-237 | 60/60 | 1.0 | 1.02e-07 | — | 0 | PASS |
| CoDEx-S | 60/60 | 1.0 | 8.38e-08 | — | 3 | PASS |
| CoDEx-M | 60/60 | 1.0 | 1.15e-07 | — | 1 | PASS |
| WN18RR | 60/60 | 1.0 | 9.25e-08 | — | 0 | PASS |
| CoDEx-L | — | — | — | — | — | SKIPPED (no checkpoint) |

**FAIL:** none. Quarantined: none.

## Coverage

| Metric | Count |
|---|---:|
| Eligible datasets scored | 9 |
| Finite V1 top-200 distances | **1800** |
| Historical S7 overlaps preserved | 11 |
| Incremental supplementary assessments | **1789** |
| Denominator all V1 (10×200) | 2000 (90.0% coverage) |
| Denominator eligible nine | 1800 (100%) |

Historical exact-triple S7 values win on merge. Supplementary fills missing rows only. `historical_filtering_decision=null` for supplementary rows (threshold shown as reference only).

## Archive merge

| Field | Value |
|---|---|
| Parent archive_id | `6250d0663c3e03ec` |
| New archive_id | `5bf6dd828646c1f5` |
| Layer | `runtime_data/icde_archive_v3/supplementary_structural/` |
| Spot check | WD-singer Anoushka `(Q259379,P22,Q103774)` → `transe_l2=6.0128631591796875`, `source=supplementary`, semantic `plausible` |

## UI

- Evidence-first candidate list and suggestions (presentation order; original ranks unchanged).
- Auto-skip Structural/Semantic when no recorded assessment; discreet skipped stepper state.
- Primary guided scenario remains NELL23K flowers→insects complete-chain; WD-singer Anoushka is a full-evidence second example.

## Non-goals respected

No CoDEx-L training, no new LLM inference, manuscript untouched, historical evaluation tables unchanged.
