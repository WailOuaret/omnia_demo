# Cursor task — deploy the OMNIA+ICDE graph exploration release

You are deploying work that is already implemented, tested and committed locally. **Do not re-implement, redesign or rerun any experiment.** Your job: push, deploy the archive API (Render) and the frontend (Vercel) in the right order, verify on a preview, promote, verify production, and record the results. If anything fails, roll back (section 8) and report — never claim success you did not verify.

The owner authorizes: pushing the branches named below to the `artifix` remote, redeploying the existing Render service `omnia-icde-archive`, creating a Vercel preview of the existing project `omnia-plus-demo` (team `artifix1`) and promoting it after the checks pass. Not authorized: new projects/services, paid upgrades, force pushes, deleting deployments, changing other projects, committing `.vercel/`, tokens or env files, modifying `runtime_data/` or any research data.

---

## 1. What you are deploying

| | |
|---|---|
| Worktree | `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local` |
| Branch | `release/icde-graph-exploration` (local; descendant of `release/icde-archive` @ `0171755`) |
| Commits | `28f9ed4` archive API · `e25e84b` UI · last commit = docs + `vercel.json` (check `git log -4 --oneline`) |
| Backup tag | `backup/icde-release-pre-graph-20261205-1730` = current production code (`0171755`) |
| Remotes | `artifix` → `github.com/agencyartifix/omnia-plus-demo` (deploy repo) · `origin` → `github.com/WailOuaret/omnia_demo` (do not use for this) |
| Render | service `omnia-icde-archive` (`srv-dca29puk1f9s738hc180`), **autoDeploy from branch `release/icde-archive`**, https://omnia-icde-archive.onrender.com |
| Vercel | project `omnia-plus-demo` (artifix1), alias https://omnia-plus-demo-lac.vercel.app, root `vercel.json` builds `frontend/` with `VITE_ICDE_INTERACTIVE=true` |
| Archive | `6250d0663c3e03ec` — unchanged; Render verifies its hashes at startup |

What changed for deployment (details in `FINAL_DEPLOYMENT_STATUS.md`, `DEPLOYMENT_RUNBOOK.md`):

1. **Backend and frontend must go live back to back.** Review sessions now require an owner token (`X-Session-Token`). The old production frontend cannot write review decisions to the new API, and the new frontend cannot use the old API (its exploration calls use the new `groups`/`cursor` contract). Keep the gap between steps 4 and 7 to a few minutes.
2. `vercel.json`: **every** `/api/*` is now proxied to Render (previously only `/api/icde/archive/v1/*`; other `/api` paths got the SPA HTML with 200). The archive service answers non-archive paths with 410.
3. New optional Render env vars (safe defaults if unset): `OMNIA_ICDE_RATE_PER_MIN` (600), `OMNIA_ICDE_MAX_DECISIONS` (2000), `OMNIA_ICDE_MAX_SESSIONS` (5000), `OMNIA_ICDE_SESSION_TTL_S` (1209600), `OMNIA_ICDE_ALLOWED_ORIGINS` / `OMNIA_ICDE_ALLOWED_ORIGIN_REGEX` (unset = no origin check).
4. A visual bug that stacked every graph card at one point (legacy `node-enter` CSS animation overriding React Flow positions) is fixed in `frontend/src/icde/icde.css`. The current production build very likely shows it; after this deploy the cards must be spread out.

## 2. Pre-flight (local, ~5 min)

