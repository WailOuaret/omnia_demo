# Cursor task — deploy the OMNIA+ICDE "simple demo, full-screen graph and completion summary" release

You are deploying work that is already implemented, tested and committed locally.
- **Do not re-implement, redesign, or rerun any experiment or model.**
- Your job: deploy the archive API update to the Hostinger VPS, deploy the frontend to a Vercel preview, verify it, promote it, verify production and record the results.
- Never claim a step you did not verify. If something fails, roll back (section 8) and report.

The owner authorizes the same scope as the previous release:
- pushing the branch below to the `artifix` remote (fast-forward only);
- updating the existing Docker Compose service `omnia-icde-archive` on the existing Hostinger VPS;
- creating a Vercel preview of the existing project `omnia-plus-demo` (team `artifix1`) and promoting it after the checks pass.

Not authorized:
- new projects, services or paid upgrades;
- force pushes;
- deleting deployments or Docker images (keep `omnia-icde-archive:graph-release` for rollback);
- touching other projects;
- committing `.vercel/`, tokens, env files, `runtime_data/archive_sessions/` or any research data;
- updating Overleaf.

---

## 1. What you are deploying

| | |
|---|---|
| Worktree | `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local` |
| Branch | `release/icde-simple-fullscreen` (descendant of production `d943338`) |
| Commits | see `git log --oneline d943338..HEAD` (archive API, UI, docs/evidence) |
| Backup | tag `backup/icde-pre-simple-fullscreen-20261206` = `d943338` = current production code |
| Remote | `artifix` → `github.com/agencyartifix/omnia-plus-demo` (do not use `origin`) |
| VPS | `srv1941885.hstgr.cloud` / `179.198.195.101`, Docker Compose file `docker-compose.archive.yml`, container `omnia-icde-archive`, API https://omnia-icde.179.198.195.101.sslip.io (see `.hostinger/vps.json`) |
| Currently running on the VPS | image `omnia-icde-archive:graph-release`, built from the bundle you uploaded to `/tmp/omnia-icde-archive.tgz` (65.5 MB) |
| Vercel | project `omnia-plus-demo` (artifix1), alias https://omnia-plus-demo-lac.vercel.app. Root `vercel.json` rewrites every `/api/*` to the VPS. Last known production `dpl_E1ognUt24aNdGm2UAFxuKif1rEs7` |
| Archive | `6250d0663c3e03ec`, **unchanged** (the service verifies its hashes at startup) |

What changed for deployment:
1. **The backend change is additive.** There are two new read-only routes: `POST …/datasets/{ds}/comparison-summary` and `POST …/datasets/{ds}/comparison-export`. Existing routes, the owner-token session contract and the data are unchanged, so the current production frontend keeps working on the new API. Order: **backend first, then frontend**. There is no tight time window.
2. `docker-compose.archive.yml` now tags the image `omnia-icde-archive:simple-release`, so the old `graph-release` image stays available for rollback.
3. The frontend uses no new environment variables. Build flags are as before (`vercel.json`: `VITE_ICDE_INTERACTIVE=true`).

## 2. Pre-flight (local)

