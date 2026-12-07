# Design decisions — supervisor MIMOSA-inspired redesign

| Supervisor / spec request | Change | Primary files | Evidence |
|---|---|---|---|
| Empty first visit; no default WD-singer | Boot opens catalog only; `dataset` from URL or empty; no auto seed | `store.ts`, `IcdePresentationEntry.tsx` | `screenshots/03_empty_workspace_1440.png`; T02 |
| Get Started steps 2 & 4 exact copy | Centralized `GET_STARTED_STEPS` | `copy.ts`, `GetStartedScreen` via entry | `02_get_started_1440.png` |
| Progressive disclosure | `deriveVisibility` gates search/graph/candidates/evidence | `visibility.ts`, `ScopePanel.tsx`, `IcdeWorkspace.tsx` | T03–T08 |
| Centered four-stage stepper; paper terms | `WorkflowStepper` + `STAGE_LABEL` | `WorkflowStepper.tsx`, `icde.css` | `09_workflow_stepper_1440.png`; T10 |
| Default OMNIA+ (`V1`) | Initial `method: "V1"` | `store.ts` | T07 |
| Evidence only after candidate selection | Inspector headings/evidence gated on `selectedKey` | `IcdeWorkspace.tsx`, `CandidatePanels.tsx` | `07` vs `08` screenshots |
| Structural Filtering progressive reveal | Inspect button → recorded TransE or missing | `StepViews.tsx` | `12`/`13`; T14 |
| Semantic panel deletions | Removed raw prompt / “What did the LLM assess?” / examples from primary UI | `StepViews.tsx` | `14_semantic_simplified_1440.png`; T15 |
| Full screen → Graph Explorer | Button labels; same CSS expanded workspace | `GraphToolbar.tsx`, `copy.ts` | `10`/`11`; T11 |
| No “session’s graph” | Refined knowledge graph wording | `CandidatePanels.tsx`, `SummaryView.tsx` | T26 |
| Scenario titles from paper | Scenario menu + `UI.scenario*` | `IcdeWorkspace.tsx`, `copy.ts` | T21/T22 |
| Adaptation separate from review | Adaptation tray under Interactive Validation; summary “View graph changes” | `RefinementView.tsx`, trays | `15`/`16`/`19` |
| Stale region still visible | Candidates stay visible when `scopeDirty` so stale banner works | `visibility.ts` | U07 |
| MIMOSA video | Not present in workspace | — | `MIMOSA_VIDEO_PENDING`; principles from spec §3 applied |

**Not copied from MIMOSA:** branding, colors, chart library, compute semantics. OMNIA+ navy/slate identity preserved.