Run in PowerShell from the worktree. Stop and report if any check differs.

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
git status --short            # only icde_evidence/v3/release_smoke/ and runtime_data/archive_sessions/ may be untracked; do not add them
git branch --show-current     # release/icde-graph-exploration
git log -4 --oneline
git merge-base --is-ancestor 0171755 HEAD; $LASTEXITCODE   # 0 = fast-forward possible
git fetch artifix
git rev-parse artifix/release/icde-archive            # must be 0171755...; if not, STOP: someone changed production, report it
```

Tests (the local archive service must be running for e2e; port 8011 may already be used by an older local process — then use 8012):

```powershell
python -m pytest tests/test_icde_archive.py tests/test_icde_graph_exploration.py -q        # expect 78 passed
cd frontend
node scripts/test-icde-selectors.mjs                                                      # expect "# pass 23", "# fail 0"
$env:VITE_ICDE_INTERACTIVE="true"; $env:VITE_DEMO_MODE="static"; npm run build            # tsc + vite, 0 errors
cd ..
Start-Process python -ArgumentList "scripts/run_archive_server.py","--port","8012" -WindowStyle Hidden
cd frontend
$env:FRONTEND_BASE="http://127.0.0.1:8012"; npx playwright test -c playwright.icde-archive.config.ts   # expect 15 passed
cd ..
```

## 3. Record the current production state (rollback targets)

```powershell
npx vercel whoami
npx vercel ls omnia-plus-demo --scope artifix1          # note the current Production deployment URL and ID
npx vercel inspect https://omnia-plus-demo-lac.vercel.app --scope artifix1
```

Write down: Vercel production deployment ID/URL (expected to be the exploration release from commit `0171755`, see `FINAL_DEPLOYMENT_STATUS.md` → previous release), and in the Render dashboard the current live deploy ID and commit (expected `7ed2593`/`0171755`). Also note the Vercel project's **production branch** (Settings → Git). If the production branch is `release/icde-archive` or the branch you push in step 4, a push would deploy production directly — then use only the CLI preview path in step 5 and tell the owner.

Smoke the current production once (for comparison):

```powershell
curl.exe -s https://omnia-icde-archive.onrender.com/api/icde/archive/v1/health
curl.exe -s -o NUL -w "%{http_code}\n" https://omnia-plus-demo-lac.vercel.app/paper-demo
```

## 4. Push and deploy the archive API (Render)

```powershell
git push artifix release/icde-graph-exploration                         # review branch (no Render deploy: Render watches release/icde-archive)
git push artifix release/icde-graph-exploration:release/icde-archive    # fast-forward only; NEVER --force. Triggers the Render deploy.
```

If the second push is rejected as non-fast-forward: STOP and report (production branch moved).

Wait for Render "Live" (dashboard or `curl` loop; the free plan cold-starts in up to ~1 min). Then verify — every line must hold:

```powershell
$A="https://omnia-icde-archive.onrender.com/api/icde/archive/v1"
curl.exe -s "$A/health"
#  status "OK", mode "archive", compute "disabled", datasets 10, archive_id "6250d0663c3e03ec", loaded_research_or_model_modules []
curl.exe -s -D - -o NUL "$A/health" | findstr /i "server-timing cache-control nosniff"
#  server-timing: app;dur=…   cache-control: no-store   x-content-type-options: nosniff
curl.exe -s -H "Content-Type: application/json" -d "{\"seeds\":[\"Q1860\"]}" "$A/datasets/CoDEx-M/neighborhood" | python -c "import sys,json;d=json.load(sys.stdin);print(d['counts']['displayed_nodes'],d['counts']['node_cap'])"
#  60 60     (one hop now fills the default cap)
curl.exe -s -H "Content-Type: application/json" -d "{\"node\":\"Q1860\",\"groups\":[{\"relation\":\"P1412\",\"direction\":\"in\"}],\"limit\":48}" "$A/datasets/CoDEx-M/expansion" | python -c "import sys,json;d=json.load(sys.stdin);print(d['returned_triples'],d['total_matching_triples'],d['has_more'],bool(d['next_cursor']))"
#  48 3928 True True
curl.exe -s -o NUL -w "%{http_code}\n" -H "Content-Type: application/json" -d "{\"node\":\"Q1860\",\"groups\":[{\"relation\":\"NOPE\",\"direction\":\"in\"}]}" "$A/datasets/CoDEx-M/expansion"
#  422
curl.exe -s -o NUL -w "%{http_code}\n" -X POST -H "Content-Type: application/json" -d "{}" "https://omnia-icde-archive.onrender.com/api/icde/v1/health"
#  410
curl.exe -s -H "Content-Type: application/json" -d "{\"dataset\":\"WD-singer\"}" "$A/sessions" | python -c "import sys,json;d=json.load(sys.stdin);print(len(d['id']),bool(d['token']))"
#  32 True
```

Then check that a session cannot be read without its token (replace `<id>` with the id from the last call): `curl.exe -s -o NUL -w "%{http_code}\n" "$A/sessions/<id>"` → `404`.

If any check fails: section 8 (backend rollback) and report.

## 5. Vercel preview (new frontend, new API)

From the worktree root (the root `vercel.json` is the one used):

```powershell
npx vercel --scope artifix1          # NOT --prod. Confirm it links to the existing project omnia-plus-demo; never create a new project.
```

Copy the preview URL (`https://omnia-plus-demo-<hash>-artifix1.vercel.app`). If preview protection asks for login, use your authorized account; do not add bypass secrets to code.

## 6. Verify the preview (all must pass before promotion)

```powershell
$P="https://omnia-plus-demo-<hash>-artifix1.vercel.app"
curl.exe -s "$P/api/icde/archive/v1/health"                                   # same JSON as step 4 (proxy works)
curl.exe -s -o NUL -w "%{http_code} %{content_type}\n" -X POST -H "Content-Type: application/json" -d "{}" "$P/api/icde/v1/health"   # 410 application/json (not SPA HTML)
curl.exe -s -o NUL -w "%{http_code}\n" "$P/paper-demo"                         # 200
curl.exe -s -o NUL -w "%{http_code}\n" "$P/icde"                               # 200
curl.exe -s -o NUL -w "%{http_code} %{content_type}\n" "$P/omnia-demo-cover.svg"   # 200 image/svg+xml
```

