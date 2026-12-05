# OMNIA+ICDE V3 — design decisions (recorded HPC results only)

Each decision gives what was chosen, why, and how it is checked. The V2 live-execution design is kept in tag `icde-v2-live-snapshot-20261205`.

## 1. Execution boundary

- **Separate service.** The presentation runs `backend/app/icde_archive` (`scripts/run_archive_server.py`, loopback only). It never imports the V2 live router, research code, torch or an LLM client. It reuses only the numpy/pandas `DatasetStore` for indexed graph reads.
  - Checked by a clean-process test that exercises every route and then inspects `sys.modules`.
- **Deny by default.** A middleware answers 410 for every `/api` path outside `/api/icde/archive/v1`, and for every compute path inside it (live generation, TransE scoring and reproduction, LLM runs, Ollama, adaptation, jobs, pipelines), whatever the method.
  - Checked by PY refusal tests and E2E.
- **Browser allowlist.** The capture records every request and fails on any non-loopback host or any API path outside an explicit allowlist. Final run: 499 requests, 0 violations.

## 2. Archive (preparation, not presentation)

- `scripts/build_icde_archive.py` builds `icde_archive_v3/` from the sha-verified campaign import and the HPC evidence bundles already on disk. It hashes every output into `archive_manifest.json`.
  - It copies the research canonical-id definition (sha256 of the JSON `[h, r, t]`) to join the 30 corrected-protocol runs and 2 historical runs back to exact CoDEx-M triples. Every probe and every reviewed triple mapped.
  - It recomputes report arithmetic only: AP from the recorded scores equals the recorded AP within 1.4e-7, hits match, and reviewed ∩ probes = ∅.
  - Disagreements are recorded, not fixed: 9 TransE keep-count mismatches, 40 WN18RR prompt identifiers without leading zeros.
- **Deviation from §4.4.** No SQLite. The existing read-only, sha-verified numpy CSR and parquet import already provides indexed head, tail and relation access. A second store would add risk without benefit. Archive files are verified at service start; dataset files when a dataset is first opened.
- **Guided cases** are chosen by available evidence only (a verified rule path, a recorded LLM trace, labelled endpoints, the complete chain where one exists). Reference labels are never used for this.

## 3. Scientific semantics shown in the UI

- **Membership vs provenance.** "OMNIA+ only" means in the archived V1 global top-200 and not in the A0 top-200, computed on the full lists. "source L0+L1" is the generator provenance recorded on the row. The two appear as separate badges.
- **Ranks.** Ranks are archived global ranks; the campaign's −1 means "no rank" and is never shown as a rank. Ordering only sorts by these ranks.
- **Rule evidence.** The rule, its confidence and its support are recorded. Observed 2-hop paths for the rule body are found by index lookup and labelled "reconstructed", with hub bridges flagged.
- **L0 evidence.** Relation–tail support is reconstructed from the training graph and says that the run did not save cluster membership.
- **TransE.** The distance and threshold come from the S7 pool. The per-row keep decision is always "not recorded", because the saved rows do not reproduce the run's `n_kept`. Rows absent from the pool are "not recorded". CoDEx-L is "missing".
- **LLM.** The verdict, exact prompt and raw answer are shown verbatim, labelled "model judgement, not a fact", and the UI notes that no retrieved context was saved. WN18RR identifier mismatches get a warning.
- **Adaptation.** The HPC runs are immutable records in their own tab. The default is the corrected protocol, seed 42, distill, 100 reviews. Declines are shown in red, and controls (frozen, matched replay-only) are listed. Aggregate-only records (V5 lock) never show inferred probe rows. Local V2 measurements are not included.
- **Evaluation.** Pairs are strict: same version, seed, B, P and eligible denominator. Arithmetic is nullable; a recorded zero is kept and a missing value is never zero. S7 and rules-only have their own comparator columns.

## 4. State and interaction

- **Requests.** Each kind of request has an AbortController, a token and the dataset epoch. The committed scope is a frozen snapshot, and the server echoes the scope back; a mismatch is discarded. Selection is by exact triple key, and evidence answers are checked against the key and dataset version.
- **Sessions.** Review writes carry the session revision; a stale write gets 409 and the panel refreshes. Sessions are per tab (`sessionStorage`); "Resume last session" is opt-in. Session ids are 16-hex and validated before any file access.
- **Graph.** One persistent React Flow canvas serves every stage; positions and viewport are controlled in the store. Fit happens on the first graph or the Fit button only. New nodes take a free slot next to a placed neighbour; dragging only moves the drawing.
  - Each directed triple has one logical edge. Parallel and reverse edges get direction-aware offsets; self-loops are arcs.
  - The refined graph is observed edges plus unique accepted additions.
- **Graph interactions** (borrowed from Neo4j Bloom and yFiles interaction patterns; no dependency or artwork is reused):
  - a node context menu, also reachable from the inspector by keyboard;
  - an expansion preview with exact per-relation counts, then Apply;
  - evidence focus, which dims the rest and shows only verified observed edges;
  - legend toggles with counts;
  - side-by-side comparison with synchronized positions and viewport.
- **Accessibility.**
  - Radio groups use a roving tab index; the search combobox, the dataset listbox and the menus are keyboard-operable.
  - Focus outlines are visible; reduced motion is respected; nothing relies on colour alone (edge patterns and badge text).
  - Mobile: a stage select, the graph in the first screen, and bottom tabs.
