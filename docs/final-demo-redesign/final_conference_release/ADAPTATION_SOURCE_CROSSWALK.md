# Adaptation source crosswalk (F05)

Recovered 2026-12-08 from local Dec 5 V2 layer and research tree. Not invented.

## Live session method (preferred for Interactive Validation)

| Field | Value |
|---|---|
| Scientific name | `calibrated_signed` |
| Demo wrapper | `backend/app/icde/adaptation.py` (`learn`, `availability`) |
| Research entry | `omnia-research/omnia-plus-feedback-next/feedback_next/feedback_update_v4.py` → `feedback_update_v4` |
| Loss | `feedback_next/feedback_losses.py` → `signed_feedback` |
| Lock file | `OMNIA_PLUS_FEEDBACK_V5_LOCAL_SUMMARY/pull/DEV_SELECTION_LOCK.json` (method `calibrated_signed`) |
| Local checkpoint | `omnia-research/icde-demo-2027/assets/checkpoints/newest_bern_seed43_best.pt` (sha256 prefix `9f591cf6…`) |
| Lock checkpoint | `980d93a0…` (**not on this machine**; local run recomputes b/T) |
| Score | `s = -‖h+r-t‖₂` (higher is more plausible) |
| Calibration | `b = median(D_cal)`, `T = max(IQR(D_cal), 0.05)` on frozen checkpoint |
| Objective | mean₊ softplus(-(s⁺-b)/T) + mean₋ softplus((s⁻-b)/T) + γ‖θ-θ₀‖² |
| Optimizer | Adam lr `1e-4`, steps `50`, batch `256`, grad clip `1`, entity-norm proj `1`, seed `42`, γ `1e-4` |
| Feedback contract | accept → +; reject → −; correct → +replacement & −original; uncertain excluded |
| Probes | unreviewed candidates frozen at job start; rescored before/after |
| LLM | never fine-tuned |
| Historical local report | `docs/v2/LOCAL_DEMO_STATUS.md` (4-decision AP 0.7437→0.7360; 100-label protocol 0.7437→0.7578) |

**Status:** source recovered. Production archive service remains compute-disabled (`/adapt` → 410). Live enablement requires F06–F08 gates.

## Table II recorded method (Experimental Evaluation only)

| Field | Value |
|---|---|
| Manuscript table | Table II CoDEx-M AP |
| Mode name | `feedback_plus_score_distill_no_replay` |
| Example run | `corrected-seed42-distill-bud-100` (from `icde_v3_evidence_20261205`) |
| Checkpoint SHA256 | `789c63f07417df8f9ed4137a80dcb05db8fb6f1fca70e12e46033e4fc48610ef` |
| Reviews | 100 (52 accept / 48 reject) |
| Probes | 20,622 retrospective labeled test triples |
| AP before / after | 0.665431816180587 → 0.6759593181420758 |
| Distill | `beta_distill=0.1`, `alpha_replay=0` |
| UI | `RefinementView` / archive `GET /adaptation/records` (read-only) |

**Do not claim** live `calibrated_signed` sessions reproduce Table II numbers. Keep recorded AP in Experimental Evaluation only.

## Distinct checkpoints

| Use | Checkpoint | Notes |
|---|---|---|
| WD/NELL sequential structural | `runtime_data/omnia_panther_ckpts_verified/{WD-singer,NELL23K}.pt` | pipeline distances |
| Live CoDEx-M adaptation | `newest_bern_seed43_best.pt` (`9f591cf6…`) | session updates |
| Table II recorded | `789c63f0…` | historical HPC |

Never compare distances across incompatible checkpoints.
