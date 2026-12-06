# RELEASE_ROLLBACK_SIMPLE — simple demo / full-screen / completion summary release

## What ships

| Layer | Change | Compatibility |
|---|---|---|
| Archive API (Hostinger VPS, Docker Compose) | **Additive.** Two read-only routes: `POST /datasets/{ds}/comparison-summary` and `POST /datasets/{ds}/comparison-export`. Existing routes and the session contract are unchanged. The image tag is now `omnia-icde-archive:simple-release` (previously `graph-release`). | The current production frontend keeps working with the new API, so **backend first, then frontend** is safe. |
| Frontend (Vercel `omnia-plus-demo`) | Simplified ICDE workspace, full-screen graph, completion summary, plain wording. | Needs the new API for the summary screen. Every other screen works with either API. |
| Archive data | **Unchanged** (`6250d0663c3e03ec`). | — |

Code:
- Branch `release/icde-simple-fullscreen` (commits listed in `SIMPLE_DEMO_STATUS.md`).
- Based on production `d943338`.

## Rollback targets (recorded before any deployment)

| What | Target |
|---|---|
| Code (production as of 2026-12-06) | `d943338` = tag `backup/icde-pre-simple-fullscreen-20261206` = tag `backup/icde-prod-graph-release-20261206` = branch `backup/prod-graph-release-20261206` |
| Vercel production before this release | `dpl_E1ognUt24aNdGm2UAFxuKif1rEs7` → https://omnia-plus-demo-4y5irb4yd-artifix1.vercel.app (from `FINAL_DEPLOYMENT_STATUS.md`). **Cursor must re-read the live ID with `npx vercel ls` before promoting** and record it here. |
| VPS image before this release | `omnia-icde-archive:graph-release` (keep it; do not prune). Build context = the bundle uploaded by Cursor to `/tmp/omnia-icde-archive.tgz` (65.5 MB). That bundle is what runs behind production now. |
| Previous Render API | not used since the VPS cutover; no action |

## Rollback procedures

**Frontend only** (summary screen not needed; the API can stay new because it is additive):

```bash
npx vercel rollback dpl_E1ognUt24aNdGm2UAFxuKif1rEs7 --scope artifix1 --yes   # or the ID recorded at promote time
```

**Backend** (only if the new image misbehaves):

```bash
# on the VPS, in the directory of the previous release bundle
docker image ls omnia-icde-archive            # graph-release must still exist
# point the compose file back at the previous image tag and restart without rebuilding
sed -i 's/omnia-icde-archive:simple-release/omnia-icde-archive:graph-release/' docker-compose.archive.yml
docker compose -f docker-compose.archive.yml up -d --no-build
curl -s https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health
```

If the backend is rolled back while the new frontend is live, only the completion summary stops working; it shows its error state with retry. All other screens keep working. For a clean state, roll back the frontend too.

Sessions:
- They live in the Docker volume `omnia_archive_sessions`.
- Neither rollback deletes or rewrites them.
- The session format is unchanged.

## Release order (details: `CURSOR_DEPLOY_SIMPLE_RELEASE.md`)

1. Local pre-flight: tests and build.
2. Push the review branch to `artifix` (never force).
3. Build the bundle from git (`git archive`), upload it to the VPS, build the image `simple-release`, `up -d`, verify health and the new route.
4. Vercel **preview** with the new frontend; run the e2e suite and capture against the preview.
5. Promote; verify production; record the new deployment ID.
6. Write the results into `SIMPLE_DEMO_STATUS.md`. Never record a step as done without verifying it.
