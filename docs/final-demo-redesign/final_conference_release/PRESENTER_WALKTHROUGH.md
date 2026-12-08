# Presenter walkthrough — sequential production release

Production archive: `8791fc978e9922ee` (parent `5bf6dd828646c1f5`)  
Campaign: `icde_sequential_demo_20261208_000448`  
VPS: `/opt/omnia-icde-sequential-20261208` · image `omnia-icde-archive:sequential-20261208`  
Rollback: `cd /opt/omnia-icde-struct-20261207 && docker compose -p omnia-icde-archive -f docker-compose.archive.yml up -d`

## Scenario 1 — Exploring and Validating Missing Candidates (WD-singer)

1. Open `/paper-demo` or `/icde?icde=1`.
2. Select **WD-singer** (defaults to Sequential T4).
3. Search/select a prepared entity from the sequential cohort (e.g. head of a retained occupation/artist triple from T4).
4. Set neighbourhood hops as needed → **Explore candidates**.
5. Candidate Generation: browse dashed candidates; open one rule-supported triple → inspect support/confidence/path; note Origin clustering/rules.
6. **Next: Structural Filtering** without selecting a row (batch). Inspect retained vs filtered; optional TransE distance on one triple.
7. **Next: Semantic Validation**. Inspect LLM verdict; open retrieved triples (RAG context).
8. **Next: Graph Refinement**. Accept / Reject / Uncertain / Correct. **View refined knowledge graph**.

Repeat on **NELL23K** with a second prepared entity.

## Scenario 2 — KG Refinement through User Feedback (CoDEx-M)

1. Select **CoDEx-M**.
2. Review several candidates → Accept at least one and Reject at least one.
3. Open **Embedding Adaptation**.
4. **Live public adaptation is not enabled** (`session_adaptation_available=false`). Show **Recorded experiment** Table II / probe playback.
5. Optional local-only presenter laptop: `calibrated_signed` session update (F06) — say clearly it is local, not the public VPS.

## What not to claim

- Do not say production learns from attendee clicks until F08 public live is READY.
- Do not equate session `calibrated_signed` with Table II distill numbers.
- Sequential 2000/903 are pipeline counts, not Table I accuracy.
