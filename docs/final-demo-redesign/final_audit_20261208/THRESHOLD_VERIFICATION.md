# Structural Filtering: threshold verification

**Verdict: PASS.** All 4,000 demo-cohort candidates (2,000 per dataset) were checked; there were no errors. The calibration evidence behind τ is weak (see §3).

- Script: `scripts/final_audit_threshold.py`
- Output: `threshold/threshold_verification.json`

## 1. What the demo applies

| | WD-singer | NELL23K |
|---|---|---|
| Model | PyKEEN TransE, dim 50, 40 epochs, lr 0.05, seed 42 | same |
| Checkpoint (sha256, matches the listed SHA256SUMS) | `385726e3…` | `df17531a…` |
| Config fingerprint equals the HPC calibration run | yes (`ed1d2c2f…`) | yes (`54e09081…`) |
| Distance | d = ‖e_h + r − e_t‖₂ | same |
| Training norm (`p_norm`) | 1 (L1) | 1 (L1) |
| Keep rule | finite AND d < τ | same |
| τ | **5.843656** | **5.336637** |
| Retained / filtered out | 1,342 / 658 | 297 / 1,703 |
| Distance range in the cohort | 4.106 – 8.980 | 3.731 – 8.245 |

The UI shows d and τ to 3 decimals everywhere (the batch summary used 4 before this audit). No cohort distance lies within 0.001 of τ, so a 3-decimal display never shows d = τ.

## 2. Checks

| Check | WD-singer | NELL23K |
|---|---|---|
| τ identical in all four records: campaign `protocol.json`, runtime `filter.json`, sequential `calibration/threshold.json`, HPC `S7_adaptive/result.json` | yes | yes |
| Every stored distance recomputed independently with numpy from the checkpoint tables | 2,000 / 2,000; max \|Δ\| 8.9e-7 | 2,000 / 2,000; max \|Δ\| 5.8e-7 |
| Every stored decision equals `d < τ` | 0 violations | 0 violations |
| API rows (in-process archive, every cohort row) equal the stored distance, τ and decision | 2,000 rows, 0 mismatches | 2,000 rows, 0 mismatches |
| Browser: the selected candidate's decision agrees with the displayed d and τ | checked in every scenario with retained or filtered-out candidates (`BROWSER_TEST_RESULTS.json`) | same |

## 3. How τ was chosen (`paper_grid`)

The recovered calibration record is `omnia-research/.../runs_full/<ds>/seed42/S7_adaptive/result.json` → `transe.threshold`.

| | WD-singer | NELL23K |
|---|---|---|
| Labels | 34 validation positives, 500 constructed negatives | 45 validation positives, 500 constructed negatives |
| mean / median of d | 5.3682 / 5.3437 | 5.7302 / 5.8366 |
| Grid (re-derived and identical) | median−0.5 = 4.8437 (F1 0.049), **median+0.5 = 5.8437 (F1 0.082)**, mean−0.5 = 4.8682 (F1 0.042), mean+0.5 = 5.8682 (F1 0.081) | **median−0.5 = 5.3366 (F1 0.162)**, median+0.5 = 6.3366 (F1 0.156), mean−0.5 = 5.2302 (F1 0.137), mean+0.5 = 6.2302 (F1 0.154) |
| τ = argmax F1 | yes | yes |

**Limits of the calibration evidence:**
- The negatives are *constructed*, labelled `CONSTRUCTED_NEGATIVE`, not verified.
- The best F1 values are low: 0.08 and 0.16.
- The per-triple calibration scores are not stored, so the grid and the argmax were re-derived but the F1 values themselves are quoted from the record.

τ is therefore a coarse structural filter, not a calibrated classifier. The UI presents it that way: "d below τ is retained", with no probability.

## 4. Comparison with OMNIA

- **Paper.** The OMNIA paper's threshold rule matches `paper_grid`: four candidates median ± 0.5 and mean ± 0.5, keep the best F1 on validation data. This comes from a summary of the paper and should be checked against the PDF.
- **Upstream code.** The code (`candidates_filtering/triple_filter.py`) uses a different rule: mean ± {0, 0.5, 1}·std, chosen by (1 − reduction) × coverage of the hidden missing set. OMNIA+ follows the paper, not the code. This is recorded in `PAPER_TO_IMPLEMENTATION_MATRIX.md`.
- **Norm.** The checkpoint was trained with the L1 norm but is scored with L2. This is also what the upstream code does (`np.linalg.norm`, L2), and it is reported here and not hidden.
