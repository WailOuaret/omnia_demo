# Semantic protocol metadata — diverse_regions_v1

Campaign: `icde_diverse_regions_v1_20261208_014047`  
Archive after integrity remesh: `5a4a5425c49d5291` (parent preview `447707780a5d1372`, scientific parent `8791fc978e9922ee`)

## Model

| Field | Value |
|-------|-------|
| Ollama model | `mistral:latest` |
| Content digest | `6577803aa9a036369e481d648a2baebb381ebc6e897f2bb9a766a2aa7bfbc1cf` |
| Temperature | `0.1` |
| Prompt family | Score: 1 / 0 / -1 with short justification |

## Retrieval protocol (distinct from embedding RAG)

| Protocol | Used here? |
|----------|------------|
| **Structured relation–entity overlap retrieval** (same relation + entity overlap scoring over training triples) | **Yes** |
| Embedding-similarity RAG (vector nearest-neighbour over embeddings) | **No** |

Do not describe this campaign’s context as embedding-similarity retrieval. Retrieved items are **observed KG facts** selected by structured overlap; LLM free-text after `Score:` is the model’s explanation, stored separately as `raw`/`answer`.

## WD-singer reconcile

- Canonical records: **1342** unique retained identities (1:1 with structural retained)
- Malformed source lines recovered around: 2
- Duplicate groups collapsed: 40
- Attempt-selection policy (outcome-blind): `progress_last` → sequential reuse → archive → `records_last` → fresh rerun only if none recoverable
- Four named conflicts logged; progress_last wins when present

## NELL23K reuse audit (corrected)

| Source | Count |
|--------|------:|
| Campaign-fresh assessments (`progress.jsonl`) | 244 |
| Exact-triple sequential T4 reuse | 53 |
| Total retained | 297 |

Prior summary claim “297 reused / 0 new” was **incorrect metadata**. Verdicts were preserved; reuse flags were corrected.
