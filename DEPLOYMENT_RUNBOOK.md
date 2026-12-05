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
