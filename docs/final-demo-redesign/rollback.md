# Rollback

## Protected baseline

| Item | Value |
|---|---|
| Git tag | `backup/icde-pre-final-redesign-20261207` |
| Commit | `9c999bc` — Implement MIMOSA-inspired supervisor redesign for the ICDE demo |
| Worktree | `omnia-demo-icde-local`, branch `feature/final-demo-redesign` |
| Production (untouched by this redesign) | Vercel project `omnia-plus-demo`, deployment `dpl_C4EQMMQYbE5piu1TPhyUoHCBegSH` → `https://omnia-plus-demo-lac.vercel.app` (also `omnia-plus-demo-artifix1.vercel.app`) |
| Production assets at baseline | `assets/index-C66rpa-6.js`, `assets/index-D8SFCC6B.css` (match a local build of `9c999bc`) |
| Archive | paid VPS behind Vercel `/api/*`; `archive_id 6250d0663c3e03ec`, `icde_archive_v3`, compute disabled |
| Backend diff vs production | none for this redesign (frontend-only) |

## What this redesign changes

- Frontend under `frontend/src/icde/**`, `frontend/src/pages/IcdePresentationEntry.tsx`, `frontend/src/main.tsx`
- Archive Playwright specs under `frontend/e2e-archive/icde-final-*.spec.ts` and `playwright.icde-archive.config.ts`
- Evidence under `docs/final-demo-redesign/`
- No archive bytes, no backend code, no Vercel production alias, no public GitHub repo contents unless separately approved

## Rollback to production (if a bad preview was promoted)

1. Confirm current production URL still serves the intended revision (`vercel ls` / Dashboard → Deployments).
2. In the Vercel Dashboard for `omnia-plus-demo`, open deployment `dpl_C4EQMMQYbE5piu1TPhyUoHCBegSH` (or the last known-good production deployment) and **Promote to Production**.
3. Hard-refresh `/paper-demo` and `/icde?icde=1` in a fresh browser; confirm `index.html` references the baseline asset hashes above (or the promoted deployment’s hashes).
4. Hit `GET /api/icde/archive/v1/health` through the production alias; expect `status: OK`, same `archive_id`, `compute: disabled`, empty `loaded_research_or_model_modules`.
5. Optional git restore in this worktree only: `git checkout backup/icde-pre-final-redesign-20261207` (does not touch production by itself).

## Rollback of a preview only

- Leave production alone.
- Delete or ignore the preview deployment in Vercel; attendees keep using the production alias.

## What not to do

- Do not redeploy or rewrite the archive on the VPS to “undo” a frontend change.
- Do not force-push shared branches or rewrite GitHub release history.
- Do not rotate or paste credentials into this file or into commits.
- Do not promote a preview until A01–A35, R01–R15, archive checksum and network audit are green on that build.
