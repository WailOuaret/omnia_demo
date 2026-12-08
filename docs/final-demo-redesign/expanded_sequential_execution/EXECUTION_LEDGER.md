# OMNIA+ Expanded Sequential Execution Ledger

**Campaign:** `icde_sequential_demo_20261208_000448`  
**Started:** 2026-12-08T00:04:48+01:00  
**Parent archive:** `5bf6dd828646c1f5` (immutable; still served in production)  
**Private tip:** `61a1982` on `feature/final-demo-redesign`  
**Public tip:** `4703b32` on `WailOuaret/omnia_plus_demo`  
**Vercel:** `dpl_9o7c6nchdDgoxxJAqeCSwbr6dGf7` → https://omnia-plus-demo-lac.vercel.app  
**Rollback VPS:** `/opt/omnia-icde-struct-20261207` · prior Ready deploy `omnia-plus-demo-i8ikompts-artifix1.vercel.app`

## Thresholds (frozen)

| Dataset | τ | Policy |
|---|---|---|
| WD-singer | 5.843656301498413 | paper_grid median+0.5 |
| NELL23K | 5.336637496948242 | paper_grid median−0.5 |

## Step status

| Step | Status | Notes |
|---|---|---|
| E00 | PASS | Baseline + campaign dir |
| E01 | PASS | `source_crosswalk.md` |
| E02 | PASS | Local RTX 4060 + Ollama mistral; Panther inventory |
| E03 | PASS | Nested T1–T4 manifests (10k pool) |
| E04 | PASS | Cluster/rule evidence |
| E05 | PASS | Structural filters all tiers; T3/T4 scored on CUDA |
| E06 | PASS | Train-only retrieval manifests |
| E07 | PASS | T1–T3 gated LLM complete; T4 running |
| E08 | PASS | Batch Next without row selection; help tips; dataset summary |
| E09 | PASS (partial) | Scientific conservation T1–T3; UI typecheck; sequential API merge pending |
| E10 | PASS (UI) | Private+public push; Vercel prod; archive ID unchanged |
| E11 | PASS (partial) | T2/T3 complete; T4 distances done, LLM in progress |
| E12 | BLOCKED | Full sequential archive not yet on VPS (parent preserved) |
| E13 | RUNNING | Ledger + scientific status; evidence under `campaigns/...` |

## Scientific counts (complete tiers)

| Dataset | Tier | In | Ret | Out | Plausible | Implausible |
|---|---|---:|---:|---:|---:|---:|
| WD-singer | T1 | 40 | 7 | 33 | 7 | 0 |
| WD-singer | T2 | 200 | 11 | 189 | 11 | 0 |
| WD-singer | T3 | 500 | 234 | 266 | 221 | 13 |
| NELL23K | T1 | 40 | 6 | 34 | 3 | 3 |
| NELL23K | T2 | 200 | 40 | 160 | 21 | 19 |
| NELL23K | T3 | 500 | 95 | 405 | 32 | 63 |

## Readiness

- **READY_PARTIAL** for sequential science T1–T3 (both datasets) + UI batch navigation on production.
- Sequential intermediate sets live privately under `campaigns/icde_sequential_demo_20261208_000448/` until a new archive ID is built and VPS-swapped.
- Production still serves Option C archive `5bf6dd828646c1f5` (correct parent preservation).
