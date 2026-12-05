# Artifact inventory for ICDE exploration

Source of truth: `runtime_data/icde_archive_v3/archive_manifest.json` + live `GET /api/icde/archive/v1/datasets`.

| Field | Value |
|-------|-------|
| archive_id | `6250d0663c3e03ec` |
| archive_version | `icde_archive_v3` |
| import_version | `icde_import_v1` |
| campaign | `demo_readiness_20261201` |
| seed / B / P | 42 / 200 / 10000 |
| bundled runtime_data | ~90.7 MB / 147 files |
| compute at runtime | disabled (410) |

## Per-dataset stages (honest)

| Dataset | Train triples | Generation A0/V1 top-B | Structural S7 pool | LLM top-40 V1 | Adaptation records |
|---------|---------------|------------------------|--------------------|---------------|--------------------|
| WD-singer | 15,906 | 200/200 | 10,000 | 40 | 0 |
| NELL23K | 25,445 | 200/200 | 10,000 | 40 | 0 |
| FB15K-237-10 | 27,211 | 200/200 | 10,000 | 40 | 0 |
| FB15K-237-20 | 54,423 | 200/200 | 10,000 | 40 | 0 |
| FB15K-237-50 | 136,057 | 200/200 | 10,000 | 40 | 0 |
| FB15K-237 | 272,115 | 200/200 | 10,000 | 40 | 0 |
| CoDEx-S | 32,888 | 200/200 | 10,000 | 40 | 0 |
| CoDEx-M | 185,584 | 200/200 | 10,000 | 40 | **36** |
| WN18RR | 86,835 | 200/200 | 10,000 | 40 | 0 |
| CoDEx-L | 551,193 | 200/200 | **missing** | **0** | 0 |

Cross-dataset: **11/1800** V1 top-200 rows have recorded TransE (S7 pool overlap). **3** triples have generation+TransE+LLM. TransE and LLM are separate populations in this campaign (LLM not gated by TransE). Keep/filter decisions are **not recorded**.

## Provenance classes exposed in UI

- Observed training triples (import graph)
- OMNIA (A0_cluster) / OMNIA+ (V1_matched) / RULE_only / S7_adaptive candidates where present
- Structural distances from S7 scoring pool
- Semantic LLM traces (mistral:latest) for top-40 V1
- CoDEx-M recorded adaptation runs (candidate-level + aggregate)
- Session overlay (attendee accept/reject/uncertain/correct) — never mutates archive

## Genuine gaps (do not invent)

See `MISSING_HPC_ARTIFACTS.md` (19 items): V5 per-triple calibrated_signed, paper +2.09 pp source, V1 top-B TransE for most datasets, CoDEx-L S7/LLM/stage files.
