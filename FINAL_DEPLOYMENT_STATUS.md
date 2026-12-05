# FINAL_DEPLOYMENT_STATUS — OMNIA+ICDE V3 exploration release

Date: 2026-12-05  
Branch: `release/icde-archive`  
Commit: `7ed2593` (exploration upgrade)  
Archive ID: `6250d0663c3e03ec` (campaign `demo_readiness_20261201`, seed 42, B=200, P=10000)

## Live (verified)

- **Public site:** https://omnia-plus-demo-lac.vercel.app/paper-demo
- **Interactive ICDE:** https://omnia-plus-demo-lac.vercel.app/icde
- **Production deployment:** `dpl` → https://omnia-plus-demo-ks4n3zw8m-artifix1.vercel.app (promoted from preview `dpl_9sBu74gTnfnU4vrJbaWMv43RVn9F`)
- **Preview verified first:** https://omnia-plus-demo-mz97d2xy1-artifix1.vercel.app
- **Archive API:** https://omnia-icde-archive.onrender.com (`dep-dca36u0m7kps739shdog`, commit `7ed2593`, status live)
- **Overview API check:** `POST /datasets/WD-singer/overview` → `mode=overview`, hubs capped

## Architecture

| Layer | Host | URL |
|---|---|---|
| Public frontend | Vercel project `omnia-plus-demo` (artifix1) | https://omnia-plus-demo-lac.vercel.app |
| Archive API + data | Render free web `omnia-icde-archive` | https://omnia-icde-archive.onrender.com |
| GitHub | `agencyartifix/omnia-plus-demo` | https://github.com/agencyartifix/omnia-plus-demo |

Vercel rewrites `/api/icde/archive/v1/*` → Render. No live OMNIA/TransE/LLM/adaptation execution.

## Exploration release highlights

- Free explore + Scenario 1/2; URL `scenario`, `explore`, `graph`
- Hub-sampled Overview mode; Entity / Completion modes
- Server-side candidate filters; EdgeKind legend toggles
- Pipeline population strip; adaptation list scoped to active dataset (CoDEx-M only non-empty)
- Docs: audit matrix, artifact inventory, provenance, test matrix, limitations, `PUBLIC_ARTIFACT_MANIFEST.json`

## Tests (this release)

- `pytest tests/test_icde_archive.py`: **44 passed**
- Playwright `e2e-archive`: **8 passed** (local archive server :8011)

## Previous production (rollback)

- Prior production: https://omnia-plus-demo-ag0bvq8y7-artifix1.vercel.app / earlier `dpl_HbhRwNr3VYyrtPz9NrsdqpKCHrgt`
- Local V3 backup tag: `backup/icde-v3-pre-release-20261205-1530`

## Visitor journey

1. `/paper-demo` — original OMNIA+ cover
2. Get Started → `/icde?icde=1&scenario=1`
3. Free explore any of 10 verified datasets; Evaluation page for matched Hits@200

## Honesty / gaps

See `docs/EXPLORATION_LIMITATIONS.md` and `MISSING_HPC_ARTIFACTS.md`.

## Rollback

See `ROLLBACK_PRODUCTION.md`.
