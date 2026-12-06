# FINAL_DEPLOYMENT_STATUS

## Graph exploration release — LIVE (2026-12-06)

| Item | Value |
|---|---|
| Branch | `release/icde-graph-exploration` @ `9b84c43` (pushed to `artifix`) |
| Commits | `28f9ed4` archive API · `e25e84b` UI · `ebb7009` docs/handoff · `9b84c43` Vercel → Hostinger VPS |
| Based on | `release/icde-archive` @ `0171755` (backup tag `backup/icde-release-pre-graph-20261205-1730`) |
| Archive | `6250d0663c3e03ec` (unchanged, hashes verified on VPS) |
| Tests (local) | 78 backend · 23 unit · 15 browser e2e |
| Tests (production) | Playwright against prod alias: **15 passed** (2026-12-06) |
| Deployment | **Live.** Frontend on Vercel; archive API on Hostinger VPS (not Render). |

### Live URLs / IDs

| Layer | Value |
|---|---|
| Public site | https://omnia-plus-demo-lac.vercel.app/paper-demo |
| Interactive ICDE | https://omnia-plus-demo-lac.vercel.app/icde |
| Production deployment | `dpl_E1ognUt24aNdGm2UAFxuKif1rEs7` → https://omnia-plus-demo-4y5irb4yd-artifix1.vercel.app |
| Preview verified first | https://omnia-plus-demo-odz8ego6k-artifix1.vercel.app (`dpl_96vqSHbWhCLP7Lp9p256kWcFAwPo`) |
| Archive API (VPS) | https://omnia-icde.179.198.195.101.sslip.io |
| Health | https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health |
| VPS host | `srv1941885.hstgr.cloud` / `179.198.195.101` (Docker Compose `docker-compose.archive.yml`, container `omnia-icde-archive`) |
| Previous prod (rollback) | https://omnia-plus-demo-ks4n3zw8m-artifix1.vercel.app |

### Architecture

| Layer | Host | URL |
|---|---|---|
| Public frontend | Vercel project `omnia-plus-demo` (artifix1) | https://omnia-plus-demo-lac.vercel.app |
| Archive API + data | Hostinger VPS (Docker + nginx + sslip.io TLS) | https://omnia-icde.179.198.195.101.sslip.io |
| GitHub | `agencyartifix/omnia-plus-demo` | branch `release/icde-graph-exploration` |

Vercel rewrites **every** `/api/*` → VPS. Legacy `/api/icde/v1/*` returns **410** JSON (not SPA HTML). No live OMNIA/TransE/LLM/adaptation execution.

### Why VPS instead of Render

Owner instruction: keep Vercel for the website; use the Hostinger VPS for archive API capacity (loading nodes/results across all datasets). Render service `omnia-icde-archive` was **not** updated for this release (`release/icde-archive` remains at `0171755`).

### Production smoke (verified)

- `/` → `/paper-demo` · `/paper-demo` 200 · `/icde` 200 · cover SVG 200
- `/api/icde/archive/v1/health` → `status=OK`, `mode=archive`, `compute=disabled`, `datasets=10`, `archive_id=6250d0663c3e03ec`
- Overview CoDEx-S → 60 nodes / 120 edges
- Session create returns owner `token`; wrong token → 404
- CoDEx-L English (`Q1860`) expansion-preview → exact counts (`incident_triples=8114`)
- Legacy `/api/icde/v1/health` POST → **410** `application/json`
- Playwright prod: **15 passed**

### Env vars on VPS (names only)

Defaults used unless set: `OMNIA_ICDE_RATE_PER_MIN`, `OMNIA_ICDE_MAX_DECISIONS`, `OMNIA_ICDE_MAX_SESSIONS`, `OMNIA_ICDE_SESSION_TTL_S`, `OMNIA_ICDE_ALLOWED_ORIGINS` / `OMNIA_ICDE_ALLOWED_ORIGIN_REGEX`. No secrets written to the repo.

### Honesty / gaps

See `docs/EXPLORATION_LIMITATIONS.md` and `MISSING_HPC_ARTIFACTS.md`. G15 (200% zoom / SR) and browser long-task profiling remain partial.

## Rollback

Frontend: `npx vercel rollback` to prior production `omnia-plus-demo-ks4n3zw8m-artifix1.vercel.app` (or the ID recorded at promote time).  
Backend: restore previous VPS Docker image/compose revision; frontend and backend must roll back **together** (owner-token sessions). Details: `ROLLBACK_PRODUCTION.md`.

---

## Previous release (superseded 2026-12-06)

Date: 2026-12-05  
Branch: `release/icde-archive`  
Commit: `7ed2593` / `0171755`  
API was on Render: https://omnia-icde-archive.onrender.com  
Frontend prod: https://omnia-plus-demo-ks4n3zw8m-artifix1.vercel.app
