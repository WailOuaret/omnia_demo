# Workflow

The workspace is driven by one pure function, `deriveUI(facts)` in `frontend/src/icde/visibility.ts`. It turns the facts held by the store into a single **phase**, the panels that may be mounted and the stages that can be reached. A panel that is not allowed in the current phase is not mounted at all; hiding it with CSS is not enough. Visiting a stage never completes it. The unit tests (`frontend/scripts/test-icde-selectors.mjs`, 49 tests) assert each of the 18 phases at least once. The browser tests A03–A12 and A19–A25 drive the same transitions with the real archive.

## Entry

| URL | What is shown | Action |
|---|---|---|
| `/paper-demo` | "OMNIA+" and "Interactive LLM-Based Knowledge Graph Completion System" | **Start** |
| `/paper-demo?view=get-started` | Get Started: one intro sentence and four numbered titles | **Start demo** |
| `/icde?icde=1` | the workspace in phase `no-dataset` | choose a dataset |

## Phases of the workspace

There is one instruction line per phase. During a guided scenario, the guide's hint replaces it.

| Phase | Mounted | Instruction | Primary action | Leaves the phase when |
|---|---|---|---|---|
| `no-dataset` | dataset selector, header | "Select a dataset to begin." | choose a dataset | a dataset is chosen |
| `dataset-loading` | spinner "Opening …" | — | — | the dataset detail is read, or an error notice appears |
| `dataset-ready` | entity search and suggestions, stepper | "Select an entity to explore." | search by label or exact identifier, then pick a result | an entity is selected |
| `graph-loading`, `graph-error`, `graph-empty` | spinner / error with **Retry** / "No relationships in this neighborhood. Select another entity." | — | Retry, or another entity | the neighbourhood is read |
| `observed-ready` | observed graph, region controls, Advanced options | "Choose the region, then explore its candidate triples." After a region change: "Region changed. Update the candidate triples to continue." | **Explore candidate triples** / **Update candidate triples** | the region's candidates are requested |
| `candidates-loading` | "Retrieving candidate triples…" | — | — | the archive answers |
| `candidates-error` | "The candidate triples could not be read: …" with **Retry** | — | Retry | the read succeeds |
| `candidates-empty` | "No candidate triples available for this region." | — | change the region | the region changes |
| `candidates-ready` | candidate list (OMNIA+ order, global rank), dashed candidate edges | "Select a candidate triple to inspect its evidence." | select a row or a dashed edge | a candidate is selected |
| `candidate-selected` | inspector: "Why was this triple proposed?" (rule with confidence and support, observed path, similar entities) | "Read why this triple was proposed, then inspect structural filtering." | **Inspect structural filtering** | the stage changes |
| `structural-ready` → `structural-resolved` | Structural Filtering panel | "Inspect the recorded structural assessment of the selected candidate." | **Inspect structural assessment**, then **Continue to semantic assessment**; with no record: **Continue without structural assessment** | the assessment is read, or explicitly skipped |
| `semantic-ready` → `semantic-resolved` | Semantic Validation panel | "Inspect the recorded semantic assessment of the selected candidate." | **Inspect semantic assessment**, then **Review candidate**; with no record: **Continue without semantic assessment** | the assessment is read, or explicitly skipped |
| `review-ready` | Interactive Validation: Accept, Reject, Uncertain, Correct | "Accept, reject, mark uncertain or correct the selected candidate." | one of the four decisions | a decision is saved |
| `review-resolved` | decision status, **Undo** | "View the graph changes, or review another candidate." | **View graph changes** | — |

## Stages, prerequisites and results

| Stage | Reachable when | Result shown in the stage |
|---|---|---|
| Candidate Generation | a dataset is open | the candidate triples of the explored region as dashed edges and a ranked list; after selection, the recorded provenance of one candidate |
| Structural Filtering | a candidate of the *current* region is selected and its evidence was read | its recorded TransE distance, the recorded threshold and a bar placing one against the other, then "Filtering decision not recorded." No keep/reject decision is inferred. If there is no record: "No structural assessment available for this candidate." |
| Semantic Validation | the structural assessment was read, or explicitly skipped | the recorded verdict (Plausible, Implausible or Insufficient evidence), one short verbatim excerpt and "Precomputed model assessment, not a confirmed fact." |
| Interactive Validation | the semantic assessment was read, or explicitly skipped | the saved decision and what it does to the refined KG, for example "Added to the refined KG." or "Candidate rejected. Nothing is added; the original graph is unchanged." |

Stepper states: `current`, `completed` (the record was read, or a decision was saved), `skipped` (explicitly continued without a record), `unavailable` (no record, passed through "Review another candidate") and `upcoming`. A stage can be opened from the stepper only when its prerequisites hold (`canNavigate`). Changing the region invalidates the selection and every assessment (A07).

