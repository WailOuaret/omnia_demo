# Rollback V3 (non-destructive)

Nothing was pushed, merged or deployed, and the public site, `/paper-demo`, `/workbench` and the original checkout (`omnia demo`, main 1840405) are untouched.

| Item | Value |
|---|---|
| Worktree, branch | `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local`, `demo/icde-interactive-local` (local only) |
| Original state | tag `icde-local-base-20261205` → 1840405; full-history bundle in `_icde_local_backups\20261205\` |
| V2 live demo (before V3) | commit `ad0ad79`, tag `icde-v2-live-snapshot-20261205` |
| V3 commit | see `git log -1` on the branch (LOCAL_DEMO_STATUS_V3.md) |
| Archive (read-only for the service) | `omnia-icde-local-data\icde_archive_v3\` (rebuildable with `scripts/build_icde_archive.py`) |
| Session data (the only writes) | `omnia-icde-local-data\archive_sessions\` |

## Switch the presentation off

Stop the archive service (Ctrl+C, or `Stop-Process` on the pid from `netstat -ano | findstr :8011`). Without `?icde=1` or `VITE_ICDE_INTERACTIVE=true`, `/icde` redirects to `/paper-demo`.

## Go back to the V2 live demo (local)

```powershell
git switch --detach icde-v2-live-snapshot-20261205   # or: git worktree add ..\omnia-demo-icde-v2 icde-v2-live-snapshot-20261205
```

## Remove everything (only if you decide to; nothing here was run)

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia demo"
git worktree remove "..\omnia-demo-icde-local"
git branch -D demo/icde-interactive-local
git tag -d icde-local-base-20261205 icde-v2-live-snapshot-20261205
Remove-Item -Recurse "..\omnia-icde-local-data\icde_archive_v3", "..\omnia-icde-local-data\archive_sessions"
```

The research campaign, the HPC evidence folders and the CoDEx-M labelled files were opened read-only and never written.
