# COMPARISON_ACCOUNTING_AUDIT — completion summary counts

Scope: the **completion summary** screen (`View completion summary`, end of Graph Refinement) and its read-only API. Nothing here runs OMNIA, OMNIA+, TransE or an LLM; every number is a set operation over the imported HPC archive `6250d0663c3e03ec` and the attendee's own review session.

## 1. What is counted

Every triple is a canonical key `(head_id, relation_id, tail_id)` within one dataset version and archive id. Leading zeros are kept (`001` ≠ `01`).

| Symbol | Definition |
|---|---|
| Region `R` | Frozen region snapshot: exact entity set, endpoint policy (`head` default · `either` · `both`), candidate relation filter. Same predicate on server (`ArchiveStore.in_scope`) and client (`selectors.inScope`). |
| Population | `global_topB` = each method's recorded global top-B list (B = 200), restricted to `R` ("Top 200 per method, restricted to this region"). `stored_pool` = every row the method's run saved (bounded pool of up to P = 10,000 per method; **not** the full generated universe). |
| `A` | OMNIA (`A0_cluster`) keys in the population inside `R`. |
| `B` | OMNIA+ (`V1_matched`) keys in the population inside `R`. |
| Sets | `both = A ∩ B`, `omnia_only = A − B`, `omnia_plus_only = B − A`, `union = A ∪ B`. |
| Missing arm | If a method's generation files are not `PRESENT`, that method's total and every set touching it are `null` with `population_missing_reason`. **Never 0.** The UI shows "not available". |
| Session additions | Final decision per triple (a changed decision replaces the earlier one). Added = unique accepted triples ∪ confirmed correction replacements not already observed. A correction to an observed triple adds nothing (`corrections_already_observed`). A correction duplicating an accepted triple is merged (`duplicates_merged`). Rejecting never removes an observed fact. |
| In / outside region | Additions are split with the same region predicate (`added_in_scope`, `added_outside_scope`); none is dropped. |

Identities asserted in tests: `|A| = |both| + |omnia_only|`, `|B| = |both| + |omnia_plus_only|`, `|union| = |both| + |omnia_only| + |omnia_plus_only|`.

What is **not** counted:
- No accuracy, recall, Hits@K or "facts recovered". Those need held-out labels and stay on the Evaluation page.
- No observed-plus-candidate "completed size".
- The card **Original observed facts** shows *observed triples drawn in this view* and is labelled that way. It is not a regional total.

## 2. API contract (read-only)

`POST /api/icde/archive/v1/datasets/{ds}/comparison-summary`

Request (JSON, ≤ 256 KB):

| Field | Type | Notes |
|---|---|---|
| `entities` | ids | required |
| `policy` | `head` \| `either` \| `both` | |
| `relations` | ids | |
| `population` | `global_topB` \| `stored_pool` | |
| `dataset_version`, `archive_id` | identity | mismatch → 409 |
| `session_id` | optional | needs the `X-Session-Token` header; a wrong token → 404; another dataset or archive → 409 `SESSION_SCOPE_MISMATCH` |
| `tab` | `added` \| `both` \| `omnia_only` \| `omnia_plus_only` \| `decisions` | |
| `offset`, `limit`, `q` | paging and search | `limit` 1–100; `q` ≤ 200 chars |

Response:

| Field | Contents |
|---|---|
| Identity | `dataset_version`, `archive_id`, `fingerprint` (sha256 over archive, version, entities, policy, relations, population, method pairing; first 24 hex) |
| Scope and population | `scope`, `population_text`, `method_pairing` (`A0_cluster (OMNIA)` / `V1_matched (OMNIA+)`) |
| Availability | `counts_exact`, `population_available`, `population_missing_reason` |
| Counts | `methods.{A0,V1}.total`, `sets` |
| `coverage` | structural / semantic records per set, with the note that a missing record is not a negative verdict and that the LLM population is OMNIA+'s top-40, ungated |
| `session` | decisions, accepted / rejected / uncertain / corrected, `unique_added`, in / outside region, via accept / correction, duplicates merged, corrections already observed, `proposed_by_added` |
| `rows` | `tab`, `total`, `offset`, `limit`, `items`, `next_offset`, `missing_reason` |

Each row in `rows.items` has:
- full ids and verified labels;
- `membership`, recorded ranks and `in_scope`;
- the recorded structural distance or none, and the recorded semantic verdict or none;
- the review decision and note;
- for corrections, `replaces` (original ↔ replacement).

Method rows are ordered by best recorded rank, then key (stable paging).

`POST …/comparison-export?format=json|csv`:
- Owner only; returns 422 without a session.
- Exports the regional diff (`omnia-icde-regional-diff/v1`): new relationships plus final decisions, with the fingerprint, archive id and the note "regional export, not a completed benchmark".
- The token travels only in the header, never in a URL.

