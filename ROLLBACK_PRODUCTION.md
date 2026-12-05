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

## Render archive API

Service: `omnia-icde-archive` (`srv-dca29puk1f9s738hc180`)  
Dashboard: https://dashboard.render.com/web/srv-dca29puk1f9s738hc180

Rollback: Deploy → select previous successful deploy → Redeploy. Or suspend the service if the API must be taken offline (frontend will show archive unavailable).

## Local V3 code backup

```bash
git checkout backup/icde-v3-pre-release-20261205-1530
```

## Local offline demo (always available)

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
python scripts/run_archive_server.py --port 8011
# open http://127.0.0.1:8011/paper-demo
```
