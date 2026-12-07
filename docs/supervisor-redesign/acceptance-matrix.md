# Acceptance matrix T01–T31

Evidence roots: Playwright `frontend/e2e-archive/*` (26 passed, 2026-12-07), `scripts/test-icde-selectors.mjs` (34 passed), screenshots under `docs/supervisor-redesign/screenshots/`, archive health on `:8012`.

| ID | Result | Evidence / notes |
|---|---|---|
| T01 | **PASS** | Cover → Get Started → `/icde`; legacy routes untouched. Screenshot `01`/`02`; e2e cover route + U01 |
| T02 | **PASS** | Empty workspace; no graph/candidates/evidence. `03_empty_*`; redesign T01/T02 |
| T03 | **PASS** | Ten datasets, no capability badges in dropdown. Dataset picker + archive catalog e2e |
| T04 | **PASS** | Search after dataset; no auto entity. redesign T03–T08 |
| T05 | **PASS** | Observed graph before Explore candidate triples. `06`/`07` |
| T06 | **PASS** | Scope commit + stale region (U07) |
| T07 | **PASS** | Default V1; pagination/search preserved (archive + free-explore e2e) |
| T08 | **PASS** | Evidence only after selection; redesign T03–T08 |
| T09 | **PASS** | Rule/cluster evidence in guided scenario e2e |
| T10 | **PASS** | Centered stepper; paper stage names. `09`; redesign T10 |
| T11 | **PASS** | Graph Explorer / Back to Workflow; U03/U04 persistence |
| T12 | **PASS** | Expansion/collapse/pin suite (graph-exploration e2e) |
| T13 | **PASS** | Caps / omitted counts / overlay K (G04/G10) |
| T14 | **PASS** | Structural inspect + missing honesty. `12`/`13`; T14 e2e |
| T15 | **PASS** | Concise semantic; forbidden strings absent. `14`; T15 e2e |
| T16 | **PASS** | Review after selection; accept path in U13–U16 |
| T17 | **PASS** | Original immutable; unique added in comparison-summary e2e |
| T18 | **PASS** | Original vs refined summary. `16`; U13–U16 |
| T19 | **PASS** | Adaptation tray separate; scenario 2 / both-scenarios e2e |
| T20 | **PASS** | Experimental Evaluation matched budget (`eval-outcome` 10 matched) |
| T21 | **PASS** | Scenario 1 WD-singer guided; titles. `18`; T21/T22 |
| T22 | **PASS** | Scenario 2 CoDEx-M. `19` |
| T23 | **PASS** | Deep link / reload / empty Start demo (U01 updated) |
| T24 | **PASS** | Stale dataset race + compute 410 e2e |
| T25 | **PARTIAL** | Screenshots 390/1280/1440; U18 mobile. 1920 + 200% zoom not re-shot this pass |
| T26 | **PASS** | Terminology vs `paper.md`; no session-graph UI. T26 e2e + `terminology.md` |
| T27 | **PASS** | Network gate in archive/redesign e2e |
| T28 | **PASS** | Owner-token export / session isolation (G16) |
| T29 | **PARTIAL** | No formal p95 baseline re-measure this pass; no obvious full-graph regression in e2e timings (~19s suite) |
| T30 | **BLOCKED** | Production-like preview + promote **not** authorized; public `dpl_3o4fqiRhFYTWVmxhmFyyubZKyVQ9` left live. Local archive+dist verified |
| T31 | **BLOCKED** | No external first-time attendee available; do not invent participants |

**Summary:** 26 PASS · 2 PARTIAL · 2 BLOCKED · 0 FAIL (of critical automated gates run locally).
