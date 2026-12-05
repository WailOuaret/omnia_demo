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

## Graph exploration release rollback

Record the production deployment ID that is live **just before** promoting this release (it is the exploration release, `0171755`, not the older ID above) and roll back to that one:

```bash
npx vercel ls omnia-plus-demo          # note the current Production deployment URL/ID first
npx vercel rollback <that-deployment> --yes
```

Backend: Render → `omnia-icde-archive` → Deploys → redeploy the deploy of commit `0171755` (or `git push artifix backup/icde-release-pre-graph-20261205-1730:release/icde-archive --force-with-lease` **only with the owner's approval**; prefer the dashboard redeploy). Frontend and backend must be rolled back **together**: the new session contract (owner token) is not understood by the previous frontend.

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
