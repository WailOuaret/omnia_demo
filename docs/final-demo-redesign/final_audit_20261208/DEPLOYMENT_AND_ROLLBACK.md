# OMNIA+ — deployment record and rollback (2026-12-08)

Claude Code performed every step below, after the local verification. No archive content changed: the served
archive stays `9117623da0c8a674` (`icde_archive_v3`, compute disabled).

## 1. What was deployed

| Target | Before | After | When (UTC+1) | Verified |
|---|---|---|---|---|
| VPS backend (`atlas-vps`, `/opt/omnia-icde-diverse-20261208`, compose project `omnia-icde-archive`) | image `omnia-icde-archive:embedding-rag-20261208` (`sha256:910ac67a…`) | image `omnia-icde-archive:final-audit-20261208` (`sha256:3c9bd994…`), started 09:16:24 | 09:16 | `/health` OK, archive `9117623da0c8a674`, compute disabled; `mix` interleave, `clusters` evidence and suggestion filter checked through the public `/api` rewrite |
| Vercel frontend, step 1 (`artifix1/omnia-plus-demo`, alias `omnia-plus-demo-lac.vercel.app`) | `omnia-plus-demo-9hpmcl6xm-artifix1.vercel.app` | `omnia-plus-demo-dzql9f1o3-artifix1.vercel.app` (`dpl_7UxUpAHQh7iMi5t1Fi4tuZZVPj2e`), promoted from preview `omnia-plus-demo-bqxfye4zr` (commit `82fc2a6`) | 09:31 | Preview gate 22/22 (`browser_run_preview_bqxfye4zr.log`). Production served the same bundle (`assets/index-CHZ42svT.js`). Full production run: **57/57 tests, 2,163/2,163 checks** (`browser_run_production_dzql9f1o3.log`). Its screenshots showed 2-decimal d/τ in the refinement inspector, fixed in step 2 (ledger A17) |
| Vercel frontend, step 2 (current) | `omnia-plus-demo-dzql9f1o3` | **`omnia-plus-demo-hhfxkxjcr-artifix1.vercel.app`** (`dpl_HZSozexgcRboB3XEWyWaD5PQowv5`), promoted from preview `omnia-plus-demo-hldaiutvw` (commit `a587530`) | 10:02 | Preview gate 10/10 named scopes (`browser_run_preview_hldaiutvw.log`). Production serves the same bundle (`assets/index-C9v5lGv9.js`). Final full production run: **57/57 tests, 2,169/2,169 checks** (`browser_run_production.log`) |
| Git `agencyartifix/omnia-plus-demo` (public) | `feature/final-demo-redesign` at `517e6c1` | `dc2a516` at 09:22, then fast-forwarded to the audit's docs commit (`dc2a516` → `82fc2a6` → `a587530` → docs) | 09:22 / after the docs commit | `git push` output |
| Git `WailOuaret/omnia_demo` (public) | `feature/final-demo-redesign` at `517e6c1` | **not pushed**: HTTP 403, the stored GitHub credential (`agencyartifix`) has no write access | — | BLOCKED |

### Backend files changed on the VPS (and nothing else)

`backend/app/icde_archive/{app,store,evidence,limits}.py`. The sha256 values after upload equal the local committed files:

| File | sha256 |
|---|---|
| app.py | `0797f55e…` |
| store.py | `c052e224…` |
| evidence.py | `8202b3cb…` |
| limits.py | `bfcd8f23…` |

The other 27 Python files under `backend/` on the VPS already equalled the repository (31 hashed, 4 differed; compared before upload).

### Frontend build

Built from a clean export of the commit (`git archive <commit> frontend vercel.json .vercelignore`, plus the
`.vercel` link), with the `vercel.json` build command. No `runtime_data`, `campaigns` or local files were uploaded.

## 2. Rollback

**Backend (about 10 s, no rebuild; the old image is still cached):**
```
ssh atlas-vps
cd /opt/omnia-icde-diverse-20261208
B=/opt/omnia-icde-diverse-20261208.bak_pre_final_audit_20261208_091602
cp $B/backend_app_icde_archive/{app,store,evidence,limits}.py backend/app/icde_archive/
cp $B/docker-compose.archive.yml docker-compose.archive.yml     # image tag back to embedding-rag-20261208
docker compose -p omnia-icde-archive -f docker-compose.archive.yml up -d
curl -s http://127.0.0.1:8011/api/icde/archive/v1/health        # archive_id 9117623da0c8a674
```
The new frontend works with the old backend (it falls back when `mix` and `clusters` are missing), but rolling back
both is cleaner.

**Frontend** (run in a folder linked to `artifix1/omnia-plus-demo`):
```
vercel promote https://omnia-plus-demo-dzql9f1o3-artifix1.vercel.app --yes   # previous audited build (82fc2a6), 57/57 on production
vercel promote https://omnia-plus-demo-9hpmcl6xm-artifix1.vercel.app --yes   # build before this audit (Cursor, 2026-12-08)
```

## 3. Re-test after any change

```
cd frontend
FRONTEND_BASE=https://omnia-plus-demo-lac.vercel.app AUDIT_TARGET=production \
  npx playwright test -c playwright.audit.config.ts final-audit.spec.ts final-audit-edge.spec.ts
python ../scripts/final_audit_collect_browser.py ../docs/final-demo-redesign/final_audit_20261208 production
```
(The audit config reads `FRONTEND_BASE`. The older `e2e-archive` suites read `ICDE_BASE_URL`.)
