# Sequential campaign scientific status

**Campaign:** `icde_sequential_demo_20261208_000448`  
**Parent archive (immutable):** `5bf6dd828646c1f5`  
**Model:** `mistral:latest` digest `6577803aa9a036369e481d648a2baebb381ebc6e897f2bb9a766a2aa7bfbc1cf`  
**Thresholds:** WD τ=5.843656301498413 · NELL τ=5.336637496948242 (`paper_grid`)  
**RAG:** train-only structured retrieval (top_k=2); documented OMNIA+-demo adaptation of upstream FAISS path  
**Keep rule:** `eligible ∧ finite ∧ d < τ` (new pass; not historical keep masks)

## Per-tier counts

| Dataset | Tier | Input | Retained | Filtered | LLM plausible | implausible | uncertain | errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| WD-singer | T1 | 40 | 7 | 33 | 7 | 0 | 0 | 0 |
| WD-singer | T2 | 200 | 11 | 189 | 11 | 0 | 0 | 0 |
| WD-singer | T3 | 500 | 234 | 266 | 221 | 13 | 0 | 0 |
| WD-singer | T4 | 1000 | 673 | 327 | (running) | | | |
| NELL23K | T1 | 40 | 6 | 34 | 3 | 3 | 0 | 0 |
| NELL23K | T2 | 200 | 40 | 160 | 21 | 19 | 0 | 0 |
| NELL23K | T3 | 500 | 95 | 405 | 32 | 63 | 0 | 0 |
| NELL23K | T4 | 1000 | 230 | 770 | (running) | | | |

## Readiness

- **T1–T3:** scientifically complete (structural conservation + gated semantic conservation) for both datasets → **READY_PARTIAL** for sequential evidence.
- **T4:** distances complete; semantic in progress.
- Production archive remains Option C parent until sequential layer is packaged into a new archive ID and VPS-swapped under gates.
