# Rollback

## Git

| Item | Value |
|---|---|
| Work branch | `feature/supervisor-mimosa-redesign` |
| Base / public commit | `c37d53d` (simple-release U21) |
| Rollback tag | `backup/icde-pre-supervisor-redesign-20261207` |

Restore working tree to pre-redesign committed state:

```bash
git switch feature/supervisor-mimosa-redesign
git reset --hard backup/icde-pre-supervisor-redesign-20261207
```

(Only if discarding redesign work is explicitly requested.)

## Production (unchanged)

| Layer | Current |
|---|---|
| Vercel production | `dpl_3o4fqiRhFYTWVmxhmFyyubZKyVQ9` · https://omnia-plus-demo-lac.vercel.app |
| VPS archive image | `omnia-icde-archive:simple-release` |

This redesign was **not** promoted. No Vercel alias or VPS image change is required to keep the public demo as-is.

## Local preview

```bash
python scripts/run_archive_server.py --port 8012
# serves frontend/dist + archive API
```
