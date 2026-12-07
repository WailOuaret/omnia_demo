# Paper alignment review (private; manuscript untouched)

## Original OMNIA (arXiv 2603.11820v1 / ICDE 2026)

Upstream inspected: `https://github.com/fieng94/OMNIA` commit **`ab855bb58963b3f19e14dd24ff47cedad4e6b00d`**.

| Paper claim | Upstream code | OMNIA+ demo stance |
|---|---|---|
| Candidate generation by relation–tail clustering and propagation | `candidates_generation/triple_gen.py` `extract_head_cluster` / `generate_combination_cluster` | Preserved as **A0_cluster** (OMNIA baseline) |
| Embedding filter then LLM validation (sequential design) | `candidates_filtering/*`, `experiment/filtering.py`, `omnia.py` | **Design intent** of OMNIA; demo archive does **not** prove sequential execution on one shared list |
| Distance = ‖h+r−t‖ | `get_emb_transe.compute_dist_emb` uses `np.linalg.norm` (L2) | Same L2 in `corrected_transe.score_candidates`; train `scoring_fct_norm` p=1 is separate |
| LLM zero/context/RAG | `llm_eval/eval.py`, `experiment/prep_llm.py` | Historical campaign: recorded top-40 LLM traces; **RAG retrieved context was not saved** |

## Intentional OMNIA+ extensions (not upstream bugs)

1. **V1_matched**: clustering ∪ bounded two-hop rules from the observed KG, matched ranking/budgets.
2. **Corrected TransE** checkpoints (seed 42, d=50, e=40) with leakage-aware calibration (S7_adaptive pool).
3. **Interactive Validation** and session-local refined KG (no live model update).
4. **Feedback-driven adaptation** offline on CoDEx-M (Table II protocol).

## Table I / Dec-1 recovery (demo campaign)

From `paper_results_matched.csv` (recomputed hits match recorded):

| Dataset | A0 hits@200 | V1 hits@200 | Δ |
|---|---:|---:|---:|
| WD-singer | 7 | 41 | +34 |
| NELL23K | 9 | 3 | −6 |

Earlier campaign numbers (523→609 full / 4→27 top200, etc.) belong to a **different** campaign and must not be merged into Dec-1 tables. Manuscript left unchanged.

## Table II adaptation (CoDEx-M, budget 100, seeds 42–44)

From archived `adaptation/records.json` with `ap_check=True` (AP recomputed from 20,622 probe scores; review∩probe=0):

| Mode | Mean AP after | Δ vs 66.54% before |
|---|---:|---:|
| Frozen | 66.54% | 0.00 |
| Compute-matched replay, no feedback | 64.80% | −1.74 |
| Rejected feedback + replay | 67.16% | +0.61 |
| Feedback + score distillation | 67.52% | +0.98 |

Matches the authorized narrative. No significance claims; no live training on the demo.

## Critical honesty statement

**An end-to-end sequential experiment (generate → TransE-filter → LLM on survivors of that filter) is NOT evidenced by the ICDE demo archive.**  
Populations are: V1 top-200 generation; separate S7 TransE scoring pool (+ supplementary V1 distances); LLM on ungated top-40 OMNIA+. A candidate with both assessments available is an **exact-triple join**, not proof of historical sequential gating.
