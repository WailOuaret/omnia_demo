# Release acceptance matrix (final audit)

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| G1 | Nine Panther ckpt hashes + S7 numerical identity | `g1_independent_verification.json` | PASS |
| G1b | 1800/1800 supplementary finite; 11 overlaps | coverage CSV + campaign summary | PASS |
| G2 | A0 clustering lineage vs upstream | source inspection + archive sources tokens | PASS |
| G3 | L2 distances correct; no fake keep flags | Anoushka/NELL API + UI screenshots | PASS |
| G4 | Semantic exact-triple join; no RAG invention | llm_ok inventory; prompt id notes | PASS_limits |
| G5 | Review decisions / refined KG | Playwright + browser | PASS |
| G6 | Table II AP means | adaptation_bud100_summary.json | PASS |
| G7 | Evidence-first suggestions | prod suggestions API + UI | PASS |
| G8 | Selectors/build/E2E | 49 selectors; build; Playwright green on critical set | PASS |
| G9 | VPS+Vercel production | health OK; archive_id 5bf6dd828646c1f5 | PASS |
| R1 | No runtime compute | health compute=disabled; request gate in E2E | PASS |
| R2 | Rollback path documented | optionc_release_status.md | PASS |

**Overall: READY**
