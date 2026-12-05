# Exploration test matrix

## Routes

| Route | Check | Result |
|-------|-------|--------|
| `/paper-demo` | Cover preserved | e2e cover→icde |
| `/paper-demo?view=get-started` | Get Started | entry flow |
| `/icde?scenario=1` | Auto guided | e2e scenario query |
| `/icde?explore=free&graph=overview` | Free + overview | e2e filters/overview |
| `/icde?page=evaluation` | Evaluation | existing e2e |
| Compute `/api/.../live` | 410 | e2e + pytest |

## Datasets

| Dataset | Integrity | Open | Overview cap | Candidates | Adaptation UI |
|---------|-----------|------|--------------|------------|---------------|
| WD-singer | VERIFIED | yes | yes | filters | empty (honest) |
| NELL23K | VERIFIED | yes | yes | yes | empty |
| FB15K-237-10/20/50 | VERIFIED | catalog | API | API | empty |
| FB15K-237 | VERIFIED | catalog | API | API | empty |
| CoDEx-S | VERIFIED | switch smoke | API | API | empty |
| CoDEx-M | VERIFIED | yes | e2e API | yes | 36 records |
| WN18RR | VERIFIED | catalog | API | API | empty |
| CoDEx-L | VERIFIED | switch smoke | API | gen-only | empty; structural/LLM missing |

## Reconciliation

- Candidate `total` after filters ≤ `scope_total_unfiltered`.
- Evaluation Hits@200 match `DATASET_ARTIFACT_AUDIT_V3.md`.
- Adaptation list scoped by `?dataset=` (CoDEx-M only non-empty).
- Overview `displayed_nodes ≤ node_cap`, `displayed_edges ≤ edge_cap`.
