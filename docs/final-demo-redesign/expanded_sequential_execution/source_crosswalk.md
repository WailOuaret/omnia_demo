# Source crosswalk — OMNIA paper / code vs OMNIA+ sequential demo

**Pinned local baseline:** `omnia-original-baseline` (fieng94/OMNIA)  
**Paper:** https://arxiv.org/html/2603.11820v1 (Sections III–V, esp. IV-A/B, V-C, V-F)  
**Campaign:** `icde_sequential_demo_20261208_000448`

## Clustering (generation)

| Aspect | Paper / upstream | OMNIA+ sequential policy |
|---|---|---|
| Algorithm | Heads sharing observed (relation,tail); clusters size ≥2; overlapping | Same semantics via L0/A0 indexed grouping |
| Code | `candidates_generation/triple_gen.py` `extract_head_cluster` | Reconstruct memberships on full train graph; persist witnesses |
| Persistence | Not saved in upstream runs | New campaign writes membership dumps |
| Ranking | Upstream does not rank generated set | OMNIA+ stores ranks for reproducibility; **hidden in default UI** |

## Structural threshold

| Aspect | Paper V-C | Upstream `triple_filter.py` | Our frozen checkpoints |
|---|---|---|---|
| Calibration | mean/median ±0.5; pick max validation F1 | mean ± SD offsets + mean; coverage objective | **Recovered** S7 `paper_grid` = paper-style median/mean ±0.5 F1 |
| WD-singer τ | — | — | **5.843656301498413** (median+0.5) |
| NELL23K τ | — | — | **5.336637496948242** (median−0.5) |
| Keep rule | distance below threshold | `distance < threshold` | `eligible ∧ finite ∧ d < τ` |
| Embedding | paper/upstream may differ dim | Upstream driver dim ≠ our ckpts | **dim 50, seed 42, epochs 40, L2** verified `.pt` |

New filter pass applies recovered τ; does **not** claim historical row-level keep masks (those were never recorded; recomputed ≠ `n_kept_recorded`).

## Semantic / RAG

| Aspect | Upstream | Historical demo LLM | Sequential campaign |
|---|---|---|---|
| Prompt scores | 1 / 0 / −1 | Same discrete | Same; **ternary UI** (no collapse non-1→negative as in `result.py`) |
| RAG | MPNet + FAISS / LangChain `prep_llm.py` top_k≈2 | Provenance-only; `retrieved_context_recorded: false` | **Train-only RAG** with saved retrieved triples |
| Gate | After filter in paper narrative | Top-40 by V1 rank, **not** TransE-gated | **Only newly retained IDs** |
| Semantic threshold | None in inspected prompt | None | **None** (no invented %) |
| Model | Mistral-7B | `mistral:latest` | Same digest across workers |

## Adaptation

CoDEx-M recorded adaptation remains offline playback only; interactive session decisions do not retrain embeddings.
