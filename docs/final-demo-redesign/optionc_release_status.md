# Option C release status — READY

**Verdict:** `READY` (verified production)

## Measured scoring

| Item | Result |
|---|---|
| Wall-clock scoring | **42.2 s** on local RTX 4060 CUDA |
| Datasets passed | 9/9 eligible |
| Datasets failed | 0 |
| CoDEx-L | unchanged (no checkpoint) |
| Finite distances | **1800 / 1800** eligible; **1800 / 2000** all V1 |
| Historical overlaps | 11 preserved |
| Incremental | 1789 |
| Full S7 allclose | 1.0 on all nine |
| MAE | ~1e-7 |

## Deployed versions

| Layer | Value |
|---|---|
| Parent archive | `6250d0663c3e03ec` |
| Live archive | `5bf6dd828646c1f5` |
| VPS image | `omnia-icde-archive:struct-20261207` |
| VPS path | `/opt/omnia-icde-struct-20261207` (rollback: `/opt/omnia-icde-simple-20261206`) |
| Private commit | `683d80f` on `agencyartifix/omnia-plus-demo` `feature/final-demo-redesign` |
| Public commit | `f7a38e3` on `WailOuaret/omnia_plus_demo` `main` |
| Production URL | https://omnia-plus-demo-lac.vercel.app/paper-demo |
| Archive API | https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health |

## Production smoke (measured)

- Health: `OK`, `compute=disabled`, `problems=[]`, supplementary totals present
- WD-singer Anoushka `(Q259379,P22,Q103774)`: `transe_l2=6.0128631591796875`, `source=supplementary`, semantic `plausible`
- Suggestions: guided Anoushka first; subsequent heads tagged `assessments available`
- `/paper-demo` and `/icde` HTTP 200

## Rollback

```bash
cd /opt/omnia-icde-simple-20261206
docker compose -p omnia-icde-archive -f docker-compose.archive.yml up -d
# then vercel promote previous production deployment if frontend must match
```

## Remaining blockers

None for the authorized Option C scope. CoDEx-L structural coverage still absent by design (no original checkpoint; no training authorized).
