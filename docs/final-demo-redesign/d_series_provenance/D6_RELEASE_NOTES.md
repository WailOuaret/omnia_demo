# D6 Release Notes — diverse_regions_v1

## Gate status

| Gate | Status |
|------|--------|
| D1–D2 / inv-1–2 provenance report | PASSED (`D_SERIES_PROVENANCE_REPORT.md`) |
| D3 region freeze + coverage CSV | PASSED (`campaigns/icde_diverse_regions_v1_20261208_014047`) |
| D4 structural score/filter | PASSED (TransE reused + new scores; `d < tau`) |
| D4 semantic (structured RAG) | PASSED (WD 1342 / NELL 297 retained scored) |
| D5 UI exclusive provenance + d<τ + no stage reset | CODE COMPLETE + local API smoke |
| D6 promote lac | **HOLD** — keep lac on `8791fc978e9922ee` until multi-region UI verify |

## Campaign / archive

- Path: `campaigns/icde_diverse_regions_v1_20261208_014047`
- Population: `diverse_regions_v1`
- Seed policy frozen in `SEED_POLICY.json` (`region_prep_seed=20261208`) before semantic inspection
- WD: 30 regions, 2000 prepared (1058 rule_only + 500 both + 442 cluster_only)
- NELL: 30 regions, 2000 prepared (142 rule_only + 133 both + 1725 cluster_only; atdate capped)
- New local archive_id: **`447707780a5d1372`**
- Parent archive_id: **`8791fc978e9922ee`** (sequential_T4 layer preserved)
- Structural retained: WD 1342 (582 rule_only) / NELL 297 (31 rule_only)
- Semantic: WD plausible 1287 / implausible 55; NELL plausible 78 / implausible 219

## Production preservation

- Do **not** mutate archive `8791fc978e9922ee` / `sequential_T4`
- New archive is parented on `8791fc978e9922ee`; sequential layer remains readable
- Promote Vercel/VPS only after preview gates

## Preview checklist

1. Health shows `diverse_regions_v1.datasets` for WD-singer and NELL23K
2. Open WD region seed from `coverage.csv`; filters All / Clustering-only / Rules-only / Both are exclusive and match server totals
3. Select a Rules-only triple; confirm two-hop path evidence; stage does not reset on select
4. Structural copy says `d < τ`
5. Semantic/review only on retained
6. Repeat on ≥3 NELL regions (non-atdate seeds preferred)