Stop and report if any check differs.

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
git status --short            # only icde_evidence/v3/release_smoke/ and runtime_data/archive_sessions/ may be untracked; never add them
git branch --show-current     # release/icde-simple-fullscreen
git log --oneline d943338..HEAD
git fetch artifix
git rev-parse artifix/release/icde-graph-exploration   # expect d943338… (if different, STOP and report: production code moved)
```

Tests. Port 8011 may be used by an older local process; then use 8012.

```powershell
python -m pytest -q tests/test_icde_comparison_summary.py tests/test_icde_archive.py tests/test_icde_graph_exploration.py   # expect 90 passed
cd frontend
node scripts/test-icde-selectors.mjs                     # expect "# pass 32", "# fail 0"
$env:VITE_ICDE_INTERACTIVE="true"; npm run build         # tsc + vite, 0 errors
cd ..
Start-Process python -ArgumentList "scripts/run_archive_server.py","--port","8012" -WindowStyle Hidden
cd frontend
$env:FRONTEND_BASE="http://127.0.0.1:8012"; npx playwright test -c playwright.icde-archive.config.ts   # expect 21 passed
cd ..
```

## 3. Record the current production state (rollback targets)

```powershell
npx vercel whoami
npx vercel ls omnia-plus-demo --scope artifix1           # note the current Production deployment ID + URL
curl.exe -s https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health
```

On the VPS (over SSH, with the access you used for the previous deploy):

```bash
docker image ls omnia-icde-archive
docker inspect omnia-icde-archive --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}'   # directory of the current release bundle
docker inspect omnia-icde-archive --format '{{ .Config.Image }}'                                                   # expect omnia-icde-archive:graph-release
```

Write these down in `SIMPLE_DEMO_STATUS.md` → Deployment:
- the Vercel production ID;
- the VPS working directory and image tag.

## 4. Push the branch (review copy; no automatic deploy expected)

```powershell
git push artifix release/icde-simple-fullscreen          # never --force
```

If the Vercel project's production branch is `release/icde-simple-fullscreen`, this push would deploy production directly. Check this under Settings → Git **before** pushing. If it is, skip the push until after promotion and tell the owner.

## 5. Update the archive API on the VPS

Build the bundle from **committed** files. `git archive` keeps the LF line endings the archive hashes need; never tar the working tree.

```powershell
git archive --format=tar.gz -o "$env:TEMP\omnia-icde-simple.tgz" HEAD -- backend scripts runtime_data Dockerfile.archive docker-compose.archive.yml requirements-archive.txt
(Get-Item "$env:TEMP\omnia-icde-simple.tgz").Length       # about 65 MB, like the previous bundle
scp "$env:TEMP\omnia-icde-simple.tgz" <your-vps-user>@179.198.195.101:/tmp/omnia-icde-simple.tgz
```

On the VPS, use a **new** directory and leave the previous release directory as it is:

```bash
NEW=/opt/omnia-icde-simple-20261206          # or a sibling of the working_dir recorded in step 3
mkdir -p "$NEW" && tar -xzf /tmp/omnia-icde-simple.tgz -C "$NEW" && cd "$NEW"
grep -n "image:" docker-compose.archive.yml   # omnia-icde-archive:simple-release
# the compose project name must stay the same so the session volume omnia_archive_sessions is reused:
PROJECT=$(docker inspect omnia-icde-archive --format '{{ index .Config.Labels "com.docker.compose.project" }}')
docker compose -p "$PROJECT" -f docker-compose.archive.yml build
docker compose -p "$PROJECT" -f docker-compose.archive.yml up -d
docker compose -p "$PROJECT" -f docker-compose.archive.yml logs --tail=40
docker volume ls | grep omnia_archive_sessions   # same volume as before (sessions kept)
```

Verify. Every line must hold:

```bash
A=https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1
curl -s $A/health      # status OK, mode archive, compute disabled, datasets 10, archive_id 6250d0663c3e03ec, loaded_research_or_model_modules []
curl -s -H 'Content-Type: application/json' -H 'Origin: https://omnia-plus-demo-lac.vercel.app' \
  -d '{"entities":["Q259379"],"policy":"head","relations":[],"population":"global_topB"}' \
  $A/datasets/WD-singer/comparison-summary | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['population_text'],d['methods'],d['sets'],d['counts_exact'])"
