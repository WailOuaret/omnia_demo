# FINAL_DEPLOYMENT_STATUS — OMNIA+ICDE V3 archive release

Date: 2026-12-05  
Branch: `release/icde-archive`  
Commit: `c662e91`  
Archive ID: `6250d0663c3e03ec` (campaign `demo_readiness_20261201`, seed 42, B=200, P=10000)

## Architecture

| Layer | Host | URL |
|---|---|---|
| Public frontend | Vercel project `omnia-plus-demo` (artifix1) | https://omnia-plus-demo-lac.vercel.app |
| Archive API + data | Render free web `omnia-icde-archive` | https://omnia-icde-archive.onrender.com |
| GitHub | `agencyartifix/omnia-plus-demo` (public for Render fetch) | https://github.com/agencyartifix/omnia-plus-demo |

Vercel rewrites `/api/icde/archive/v1/*` → Render. No live OMNIA/TransE/LLM/adaptation execution.

## Previous production (rollback)

- Prior production deployment: `dpl_HbhRwNr3VYyrtPz9NrsdqpKCHrgt` / `https://omnia-plus-demo-qtdin2x0g-artifix1.vercel.app`
- Alias: https://omnia-plus-demo-lac.vercel.app
- Local V3 backup tag: `backup/icde-v3-pre-release-20261205-1530`

## Visitor journey

1. `/paper-demo` — original OMNIA+ cover (artwork unchanged)
2. `/paper-demo?view=get-started` — original Get Started layout + archive-honest copy
3. `/icde` — V3 archive workspace (`VITE_ICDE_INTERACTIVE=true` in production build)

## Data on Render

Bundled under `runtime_data/` in the release branch (~91 MB): `icde_archive_v3` + `icde_import_v1`. Sessions writable under `runtime_data/archive_sessions` (ephemeral on free plan).

## Not done / honesty

- CoDEx-L S7/TransE/LLM missing (campaign timeout) — generation/explore still available
- Most OMNIA+ top-200 lack recorded TransE distance (11/1800) — UI discloses
- V5 calibrated_signed per-triple still missing locally — aggregate only
- Free Render spins down after idle; first request may be slow

## Rollback

See `ROLLBACK_PRODUCTION.md`.
