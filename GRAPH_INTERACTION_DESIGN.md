# Graph interaction design — reference patterns → code

Engineering decisions for the archive-only graph explorer. The numeric caps are our choices, not values reported by the cited works. No reference is copied (no artwork, no database migration, no new learning method).

| Reference | Pattern adopted | Where in code | Test |
|---|---|---|---|
| Neo4j Bloom scene interactions | Node action menu; selective expansion by relationship type **and direction**; selection; Back | `NodeMenu`, `ExpansionDialog` (IcdeGraph.tsx); `recenter`, `back`, `collapseBranch` (store.ts) | e2e G05/G06, G15 keyboard |
| Stunning Doodle (ESWC 2022) partial KG visualization | Start from a seed's one-hop view; recenter; expand/collapse local branches; relation filter | `graph.neighborhood` (round-robin one hop, fan-out 24 beyond), `recenter`, `collapseOwner` | `test_g01_*`, `test_g08_*`, unit G07 |
| SemSpect (SEMANTICS 2023) | Hub summary groups by real relation + direction counts; expand a group to inspect selected members; overview then detail | `graph.preview` groups; paged browse list with per-row checkboxes; Overview (hub-sampled) | `test_g04_*`, `test_g05_*` |
| Human-centric explainable KGC platform (EACL 2024) | Candidate + small explanation subgraph; synchronized graph/table selection; human review | Evidence focus (recorded rule path / reconstructed witnesses), review session | V3 e2e, unit G11 |
| KGxBoard (EMNLP 2022) | Compare same population, same budget; meaningful subset inspection; never compute a new metric from a slice | Server overlay per arm (`/candidate-overlay`), single-arm population rule, Evaluation page unchanged | `test_g10_*` |
| SHACLens (2026) | Preview before expansion; grouped detail; synchronized focus | Preview dialog never changes the graph until Add | e2e G05 (count unchanged while browsing) |
| React Flow | Controlled positions/viewport, custom nodes/edges, keyboard-focusable nodes | `Canvas`, `placeNodes` (grid-based collision), `@xyflow/react` 12.10.2 (no migration) | unit layout test (192 nodes, 0 overlaps, < 500 ms) |

## Decisions

1. **Unit of selection = exact (relation, direction) pair.** Empty selection is "no selection"; `all_groups` must be explicit. Unknown ids → 422. The V3 `relations × direction` request is still answered for already-deployed clients, validated and documented as a product; the new UI never sends it.
2. **A page is a page of incident triples** (12/24/48, max 48). Stable order (relation id, head id, tail id) over the immutable archive; offset cursor bound by SHA-256 fingerprint to archive id, dataset version, node and selection. Per-node ordered lists are cached (LRU 64).
3. **One hop fills the cap.** Seeds take turns until the node or edge cap; a node is only added with a connecting edge. Two/three hops: each seed contributes ≤ max(24, room / (2·seeds)) direct neighbours; each intermediate node ≤ 24 new neighbours. Manual expansion has no depth limit.
4. **Branches are owned and accumulate.** `ExpansionBranch {owner, pages[], nodesById, edgesByKey, cursorByQuery}`; merge is idempotent per (query, offset). Collapse keeps a branch only while its owner is reachable from the roots (base + pins/seeds) through surviving branches — a fixpoint, so orphan cycles are pruned. Pinned nodes that lose every owner stay as labelled isolated nodes.
5. **One canonical observed selector** (`selectObserved`) feeds the canvas, the counts line and the "Displayed" scope. Overlays never evict observed nodes: the observed layer keeps a reserve (8 nodes / 16 edges) for the selected candidate and one evidence path; optional overlay rows are skipped whole when the canvas is full and counted; protected items that cannot fit produce a conflict message, never a partial path.
6. **Graph overlay from the archive**, not from the table page: first K archived global top-B ranks per method inside the frozen scope (K ∈ {0, 5, 10, 15}).
7. **Exact counts per graph revision**: one `/incidence-counts` batch after the drawn graph changes (debounced 250 ms), never per drag. Badges show per-node exact unshown incident triples; no misleading sum.
8. **Stale-answer discipline**: each preview/page has an AbortController and an operation counter; `applyExpansionPage` checks epoch, dataset, version, owner presence and query fingerprint before mutating. Closing the dialog, changing groups or switching dataset invalidates pending answers.
9. **Layout**: new nodes go to the first free slot on rings around their expansion parent, starting at an angle derived from the connecting relation (same-relation neighbours cluster). Collision checks use a spatial grid with the card's box (178 × 58 px at zoom 1). Existing and dragged positions never move; only Fit / Re-layout / Recenter change the camera.
10. **Accessibility**: Tab moves between nodes; Enter/Space inspect; Shift+F10/ContextMenu opens the menu (arrow keys, Home/End, Escape returns focus); the dialog traps Tab and closes on Escape; on phones it is a bottom sheet. Cards carry name, id, role and unshown count in their accessible name.
11. **Sessions** (public hardening): 128-bit id, 256-bit owner token returned once and stored only as SHA-256, required as `X-Session-Token` for every read/write/export (export via fetch → blob, never in a URL), bounded decisions/history, TTL sweep, JSON-only POST, body limit, per-client rate limit, optional origin allowlist.

## Not done (documented, not hidden)

- Entity-type grouping (no verified type source in the archive).
- Virtual "group marker" nodes for many same-relation neighbours (the paged list covers the need).
- Automated 200 % zoom, reduced-motion and screen-reader checks; browser frame/long-task profiling.
