# ROLLBACK_PRODUCTION

## Vercel frontend

Previous known-good production deployment:

- ID: `dpl_HbhRwNr3VYyrtPz9NrsdqpKCHrgt`
- URL: https://omnia-plus-demo-qtdin2x0g-artifix1.vercel.app
- Alias: https://omnia-plus-demo-lac.vercel.app

Rollback:

```bash
npx vercel rollback dpl_HbhRwNr3VYyrtPz9NrsdqpKCHrgt --yes
```

Or Dashboard → omnia-plus-demo → Deployments → promote previous Ready production.

## Archive API — Hostinger VPS (current)

API: https://omnia-icde.179.198.195.101.sslip.io  
Host: `179.198.195.101` / `srv1941885.hstgr.cloud`  
Compose: `docker-compose.archive.yml` (see `.hostinger/vps.json`)

Rollback: SSH to the VPS, check out / restore the previous image tag or compose revision used before the graph release, `docker compose -f docker-compose.archive.yml up -d`, verify `/api/icde/archive/v1/health`. Do not point Vercel back at an old API while the new frontend is live (owner-token mismatch).

## Render archive API (previous host; not used for graph release)

Service: `omnia-icde-archive` (`srv-dca29puk1f9s738hc180`)  
Dashboard: https://dashboard.render.com/web/srv-dca29puk1f9s738hc180  
Left on commit `0171755` / earlier deploy. Only needed if rolling the whole stack back to the pre-VPS architecture.

## Graph exploration release rollback

Prior production (pre-graph VPS cutover): https://omnia-plus-demo-ks4n3zw8m-artifix1.vercel.app

```bash
npx vercel ls omnia-plus-demo --scope artifix1
npx vercel rollback <prior-production-deployment> --scope artifix1 --yes
```

Backend: restore the previous VPS compose/image (or, only if returning to Render, redeploy Render `0171755` and change `vercel.json` destination back). Frontend and backend must be rolled back **together**: the new session contract (owner token) is not understood by the previous frontend.

## Local code backups

```bash
git checkout backup/icde-release-pre-graph-20261205-1730   # exploration release as deployed (0171755)
git checkout backup/icde-v3-pre-release-20261205-1530       # V3 before the first public release
```

## Local offline demo (always available)

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
python scripts/run_archive_server.py --port 8011
# open http://127.0.0.1:8011/paper-demo
```
