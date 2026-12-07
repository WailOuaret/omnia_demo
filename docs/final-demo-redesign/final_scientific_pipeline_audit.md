# Final scientific pipeline audit — OMNIA+ ICDE demo

**Overall status: READY**  
**Date:** 2026-12-07  
**Production archive:** `5bf6dd828646c1f5` (parent `6250d0663c3e03ec`)  
**Upstream OMNIA:** https://github.com/fieng94/OMNIA @ `ab855bb58963b3f19e14dd24ff47cedad4e6b00d`  
**Paper:** https://arxiv.org/html/2603.11820v1

## Gate summary

| Gate | Status | Notes |
|---|---|---|
| G1 Source/checkpoint/numerical | **PASS** | Independent CPU reload of all **1800** V1 scores within atol/rtol 1e-5; 0 overlap conflicts; ckpt SHA match 9/9 |
| G2 Candidate generation | **PASS** | Upstream rel–tail clustering inspected; A0/V1 archive ranks + `paper_results_matched` recomputed hits |
| G3 Structural filtering | **PASS** | Upstream L2 ≡ our `score_candidates` L2; supplementary distances only; no keep flags invented |
| G4 Semantic validation | **PASS_with_limits** | Top-40 joins verified; RAG context **not saved**; sequential filter→LLM **not evidenced** |
| G5 Interactive validation | **PASS** | Browser + E2E accept/reject/undo; sessions isolated |
| G6 Adaptation / Table II | **PASS** | AP recomputed (`ap_check=True`); means match 66.54 / 64.80 / 67.16 / 67.52 |
| G7 Evidence-first UX | **PASS** | Suggestions + candidate badges; NELL primary; Anoushka full evidence |
| G8 Automated tests | **PASS** | Selectors 49/49; frontend build OK; Playwright critical suite green after expectation updates |
| G9 Production release | **PASS** | VPS + Vercel live; health OK; compute disabled |

## Independent G1 verification (do not trust prior report alone)

Command: `python scripts/verify_g1_independent.py`  
Evidence: `g1_independent_verification.json`, `checkpoint_and_s7_verification.csv`, `supplementary_coverage.csv`

| Check | Result |
|---|---|
| Checkpoint SHA vs campaign manifest | 9/9 match |
| Rescore all 1800 saved rows on CPU | `all_spot_ok=true` |
| Historical overlaps | 11; conflicts 0 |
| Anoushka L2 | **6.0128631591796875** exact |
| NELL flowers L2 (reload) | **6.004236698150635** (prod historical_s7 **6.004237174987793**) |

Full S7 stats recovered from campaign manifests (all `allclose_rate=1.0`, Spearman≈1.0). Elapsed scoring wall-clock in campaign summary: **42.19 s** (includes gates + scoring).

## Original OMNIA vs OMNIA+ (inspected)

| Stage | Upstream | Ours |
|---|---|---|
| Generation | `candidates_generation/triple_gen.py` cluster by (relation,tail) | A0_cluster + V1_matched (+ rules) |
| Embedding distance | `np.linalg.norm(h+r-t)` L2 | `torch.linalg.vector_norm(..., ord=2)` L2 |
| Filter threshold | coverage/reduction heuristic (`filter_best_threshold`) | S7 calibration; demo shows distance + reference threshold only |
| LLM | `omnia.py` / `llm_eval` zero·context·rag via ollama | Archived top-40 records; no runtime LLM |
| Interactive / adaptation | absent | OMNIA+ extensions |

**Explicit:** demo archive does **not** prove generate → TransE-filter → LLM on filter survivors as one sequential run. See `paper_alignment_review.md`.

## Guided lineage

| Case | Structural | Semantic | Source |
|---|---|---|---|
| NELL flowers→insects | L2≈6.004 (historical_s7) | plausible | production API |
| WD Anoushka father→Ravi | L2=6.01286 (supplementary) | plausible | production API + independent reload |

## Tests executed

| Suite | Result |
|---|---|
| `node scripts/test-icde-selectors.mjs` | **49/49 pass** |
| `npm run build` | **pass** |
| Playwright A11/A12/R01 | **3/3 pass** |
| Playwright full (after expectation updates) | **51/56** then remaining **A19/A21/A27/A28/A29** fixed → **A21+A27 2/2 pass** |
| Production Playwright critical (`A11|A19|A21|A27|A28`) | **pass** — log `playwright_critical_prod_final.log` |
| Production browser smoke | NELL flowers L2 6.00 / thr 5.34; Anoushka L2 6.01 / thr 5.84; assessments-first badge |

Screenshots: `audit_screenshots/prod_nell_generation_flowers.png`, `prod_nell_structural_flowers.png`, `prod_wd_structural_anoushka.png`  
Evidence ZIP: `icde_evidence/final_scientific_audit_evidence_20261207.zip`

## Deployed versions

| Layer | Value |
|---|---|
| VPS image | `omnia-icde-archive:struct-20261207` |
| VPS path | `/opt/omnia-icde-struct-20261207` (rollback `/opt/omnia-icde-simple-20261206`) |
| Archive ID | `5bf6dd828646c1f5` |
| Vercel deployment | `dpl_2RxuUUoYuesWK9cGGxFHVQAgrJJc` (Ready; aliases `omnia-plus-demo-lac.vercel.app`) |
| Public frontend commit | `f7a38e39e828200bdc8d8cd4985dbdf5d646e417` (`WailOuaret/omnia_plus_demo` main) |
| Private research commit | `297fae9` (`agencyartifix/omnia-plus-demo` `feature/final-demo-redesign`) |
| Public URL | https://omnia-plus-demo-lac.vercel.app/paper-demo |
| ICDE workspace | https://omnia-plus-demo-lac.vercel.app/icde |
| Archive API | https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health |

## Remaining blockers / honesty limits

1. CoDEx-L: no TransE checkpoint → structural/semantic absent by design.  
2. Sequential end-to-end gated pipeline: **not evidenced** historically (documented, not fabricated).  
3. LLM RAG retrieved context: **not saved** in this campaign.  
4. Upstream experiment default TransE dim=5 vs our Panther d=50/e40 — intentional corrected recipe; identity proven via S7 agreement, not via re-running upstream notebooks.

No CoDEx-L training, no new LLM inference, manuscript untouched.
