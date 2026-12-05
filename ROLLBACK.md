# Rollback — OMNIA+ICDE local interactive demo

Nothing has been pushed, merged or deployed. The ICDE work is on a local branch in a separate git worktree, and the original checkout is untouched.

| Item | Value |
|---|---|
| Original checkout | `C:\Users\wailo\Desktop\omnia folders\omnia demo` — branch `main`, HEAD `1840405`, no tracked changes made by this work |
| ICDE worktree | `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local` — branch `demo/icde-interactive-local` |
| Baseline tag (local only) | `icde-local-base-20261205` → `1840405` |
| Backups | `C:\Users\wailo\Desktop\omnia folders\_icde_local_backups\20261205\` — full-history bundle (`git bundle verify`: complete history, HEAD `18404051…`), status, untracked-file list, empty staged/tracked diffs, runtime versions |
| Demo data folder (writable) | `C:\Users\wailo\Desktop\omnia folders\omnia-icde-local-data\` — imported copies, sessions, adaptation results, local TransE reproduction |
| Research campaign, datasets, checkpoints | opened read-only and never written |

## 1. Switch the feature off (no code change)

Both sides are opt-in. With either flag off, the app behaves like the baseline.

- Backend: start without `OMNIA_ICDE_ENABLE`. The `/api/icde/v1` router is then not mounted (0 routes) and the `backend.app.icde` package is never imported. Tested in `tests/test_icde_api.py::test_flag_controls_mount`.
- Frontend: build without `VITE_ICDE_INTERACTIVE`. `/icde` then redirects to `/paper-demo` unless `?icde=1` is given, and `?icde=0` clears the stored opt-in. The workspace ships as its own lazy chunk, which legacy routes never load.

## 2. Stop the local servers

| Port | Process | Started from | State at hand-over |
|---|---|---|---|
| 8011 | ICDE backend (`OMNIA_ICDE_ENABLE=1`, `OMNIA_ICDE_OLLAMA_HOST=[::1]:11434`) | worktree | running |
| 5181 | `vite preview` of the production build (proxy → 8011) | worktree/frontend | running |
| 5180 | Vite dev server for `/icde` (proxy → 8011) | worktree/frontend | running |
| 8000, 4173 | flag-off backend and static build, used only for the A01 regression run | worktree | stopped after the run |

Stop them with Ctrl+C in their terminals, or `Stop-Process -Id <pid>` (find the pid with `netstat -ano | findstr :8011`).

Ollama, two instances:

- **Windows Ollama** (`ollama.exe serve`, listens on `[::1]:11434`). Its server was started by an `ollama list` call during this work. It is used for the live LLM step. mistral:latest is loaded only while it is used and was unloaded again (`keep_alive: 0`). Stop it from the tray icon if you don't need it.
- **WSL Ollama relay** (`wslrelay.exe` on `127.0.0.1:11434`, model qwen3.5:4b). It was not started by this work and was not touched.

## 3. Remove the work completely (only if you decide to)

These steps delete local work. None of them has been run.

```powershell
# from the original checkout
cd "C:\Users\wailo\Desktop\omnia folders\omnia demo"
git worktree remove "..\omnia-demo-icde-local"      # refuses if the worktree has uncommitted changes
git branch -D demo/icde-interactive-local           # deletes the local branch
git tag -d icde-local-base-20261205                 # optional
Remove-Item -Recurse "..\omnia-icde-local-data"     # imported copies, sessions, adaptation results
```

To restore the original repository from the backup bundle instead: `git clone "..\_icde_local_backups\20261205\omnia_demo_full_history.bundle" restored-omnia-demo`.

## 4. What was checked for A01

With both flags off, on the current worktree code (production build served on 4173, backend on 8000):

- `/api/icde/v1/health` returns 404 and `/api/health` returns 200; `/paper-demo` returns 200.
- Legacy Playwright e2e: same pass/fail set as the baseline run before any change (see `ACCEPTANCE_MATRIX.md`, A01).
- `npm run test:regression`, `test:live-mode`, `test:overrides`, `test:real-demo`: identical OK/FAIL lines to the baseline logs (the failures already existed before this work).
- Legacy backend pytest: 44 passed, 1 skipped, 6 failed. All 6 failures are COVID-Fact/CoDEx data-file checks that need untracked data folders that exist only in the original checkout, not in the worktree.

Logs: `.icde_logs/baseline_*.log` (before) and `.icde_logs/post_*.log` (after).
