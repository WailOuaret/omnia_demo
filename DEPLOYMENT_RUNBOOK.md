# DEPLOYMENT_RUNBOOK — OMNIA+ICDE V3

## Stack

- **Frontend:** Vercel `omnia-plus-demo` (artifix1)
- **Archive API:** Render `omnia-icde-archive` (`srv-dca29puk1f9s738hc180`)
- **Git:** `agencyartifix/omnia-plus-demo` branch `release/icde-archive`

## Deploy frontend (preview then promote)

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
npx vercel --yes
npx vercel promote <preview-url> --yes
```

Root `vercel.json` builds `frontend` with `VITE_ICDE_INTERACTIVE=true` and rewrites `/api/icde/archive/v1/*` to Render.

## Deploy / redeploy archive API

Push to `release/icde-archive`, or:

```
Render dashboard → omnia-icde-archive → Manual Deploy
```

Env (names only): `PYTHON_VERSION`, `RENDER`, `OMNIA_ICDE_PUBLIC_BIND`, `OMNIA_ICDE_ARCHIVE_DIR`, `OMNIA_ICDE_IMPORT_DIR`, `OMNIA_ICDE_ARCHIVE_SESSIONS`.

## Health checks

```bash
curl -s https://omnia-icde-archive.onrender.com/api/icde/archive/v1/health
curl -s https://omnia-plus-demo-lac.vercel.app/api/icde/archive/v1/health
curl -sI https://omnia-plus-demo-lac.vercel.app/paper-demo
curl -sI https://omnia-plus-demo-lac.vercel.app/icde
```

Expect `mode=archive`, `compute=disabled`, `datasets=10`, no research modules loaded.

## Local offline

```powershell
python scripts/run_archive_server.py --port 8011
```


## Graph exploration release (2026-12-05) — what changes in deployment

Follow `CURSOR_DEPLOY_GRAPH_RELEASE.md` (complete step-by-step). Summary:

1. Deploy **backend and frontend back to back**: sessions now need an owner token (`X-Session-Token`); the previous frontend cannot write review decisions to the new backend, and the new frontend cannot use the old backend.
2. `vercel.json` proxies **every** `/api/*` to Render (the archive service refuses non-archive paths with 410), so `/api/...` never returns the SPA HTML.
3. Optional Render env (safe defaults when unset):
   - `OMNIA_ICDE_ALLOWED_ORIGIN_REGEX` = `^https://omnia-plus-demo(-[a-z0-9-]+)?\.vercel\.app$` — refuses cross-origin POSTs whose `Origin` does not match (set it only after a preview test shows POSTs still succeed through the proxy).
   - `OMNIA_ICDE_RATE_PER_MIN` (default 600 requests/min per client IP; `/health` exempt).
   - `OMNIA_ICDE_MAX_DECISIONS` (2000), `OMNIA_ICDE_MAX_SESSIONS` (5000), `OMNIA_ICDE_SESSION_TTL_S` (1209600 = 14 days).
4. Every API response carries `Server-Timing: app;dur=…` — use it to separate server time from network time when measuring the remote p95.