#  Top 200 per method, restricted to this region {'A0': {'total': 0}, 'V1': {'total': 1}} {'both': 0, 'omnia_only': 0, 'omnia_plus_only': 1, 'union': 1} True
curl -s -o /dev/null -w "%{http_code}\n" -H 'Content-Type: application/json' -d '{"entities":["Q259379"],"policy":"head","relations":[],"population":"global_topB"}' "$A/datasets/WD-singer/comparison-export?format=json"
#  422 (export needs an owned session)
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H 'Content-Type: application/json' -d '{}' https://omnia-icde.179.198.195.101.sslip.io/api/icde/v1/health
#  410
curl -s -H 'Content-Type: application/json' -d '{"seeds":["Q1860"]}' $A/datasets/CoDEx-M/neighborhood | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['counts']['displayed_nodes'])"
#  60
```

The current production frontend must still work at this point: open https://omnia-plus-demo-lac.vercel.app/icde, check that the graph loads, and accept one candidate.

If anything fails: section 8, backend rollback.

## 6. Vercel preview (new frontend)

```powershell
npx vercel --scope artifix1          # NOT --prod; must link to the existing project omnia-plus-demo; never create a new project
```

Then verify. All of these must pass before promotion:

```powershell
$P="https://omnia-plus-demo-<hash>-artifix1.vercel.app"
curl.exe -s "$P/api/icde/archive/v1/health"                                                   # same JSON as step 5
curl.exe -s -o NUL -w "%{http_code}\n" "$P/paper-demo"                                        # 200
curl.exe -s -o NUL -w "%{http_code}\n" "$P/icde"                                              # 200
curl.exe -s -o NUL -w "%{http_code} %{content_type}\n" -X POST -H "Content-Type: application/json" -d "{}" "$P/api/icde/v1/health"   # 410 application/json
cd frontend
$env:FRONTEND_BASE=$P; npx playwright test -c playwright.icde-archive.config.ts               # expect 21 passed
$env:OUT_DIR="../icde_evidence/simple_release/screenshots_preview"; node scripts/capture-simple-demo.mjs   # "0 failed; external requests 0; forbidden 0"
cd ..
python scripts/measure_comparison_summary.py $P icde_evidence/simple_release/summary_performance_preview.json
```

If the e2e burst causes 429 responses, report it. The VPS allows 3,000 requests per minute; do not change limits without telling the owner.

Manual check in a clean incognito window:
1. Cover → **Start Knowledge Completion** → Get Started (unchanged) → **Start demo**.
2. The workspace opens on the original graph with "Choose an entity or explore its neighbours".
3. Guide: Explore candidates → Show evidence → **Full screen** (graph fills the window; Esc returns; positions unchanged) → Structural → Semantic → Review (Accept) → **View completion summary**.
4. In the summary:
   - cards show OMNIA 0 · OMNIA+ 1 · Your added relationships 1;
   - side by side shows the green edge only on the right;
   - Compare OMNIA / OMNIA+ works;
   - Export JSON downloads `omnia_icde_regional_diff_WD-singer_*.json`.
5. Guided scenarios → 2 → Reject → summary → recorded feedback experiments.
6. At 390 px (DevTools), no horizontal scroll.

## 7. Promote and verify production

```powershell
npx vercel promote $P --scope artifix1
```

Wait for Ready. Then, from a clean browser and without query flags, repeat the step 6 manual check on https://omnia-plus-demo-lac.vercel.app/paper-demo. Then run:

```powershell
cd frontend
$env:FRONTEND_BASE="https://omnia-plus-demo-lac.vercel.app"; npx playwright test -c playwright.icde-archive.config.ts   # expect 21 passed
cd ..
```

Record in `SIMPLE_DEMO_STATUS.md` → Deployment, then commit (no force push):
- the new production deployment ID and URL;
- the preview URL;
- the VPS directory and image;
- the test counts on the preview and on production;
- the time of each step.

## 8. Rollback (see `RELEASE_ROLLBACK_SIMPLE.md`)

- **Frontend:**
  ```powershell
  npx vercel rollback <previous production ID from step 3> --scope artifix1 --yes
  ```
- **Backend:** on the VPS, in the previous release directory (step 3):
  ```bash
  docker compose -p "$PROJECT" -f docker-compose.archive.yml up -d --no-build
  ```
  That compose file still names `omnia-icde-archive:graph-release`. Then check `/health`.
- Sessions live in the Docker volume `omnia_archive_sessions`; never delete it.

## 9. Report back to the owner

Report:
- what was deployed, with commit hashes;
- preview and production URLs and deployment IDs;
- the VPS image tag;
- test counts on the preview and on production;
- any failed check and what you did about it.

Do not call the release live unless steps 5–7 all passed.
