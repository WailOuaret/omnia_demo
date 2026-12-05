# Provenance and reconciliation report

Archive `6250d0663c3e03ec` · campaign `demo_readiness_20261201`.

## What the UI may show

| Display | Source artifact | Notes |
|---------|-----------------|-------|
| Observed edges | `graph.npz` in import | Training graph only |
| Entity/relation labels | `labels.json` | Display only; IDs always authoritative |
| OMNIA / OMNIA+ candidates | `candidates.parquet` A0/V1 | Global archived ranks |
| Rule premises | recorded `rule_id` + reconstructed observed paths | Paths are index lookups, not invented |
| TransE distance | S7 scoring pool | Not V1 top-B unless overlap |
| LLM verdict/prompt | `llm_records.json` top-40 V1 | Ungated by TransE |
| Adaptation ΔAP / probes | `adaptation/` records | CoDEx-M only |
| Evaluation Hits@200 | archive evaluation summary | Matched A0 vs V1 |
| Session accept/reject | `archive_sessions` | Overlay only; never mutates HPC |

## Counts that must reconcile

1. Scope membership counts (`both`/`omnia_only`/…) sum to unfiltered scope total.
2. After server filters, `total` ≤ `scope_total_unfiltered` and every row matches filters.
3. Evaluation table equals `DATASET_ARTIFACT_AUDIT_V3.md` Hits@200.
4. Adaptation list length for CoDEx-M = 36; other datasets = 0.
5. Overview never exceeds node/edge caps; hubs are degree-sorted.

## Explicit non-claims

- Attendee clicks do not update embeddings.
- Missing TransE/LLM is not zero performance.
- Structural keep/filter decisions are not recorded (do not invent).