Never written: archive files (sha256 before and after compared in a test), adaptation records, other attendees' sessions.

## 3. UI use of the contract

- Cards, chart and tab counts render the API values. `countText(null)` → "not available".
- The panes draw at most K proposals per method (K = 10 by default, maximum 15). The caption states it, e.g. "Drawing OMNIA 10 of 1,853 · OMNIA+ 2 of 1,881 proposals, highest recorded ranks first (lists and counts cover all of them)". Drawing never changes a count.
- The pane colours use the **same population definition** as the counts. With stored candidates, an edge is "both methods" when both methods stored it, not only when it is in both top-ranked lists. The workspace candidate list keeps top-ranked membership and says so ("in the top-ranked lists: …").
- "Show only differences" changes only opacity. The e2e test checks that the card text is identical before and after.
- Selecting a list row reveals that exact edge and its endpoints, even when it is beyond the drawn K. It switches to the right comparison (additions → refined pane; proposals → the pane of each method that has them).

## 4. Verification

| Check | Where | Result |
|---|---|---|
| Sets equal an independent recomputation from the parquet files (either / head × top-ranked / stored), identities hold, top-ranked counts equal `/candidates` counts | `tests/test_icde_comparison_summary.py::test_sets_are_exact_and_reconcile` (3 cases) | pass |
| Population switch changes fingerprint and counts | `test_population_switch_changes_fingerprint_and_counts` | pass |
| Paging through a whole tab: no duplicate, stable order; search filters | `test_rows_page_through_the_whole_set_without_duplicates` | pass |
| Genuine zero = 0; missing arm = null with reason | `test_genuine_zero_is_zero_not_null`, `test_missing_arm_population_is_null_with_reason` | pass |
| Session: 2 accepts + 1 correction to an absent triple + reject + uncertain → 3; duplicate correction → merged; changed decision recomputed; out-of-region accept counted separately | `test_session_additions_are_final_unique_and_scoped` | pass |
| Owner-only (404 / 404 / 409), validation (422 / 409) | `test_session_summary_requires_the_owner`, `test_validation_and_identity` | pass |
| Export reconciles with the summary; token header only | `test_regional_export_is_owner_only_and_reconciles` | pass |
| Archive never written | `test_summary_never_writes_the_archive` | pass |
| Synthetic fixture A = 6, B = 10, shared 4 → 2 / 6 / 12; additions 3 → 2 with duplicate; null vs zero; region predicate; diff highlight; reveal | `frontend/scripts/test-icde-selectors.mjs` (9 new tests; 32 in total) | pass |
| Browser: cards equal the API response; unique added = 1 after one accept; tab counts equal the sets; differences toggle keeps counts; panes share one camera; export filename and header | `e2e-archive/icde-simple-fullscreen.spec.ts` U13–U16 | pass |

## 5. Measured examples (local archive service; read from the archive, not invented)

| Region | Policy · population | OMNIA | OMNIA+ | both | only OMNIA | only OMNIA+ | union | p50 / p95 |
|---|---|---|---|---|---|---|---|---|
| WD-singer, 1 entity (guided case head) | starts in · top-ranked | 0 | 1 | 0 | 0 | 1 | 1 | 18 / 26 ms |
| WD-singer, 5-entity neighbourhood | touches · stored | 1,853 | 1,881 | 1,852 | 1 | 29 | 1,882 | 42 / 73 ms |
| CoDEx-M, 60-entity neighbourhood | touches · top-ranked | 0 | 5 | 0 | 0 | 5 | 5 | 18 / 24 ms |
| CoDEx-L, 200-entity 2-hop region (max) | touches · stored | 10,000 | 2,015 | 152 | 9,848 | 1,863 | 11,863 | 103 / 111 ms |

Notes:
- In the CoDEx-L row, OMNIA = 10,000 equals the stored-pool cap P: every stored OMNIA row touches that hub-heavy region. It is a bounded stored pool, not OMNIA's full output.
- The workspace list for the WD-singer stored region showed 1,882 stored candidates, the same as the summary union.
- Source: `icde_evidence/simple_release/summary_performance.json`, produced by `scripts/measure_comparison_summary.py`. Local loopback with one worker; this is not a production capacity claim.

## 6. Known limits

- The panes' base graph is the workspace's **current** observed view. The region used for counting is frozen when Explore candidates is pressed. If the attendee expands the graph after confirming the region, the drawing grows but the counts do not change, and the stale-region banner appears when the region definition itself changes.
- Correction replacements are validated for vocabulary and duplicates only. No model checks them, and they are labelled "attendee-confirmed".
- The summary describes one region and one session. It is not a benchmark result.
