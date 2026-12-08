# Delivery package — diverse_regions_v1

| Item | Value |
|------|-------|
| Campaign | `icde_diverse_regions_v1_20261208_014047` |
| Population | `diverse_regions_v1` |
| New archive_id | `5a4a5425c49d5291` (integrity remesh; previous preview `447707780a5d1372`) |
| Parent archive_id | `447707780a5d1372` → scientific sequential `8791fc978e9922ee` |
| Commit | `03726e6` |
| Branch | `feature/final-demo-redesign` |
| Provenance report | `docs/final-demo-redesign/D_SERIES_PROVENANCE_REPORT.md` |

## Limitations

- Full A0 clustering union (~446k/457k) is not dumped on disk; R∖C membership uses verified R∖V1 ≡ R∖C meta identity.
- lac / production alias still on `8791fc978e9922ee` / `sequential_T4` until multi-region UI preview is signed off.
- NELL semantic retained set is small (297) and majority implausible under structured RAG — expected counterexample behavior, not retuned.

## Local smoke

- WD seed `Q145`: scope total 258 with 133 rule_only (server provenance totals).
- NELL seed `concept_sportsleague_mlb`: 8 rule_only + 8 both.
