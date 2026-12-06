# RELEASE_ACCEPTANCE_MATRIX

## Graph exploration release (local 2026-12-05; remote verified 2026-12-06 on Vercel + Hostinger VPS)

| Gate | Local | Remote (preview → production) | Evidence |
|---|---|---|---|
| A Original cover + Get Started unchanged; CTA → V3; direct routes | PASS | PASS | Prod `/paper-demo` `/icde` 200; Playwright prod 15/15 incl. cover route |
| B Archive-only; compute refused; no research modules; no external requests | PASS | PASS | Prod health `compute=disabled`, modules `[]`; legacy `/api/icde/v1` → 410 JSON; e2e compute refused |
| C Ten datasets; hashes; missing stays missing; two scenarios; evaluation unchanged | PASS | PASS | health `datasets:10`, archive_id `6250d0663c3e03ec`; e2e all ten VERIFIED |
| D Graph defaults/caps, exact counts, paging, ownership, Back, evidence focus, compare, mobile | PASS (G11/G12/G15 partial) | PASS | Prod overview 60/120; CoDEx-L English preview exact; Playwright G04/G05/G06/G15 |
| E Sessions: decisions, undo/reset/export, isolation, ownership token, quotas, TTL | PASS | PASS | Prod session token + wrong-token 404; e2e G16; VPS disk persists across container restarts (compose volume) |
| F Hosting: HTTPS API, rewrites, no localhost, rollback | n/a locally | PASS | `vercel.json` → `omnia-icde.…sslip.io`; preview then prod promote; rollback IDs in `FINAL_DEPLOYMENT_STATUS.md` |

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

## Public URLs (graph exploration release, 2026-12-06)

- Site: https://omnia-plus-demo-lac.vercel.app/paper-demo
- ICDE: https://omnia-plus-demo-lac.vercel.app/icde
- API (Hostinger VPS): https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health
- Preview verified: https://omnia-plus-demo-odz8ego6k-artifix1.vercel.app
- Prod deployment: `dpl_E1ognUt24aNdGm2UAFxuKif1rEs7`
- Prior prod (rollback): https://omnia-plus-demo-ks4n3zw8m-artifix1.vercel.app
- Render (not used for this release): https://omnia-icde-archive.onrender.com left on previous commit
