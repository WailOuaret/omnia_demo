# Embedding adaptation from feedback: verification

**Verdict:**

| What | Status | Note |
|---|---|---|
| Genuine adaptation (local) | PASS | All checks below pass |
| Recorded adaptation results in the public demo | PASS | Evaluation → Adaptation page |
| Live adaptation in the public demo | BLOCKED | Exact blocker in §5 |

- Script: `scripts/final_audit_adaptation.py`
- Output: `adaptation/adaptation_verification.json` (full input and output of every run)

## 1. Method (unchanged)

- **Code.** `backend/app/icde/adaptation.learn` → `feedback_next.feedback_update_v4`, method `calibrated_signed`, used unmodified.
- **Model.** CoDEx-M TransE checkpoint `newest_bern_seed43_best.pt`, sha256 `9f591cf6…`, checked before loading.
- **Objective.** softplus(−(s⁺ − b)/T) + softplus((s⁻ − b)/T) + γ‖θ − θ₀‖².
- **Optimisation.** Adam, lr 1e-4, 50 steps, batch 256, gradient clip 1, γ = 1e-4, seed 42. CPU, about 2 s per update.
- **Normalisation.** (b, T) = (−0.817, 0.247), recomputed on D_cal for this checkpoint. The manuscript experiment locked (−0.653, 0.419) for checkpoint `980d93a0…`. The live numbers below are therefore **not** the manuscript's numbers; the manuscript's numbers are shown as recorded results on the Evaluation page.
- **Feedback mapping.** Accepted → positive, rejected → negative. Uncertain and pending decisions are not used. With no accepted or rejected decision, no update happens.

## 2. Scenario (manuscript, "KG Refinement through User Feedback": accept one occupation and reject another for the same person)

- **Person.** Bunk Gardner (`Q1009499`); observed occupations: saxophonist, multi-instrumentalist.
- **Accepted.** occupation = musician (`Q639669`), from the CoDEx-M *validation* positives.
- **Rejected.** occupation = record producer (`Q183945`), from the CoDEx-M *validation* verified negatives. No test label is used.
- **Probes.** The 30 highest-scored *unreviewed* occupation candidates of the same person under the original model. They are frozen when learning starts and never used for training.

| Rank before | Rank after | Occupation (unreviewed) | Score before | Score after | Δ |
|---|---|---|---|---|---|
| 1 | 1 | singer | −0.4772 | −0.5655 | −0.0883 |
| 2 | 2 | actor | −0.4916 | −0.5812 | −0.0896 |
| 3 | 3 | screenwriter | −0.4940 | −0.5814 | −0.0874 |
| 4 | 4 | television actor | −0.4986 | −0.5881 | −0.0895 |
| 5 | 5 | journalist | −0.4989 | −0.5888 | −0.0899 |
| 6 | 6 | singer-songwriter | −0.5001 | −0.5889 | −0.0888 |
| 7 | 7 | writer | −0.5035 | −0.5932 | −0.0897 |
| 8 | 8 | composer | −0.5063 | −0.5965 | −0.0902 |
| 9 | 10 | stage actor | −0.5077 | −0.5978 | −0.0900 |
| 10 | 11 | businessperson | −0.5081 | −0.5983 | −0.0902 |
| 11 | 9 | translator | −0.5089 | −0.5969 | −0.0880 |
| 12 | 12 | film actor | −0.5107 | −0.5989 | −0.0882 |

Rows 13–30 are in the JSON.

**What the update did (measured):**

- **Reviewed triples.** Accepted −0.4882 → −0.5293; rejected −0.5302 → −0.6679. The margin accepted − rejected grew from 0.042 to 0.139, in the intended direction. Both absolute scores fell: one person's accept and reject share the head and the relation, so the update mostly moved them.
- **Unreviewed probes.** All shifted down by 0.087–0.091. 11 of 30 ranks changed, with Spearman 0.997 before vs after. With one accept only, the probes move *up* (mean +0.085). The update is real but small and mostly uniform for a single person.
- **Held-out dev AP** (3,092 CoDEx-M validation triples, never trained on). 74.37 → 74.02 (−0.35 pp) after these two decisions. A single person's feedback is not expected to improve global AP, and this is reported as measured.
- **Weight drift.** L2: entities 0.088, relations 0.051. Three entities and one relation were touched.

## 3. Checks

| Check | Result |
|---|---|
| Parameters change (sha256 before ≠ after) | PASS (`7690434d…` → `f281894a…`) |
| Independent numpy rescoring of the reviewed triples equals the model's scores | PASS (max \|Δ\| 1.5e-8) |
| Swapped decisions (accept ↔ reject) give a different update | PASS (`f97f8d6c…`) |
| Same feedback twice gives the same model (deterministic) | PASS |
| Undo = recompute from the remaining decisions; equals the model trained on them alone | PASS |
| Pretrained checkpoint unchanged after all runs (session isolation; Reset returns it) | PASS (`7690434d…` before and after) |
| No accepted or rejected decision → no update (status UNAVAILABLE) | PASS |
| Probes exclude reviewed triples | PASS |
| Margin accepted − rejected increases | PASS |

## 4. Session isolation in the public demo

- Review decisions are stored per browser session.
- Browser test `EDGE_session_isolation`: participant A accepts a candidate (decided 1); participant B, in another browser context on the same scope, still has decided 0.
- Every adaptation run starts from the immutable pretrained parameters, so one participant's update can never reach another's (verified by the unchanged sha above).

## 5. Exact blocker for live adaptation in the public demo

- The production backend is the archive service: `"mode": "archive"`, `"compute": "disabled"`, `"loaded_research_or_model_modules": []`.
- Its router refuses `/adapt…`, `/train`, `/infer` and `/run` by design (`FORBIDDEN` in `backend/app/icde_archive/app.py`).
- The VPS container has neither torch, the research package `feedback_next`, nor the CoDEx-M checkpoint.

Enabling live adaptation publicly would require:

1. a container with torch (CPU is enough: about 2 s per update);
2. the `feedback_next` package and the CoDEx-M checkpoint, checked by sha;
3. a session-scoped adaptation endpoint with rate limits.

That is a new deployment surface. It was not authorised in this release and was not attempted. The public demo shows the recorded adaptation results, labelled as recorded.