**Review another candidate.** After a decision, this action opens a list of the region's candidates with their decisions. Choosing one opens Interactive Validation directly. Both recorded assessments, or their absence, are summarised next to the decision. A missing record appears as `unavailable` in the stepper, never as completed.

## Pages outside the workflow view

| Page | Opened by | Content | Returns with |
|---|---|---|---|
| Graph Explorer | "Graph Explorer" in the graph toolbar | the same mounted graph across the window, with expansion and canvas caps | "Back to Workflow" or Escape: positions, stage, selection and focus kept (A13) |
| Knowledge Graph Refinement | "View graph changes" after at least one decision | Original KG and Refined KG side by side (stacked below 1280 px) with one shared camera and the same node positions, opening on the added triples at a readable zoom ("N nodes outside view · Fit graph" shows the rest of the region); counters for reviewed, added, rejected, uncertain and corrected; the list of added triples; "No new triples added" when nothing was added | "Back to Workflow" |
| Refinement experiments | "Inspect refinement experiments" on the refinement page, or from Experimental Evaluation | recorded CoDEx-M adaptation runs (AP before → after, controls, unfavourable runs) and, apart from them, the development-split aggregates | "Back to Knowledge Graph Refinement" or "Back to Experimental Evaluation" |
| Experimental Evaluation | header | Candidate Generation on Sparse Graphs (paired bars plus a table, OMNIA vs OMNIA+, top-200 recovery) and Embedding Adaptation from User Feedback | "Back to Workflow"; the workspace state is kept (A27) |

## Empty, unavailable and error behaviour

| Situation | What the attendee sees | Never shown |
|---|---|---|
| Recorded-results service unreachable at start | "The recorded-results service is not reachable (…). It may be waking up; wait a moment and retry." with a retry action (A31; `backend-error--*.png`) | demo data, cached numbers |
| Dataset detail fails | "… Nothing from this dataset is shown; choose another dataset." | another dataset's graph |
| Unknown entity text | no result; nothing is selected automatically (A05) | a guessed entity |
| Entity with no edge in the chosen direction | a centred node and "No incoming relationships in this neighborhood." (or outgoing) (A14) | invented edges, "dataset empty" |
| Region with no candidate (e.g. NELL23K `raccoons`) | "No candidate triples available for this region." | an empty list styled as a result |
| Candidate read fails / evidence read fails | the reason, with **Retry** (A08) | the previous region's list |
| No structural or semantic record | "No … assessment available for this candidate." and an explicit **Continue without …**; the step then reads "skipped" (A21) | a zero distance, a default verdict, a completed step |
| Review write fails | an alert inside the review panel. The decision is not counted and can be retried (A22). | a decision that was not saved |
| Late answers after a switch (dataset, entity or region changed while a read was pending) | the late answer is discarded (request epochs and abort) (A30, R03) | data of the previous selection |
| Invalid deep link (unknown dataset) | a notice; the workspace starts clean (A29) | a guessed dataset |

Deep links have the form `/icde?icde=1&dataset=…&entity=…&candidate=…&stage=…` (plus `page=evaluation`). A reload restores the dataset, the entities, the explored region and the candidate up to Structural Filtering. The refinement and experiments pages are never restored from a link, because they need a reviewed region (A30).

## Guided scenarios

A scenario is a hint bar over the same workspace. It opens its dataset around one case entity. The attendee does every later step: retrieval, candidate choice, assessments and review. "Pause" keeps the work, and "Exit guide" leaves the attendee in normal exploration with everything kept (A28).

**Scenario 1, Exploring and Validating Missing Candidates** (WD-singer)
1. The workspace opens around *Anoushka Shankar* (`Q259379`).
2. **Explore candidate triples**, then select `Q259379 —P22→ Q103774` (*Ravi Shankar*), OMNIA+ rank 7. The inspector shows the recorded rule path.
3. Structural Filtering: there is no record for this candidate. The hint offers **Continue without structural assessment**, or an example in which every assessment was recorded.
4. That example opens NELL23K: `flowers —agriculturalproducttoattractinsect→ insects`, rank 4. TransE distance 6.00 against the recorded threshold 5.34, then "Filtering decision not recorded." Semantic verdict *Plausible*.

**Scenario 2, KG Refinement through User Feedback** (CoDEx-M)
1. The workspace opens around *James LaBrie* (`Q296039`). **Explore candidate triples** gives two candidates.
2. Review `Q296039 —country of citizenship→ Q30` (*United States of America*, rank 1), for example with Accept: "Added to the refined KG."
3. **Review another candidate**: `Q296039 —record label→ Q202440` (*Atlantic Records*, rank 65), for example with Reject: "Candidate rejected. …"
4. **View graph changes**: Original KG vs Refined KG, 2 reviewed and 1 added.
5. **Inspect refinement experiments**: the recorded run `corrected-seed42-distill-bud-100`, AP 0.6654 → 0.6760 (+1.05 pp). The hint says that the attendee's decisions do not retrain the model.
