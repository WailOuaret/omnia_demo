# RELEASE_ACCEPTANCE_MATRIX

## Graph exploration release (local verification 2026-12-05; remote = to be filled by the deployer)

| Gate | Local | Remote (preview → production) | Evidence |
|---|---|---|---|
| A Original cover + Get Started unchanged; CTA → V3; direct routes | PASS | TODO | e2e `cover routes into icde…`; screenshots 01/02 (`icde_evidence/graph_release/screenshots`) |
| B Archive-only; compute refused; no research modules; no external requests | PASS | TODO | `test_archive_service_never_loads_research_or_model_code`, `test_g18_*`, 0 external requests in e2e and capture |
| C Ten datasets; hashes; missing stays missing; two scenarios; evaluation unchanged | PASS | TODO | V3 suite + `MISSING_HPC_ARTIFACTS.md` re-check |
| D Graph defaults/caps, exact counts, paging, ownership, Back, evidence focus, compare, mobile | PASS (G11/G12/G15 partial) | TODO | `GRAPH_EXPLORATION_ACCEPTANCE.md` |
| E Sessions: decisions, undo/reset/export, isolation, ownership token, quotas, TTL | PASS | TODO (Render free disk is ephemeral) | `test_g16_*`, V3 session tests, e2e G16 |
| F Hosting: HTTPS API, rewrites, no localhost, rollback | n/a locally | TODO | `CURSOR_DEPLOY_GRAPH_RELEASE.md`, `ROLLBACK_PRODUCTION.md` |

---

## Previous release (2026-12-05, in production)


| Gate | Result | Evidence |
|---|---|---|
| A Cover + Get Started preserved; CTA → V3 | PASS | Production `/paper-demo`, `/paper-demo?view=get-started`, cover SVG 200 |
| A `/icde` public without `?icde=1` | PASS | `VITE_ICDE_INTERACTIVE=true` build; `/icde` 200 |
| B Archive-only API; compute disabled | PASS | health `compute=disabled`, research modules `[]` |
| B Proxy works via Vercel | PASS | `omnia-plus-demo-lac.vercel.app/api/icde/archive/v1/health` returns archive JSON |
| C Ten datasets in catalog | PASS | health `datasets:10` |
| C No live model execution | PASS | archive service only; no torch/Ollama |
| D Graph defaults 60/120, draw top 10, paged neighbors UI | PASS (code) | store/ScopePanel/IcdeGraph updated; remote UI check deferred to screenshots |
| E Sessions local on Render free (ephemeral) | PARTIAL | sessions dir configured; free plan disk ephemeral |
| F Prior production preserved | PASS | rollback ID `dpl_HbhRwNr3VYyrtPz9NrsdqpKCHrgt` documented |
| Integrity sha256 of text files | PARTIAL | Local OK after LF fix; Render redeploy of `e4afd74` was in progress — may show INTEGRITY_FAILED until live |

## Public URLs

- Site: https://omnia-plus-demo-lac.vercel.app/paper-demo
- ICDE: https://omnia-plus-demo-lac.vercel.app/icde
- API: https://omnia-icde-archive.onrender.com/api/icde/archive/v1/health
- Preview verified: https://omnia-plus-demo-ds09vojiw-artifix1.vercel.app
- Prod deployment: `dpl_4obZHeY9yXHrMkVbLv9AKfkqeJWj`
