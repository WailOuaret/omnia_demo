# Graph counts contract

One vocabulary for the canvas, legend, counts line, inspector and expansion dialog. Every number is an exact count of a stated population, or is labelled as a lower bound. Nothing here is a model output.

## Populations

| Label in the UI | Definition | Source |
|---|---|---|
| Dataset entities / observed triples | Manifest training-graph sizes. | `/datasets` (`n_entities`, `split_counts`) |
| Reachable within h hop(s) | Unique entities reachable from the seeds within the requested hops / direction / relation filter, seeds included; triples = unique observed triples traversed from nodes closer than the last hop. `≥` only if `available_is_lower_bound`. | `neighborhood.counts.available_nodes / available_edges` (vectorized exact BFS) |
| Loaded observed | Base neighbourhood ∪ accepted expansion pages ∪ retained pinned nodes, de-duplicated by entity id and exact triple key. | `loadedObserved()` |
| Observed shown | The canonical cap-selected observed subgraph: seeds and pins first, then base, then expansions in the order added; observed layer cap 192 nodes / 384 edges (the canvas cap 200 / 400 minus a protected reserve of 8 / 16). Every edge has both endpoints shown. | `selectObserved()` — also the "Displayed" scope |
| Canvas | Every drawn element of every layer: observed + selected candidate + evidence + optional overlay + session edges. Never above 200 nodes / 400 edges. | `buildGraphModel().counts.total*` |
| Archived candidate edges | Unique archived predictions drawn (overlay + selected), not observed facts. | `counts.candidateEdges` |
| Evidence edges | Observed edges highlighted for the focused rule path / witness. A subset of observed edges, never added to the observed count twice. | `counts.evidenceEdges` |
| Session edges | Unique session decisions drawn (accepted/corrected additions; rejected/uncertain in Review). | `counts.sessionEdges` |
| Unshown incident triples (per node) | The node's incident triples in the current direction / relation filter that are not drawn. Self-loops counted once. | `/incidence-counts` (one batch per graph revision) and `neighborhood.nodes[].unshown_incident_triples` |
| Neighbour entities not drawn (per node) | Distinct adjacent entities (excluding the node itself) not among the shown observed nodes. | same |
| `+n` badge | = unshown incident triples of that node (exact, per node). The UI no longer shows a sum of badges: summing double-counts shared edges and neighbours. | node card |
| Outside view | Rendered nodes whose box is outside the current viewport. Not unloaded and not capped nodes. | canvas |
| Matching archived candidates | Server total for the frozen scope, population and server filters; independent of the overlay K. | `/candidates.total` |
| Overlay | First K archived global top-B ranks per method inside the frozen scope (after server filters), union by exact triple. | `/candidate-overlay.per_arm[arm].ranks` |

## Expansion dialog

| Field | Meaning |
|---|---|
| Total | Incident triples of this exact (relation, direction) pair. A self-loop belongs to both direction groups of its relation. |
| In view | Of those, triples drawn now (an endpoint being visible does not make an edge visible). |
| Left | Total − In view. |
| Selected … exact union | Σ Total over the chosen pairs − self-loops whose two direction groups are both chosen. |
| Adding: x triple(s), y new node(s), z already shown, k do not fit | The plan for the current page against the shown observed graph and the remaining observed-layer room, in the page's deterministic order. Rows that do not fit are marked "won't fit" and only added when the user confirms "Add the N that fit". |
| Triples a–b of N | Position of the page in the stable order (relation id, head id, tail id). |

## API fields (archive `/api/icde/archive/v1`)

- `POST /datasets/{ds}/neighborhood` → `nodes[]` with `incident_triples, visible_incident_triples, unshown_incident_triples, unique_neighbors, unshown_neighbor_entities` (+ legacy alias `omitted_neighbors` = `unshown_incident_triples`), `counts` with `node_cap, edge_cap, hop_fanout, per_seed_first_hop`, `count_definitions`.
- `POST /datasets/{ds}/expansion-preview` → `counts_exact, incident_triples, unique_neighbors, visible_incident_triples, unshown_incident_triples, visible_neighbor_entities, unshown_neighbor_entities, all_relations_incident_triples, self_loops, filter, groups[] {relation, direction, label, total_triples, visible_triples, remaining_triples, unique_neighbors, visible_neighbors, remaining_neighbors, self_loops}`.
- `POST /datasets/{ds}/expansion` (pair-safe) → `edges[] {source, target, relation, relation_label, direction (in|out|self), neighbor, already_visible}`, `nodes[] {id, label, degree, already_visible}`, `offset, limit, returned_triples, total_matching_triples, remaining_after_page, has_more, next_cursor, query_fingerprint, new_nodes_in_page, already_visible_triples_in_page`.
- `POST /datasets/{ds}/incidence-counts` → `counts{id: NodeCounts}, unknown[], exact`.
- `POST /datasets/{ds}/candidate-overlay` → `rows[], per_arm{A0|V1: {topB_in_scope_after_filters, drawn, ranks}}, outside_topB_in_scope_not_drawn, rule`.

## Reconciliation rules (tested)

- Canvas totals = sum of the role counts; legend numbers come from the same rendered model.
- Preview `incident_triples` = Σ group totals − self-loops (both groups); `unique_neighbors` ≤ Σ group neighbours.
- `incidence-counts` for the base view equals the neighbourhood's per-node fields; `visible_incident_triples` equals the drawn incident edges.
- Overlay ranks equal the first K archived ranks recomputed from `candidates.parquet` for K ∈ {0, 5, 10, 15}.
- A single-method candidate list (`order = A0|V1`, `global_topB`) contains only that method's own top-B rows.