Browser suites against the preview (the e2e burst can exceed the default 600 requests/min per IP; if you see 429s, temporarily set Render env `OMNIA_ICDE_RATE_PER_MIN=3000`, redeploy, and put it back to 600 afterwards):

```powershell
cd frontend
$env:FRONTEND_BASE=$P; npx playwright test -c playwright.icde-archive.config.ts           # expect 15 passed
$env:OUT_DIR="../icde_evidence/graph_release/screenshots_preview"; node scripts/capture-graph-release.mjs   # all "ok", "external requests: 0"
cd ..
python scripts/measure_graph_exploration.py $P icde_evidence/graph_release/graph_performance_preview.json
```

Open the preview in a clean (incognito) browser and check by eye: cover → "Start Knowledge Completion" → Get Started (4 original steps + one-line disclosure) → "Start demo" → workspace with Scenario 1; **graph cards are spread out, not piled on one spot**; right-click a node → "Preview expansion…" shows Total / In view / Left; Browse page 1 → Add → node count rises; Escape closes; reload keeps the session (same tab); a second browser has its own session.

Optional hardening (only if every POST above worked through the proxy): set Render env `OMNIA_ICDE_ALLOWED_ORIGIN_REGEX` to `^https://omnia-plus-demo(-[a-z0-9-]+)?\.vercel\.app$`, redeploy, rerun the e2e suite on the preview. If review decisions start failing with 403, remove the variable again.

Remote performance target: typical archive reads p95 < 1 s after warm-up. Record cold-start time (Render free plan sleeps). Use the `Server-Timing` header to separate server time from network time.

## 7. Promote to production

```powershell
npx vercel promote $P --scope artifix1
```

Promotion may rebuild for production; wait for Ready, then verify from a clean browser **without** query flags:

```powershell
curl.exe -s -o NUL -w "%{http_code}\n" https://omnia-plus-demo-lac.vercel.app/              # 307/308 → /paper-demo
curl.exe -s -o NUL -w "%{http_code}\n" https://omnia-plus-demo-lac.vercel.app/paper-demo    # 200
curl.exe -s -o NUL -w "%{http_code}\n" https://omnia-plus-demo-lac.vercel.app/icde          # 200
curl.exe -s https://omnia-plus-demo-lac.vercel.app/api/icde/archive/v1/health               # archive JSON, status OK
cd frontend; $env:FRONTEND_BASE="https://omnia-plus-demo-lac.vercel.app"; npx playwright test -c playwright.icde-archive.config.ts; cd ..   # 15 passed
```

Also check once on a phone-sized window (390 px): expansion opens as a bottom sheet, no horizontal scrolling.

## 8. Rollback (if any production check fails)

Roll back **both** layers together (the old frontend does not understand owner-token sessions):

```powershell
npx vercel rollback <production deployment ID recorded in step 3> --scope artifix1 --yes
```

Render: dashboard → `omnia-icde-archive` → Deploys → redeploy the deploy recorded in step 3 (commit `0171755`/`7ed2593`). Do not force-push `release/icde-archive`; if the branch itself must point back, ask the owner first. Verify the old site works (health OK, `/paper-demo` 200). Never delete deployments. Record what was rolled back and why.

## 9. Record and report

Update and commit on `release/icde-graph-exploration` (then push the branch, and fast-forward `release/icde-archive` again so Render stays in sync — a docs-only commit redeploys Render with no behaviour change):

- `FINAL_DEPLOYMENT_STATUS.md`: replace "READY LOCALLY, NOT DEPLOYED" with the actual preview URL, production deployment ID/URL, Render deploy ID + commit, date, and the env var **names** you set (never values of secrets).
- `RELEASE_ACCEPTANCE_MATRIX.md`: fill the "Remote" column with PASS/FAIL and evidence.
- `GRAPH_EXPLORATION_ACCEPTANCE.md`: set G18/G19/G20 remote parts from your results (preview + production smoke, remote p95/cold start).
- Add `icde_evidence/graph_release/screenshots_preview/`, `graph_performance_preview.json`, the Playwright output.

Report to the owner: what was deployed (commit), URLs, IDs, test counts, remote p50/p95 and cold start, anything that failed or was rolled back, and the remaining limitations below.

## 10. Known limitations (do not try to "fix" these during deployment)

- Missing HPC artifacts stay missing (`MISSING_HPC_ARTIFACTS.md`, including the 2026-12-05 re-check): V5 calibrated_signed per-triple trace, per-row TransE keep decisions, retrieved RAG context, CoDEx-L structural/LLM outputs. The paper's +2.09 pp traces to the V5b retrospective +2.095 pp (aggregate only).
- Render free plan: sessions are lost on redeploy/restart and the service sleeps (cold start). A paid plan or persistent disk needs the owner's approval.
- Not automated yet: 200 % zoom, reduced motion, screen reader, browser long-task profiling; G11/G12 have partial automated coverage.
- Data rights: the public release serves the same archive subset as the current production (`PUBLIC_ARTIFACT_MANIFEST.json`); this release adds no new data.
