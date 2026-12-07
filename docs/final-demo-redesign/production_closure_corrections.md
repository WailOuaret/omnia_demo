# Production closure — targeted corrections (2026-12-07)

**Overall: READY**

## Points addressed

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Evidence-first across full population before pagination; suggested entities | **PASS** | Backend `store.candidates` sorts V1/compare by evidence tier then original rank before paging; suggestions already evidence-first (valid verdict only). Live NELL flowers page tiers sorted. |
| 2 | Availability ≠ inspection/completion | **PASS** | `advanceFromGeneration` leaves present assessments `idle` until `inspect*`; stepper marks `available` only after inspect. |
| 3 | Next skips missing semantic; consistent `nextAvailableStage` | **PASS** | `visibility.nextAvailableStage` + `advanceFromStructural` / `advanceFromSemantic`; empty panels not opened (A21). |
| 4 | Failed LLM ≠ top recommendation tier | **PASS** | Frontend `evidenceTier` and backend suggestions/`has_llm` require valid verdict. |
| 5 | Evaluation distinguishes campaigns | **PASS** | Sparse section states extended `demo_readiness_20261201` ≠ manuscript Table I. |
| 6 | Table II three-run summary primary | **PASS** | Means: frozen 0.00, replay −1.74, rejected +0.61, distill +0.98; per-seed under `<details>`. |
| 7 | Scientific comparison / numerical reports | **PASS** | Prior audit retained: G1 1800/1800; S7 MAE/max/Spearman in `checkpoint_and_s7_verification.csv`; upstream @ `ab855bb`. |
| 8 | Regression tests | **PASS** | Critical 9/9; UI/mobile 6/6 on production. |
| 9 | Live archive + Anoushka + 1800 | **PASS** | `5bf6dd828646c1f5`; Anoushka L2 **6.0128631591796875**; totals 1800/11/1789. |
| 10 | Push + deploy | **PASS** | Public `85c0b75`; private `dda826e`; Vercel `dpl_5kPdY5cNxD5ngFwenuQCygu8hEs2`; VPS image rebuilt (archive data preserved). |
| 11 | Evidence ZIP | **PASS** | `icde_evidence/final_production_closure_20261207.zip` |

## Deployed versions

| Layer | Value |
|---|---|
| Production URL | https://omnia-plus-demo-lac.vercel.app/paper-demo |
| Vercel | `dpl_5kPdY5cNxD5ngFwenuQCygu8hEs2` |
| Public GitHub | `WailOuaret/omnia_plus_demo` @ `85c0b753f05c085a0e52506c1c3cc4b22ed592b2` |
| Private | `agencyartifix/omnia-plus-demo` @ `dda826e` |
| Archive | `5bf6dd828646c1f5` (parent `6250d0663c3e03ec`) |
| VPS | `/opt/omnia-icde-struct-20261207` image `omnia-icde-archive:struct-20261207` |

## Rollback

- Frontend: promote previous Vercel deployment `dpl_2RxuUUoYuesWK9cGGxFHVQAgrJJc` (or earlier).
- Backend: `cd /opt/omnia-icde-simple-20261206 && docker compose -p omnia-icde-archive -f docker-compose.archive.yml up -d` (parent archive without supplementary layer) — only if needed; current archive ID must stay `5bf6dd828646c1f5` for Option C scores.

## Honesty limits (unchanged)

- Sequential generate→filter→LLM on one population not historically evidenced.
- LLM RAG context not archived.
- CoDEx-L unscored by design.
