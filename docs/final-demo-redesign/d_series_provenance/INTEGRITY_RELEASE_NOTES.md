# Diverse Regions Integrity Release

| Field | Value |
|-------|-------|
| Campaign | `icde_diverse_regions_v1_20261208_014047` |
| Production archive_id | `5a4a5425c49d5291` |
| Parent (previous preview) | `447707780a5d1372` |
| Scientific sequential parent | `8791fc978e9922ee` (still readable via sequential layer) |
| Commit | `03726e6` |
| VPS path | `/opt/omnia-icde-diverse-20261208` |
| VPS image | `omnia-icde-archive:diverse-integrity-20261208` |
| Rollback tree | `/opt/omnia-icde-diverse-20261208.bak_pre_integrity` |
| Public API | `https://omnia-icde.179.198.195.101.sslip.io/api/icde/archive/v1/health` |
| Public UI | `https://omnia-plus-demo-lac.vercel.app/icde` |

## Gates verified on production API

- Health `archive_id=5a4a5425c49d5291`, campaign `icde_diverse_regions_v1_20261208_014047`
- WD Q145: incident 258 / prepared R01 100 (all Rules-only)
- WD Q34266: incident=prepared 82; OMNIA C=68; Rules R=63; OMNIA+ =82
- WD semantic: 1342 unique canonical retained records
- NELL semantic: 244 campaign-fresh + 53 sequential T4 reuse = 297
- Model digest: `6577803aa9a036369e481d648a2baebb381ebc6e897f2bb9a766a2aa7bfbc1cf`
- RAG: structured relation–entity overlap (not embedding similarity)
- Live public adaptation: documented fallback (`session_adaptation_available=false`)

## Datasets preserved

All ten archive datasets remain present; historical manuscript evaluation tracks unchanged.
