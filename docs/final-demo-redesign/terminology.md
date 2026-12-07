# Terminology

**Source checked:** the manuscript text `paper.md` (LaTeX source exported as Markdown; file dated 2026-12-07 01:16, 249 lines) in the private main checkout. The `.tex` copies found in the research folders are older (27 November, title page only) and were not used. All attendee-facing strings live in `frontend/src/icde/copy.ts`; internal identifiers and API fields are unchanged.

**Final-source status:** the manuscript was being edited on the day of this work. If a newer source changes a section title, only `copy.ts` needs to follow. `A34` checks the active interface against the terms below.

## Mapping

| UI term (where) | Manuscript source (paper.md line) |
|---|---|
| **OMNIA+** (landing title, header) | title and abstract (l.50) |
| **Interactive LLM-Based Knowledge Graph Completion System** (landing subtitle) | user-specified subtitle (spec §5); not a manuscript sentence |
| Stage 1 **Candidate Generation** (stepper, inspector) | System Overview, four components "candidate generation, structural filtering, semantic validation, and graph refinement through user feedback" (l.85); `\subsection{Candidate Generation Module}` (l.94) |
| Stage 2 **Structural Filtering** | l.85; `\subsection{Structural Filtering Module}` (l.110) |
| Stage 3 **Semantic Validation** | l.85; `\subsection{Semantic Validation Module}` (l.113) |
| Stage 4 **Interactive Validation** | `\subsection{Interactive Validation Interface}` (l.117) |
| **Knowledge Graph Refinement** (title of the original/refined comparison) | "graph refinement through user feedback" (l.85), "graph refinement interface … comparison before and after the review" (l.140); title wording from the spec |
| **Original KG** / **Refined KG** | "comparison before and after the review shows the resulting changes to the KG" (l.140) |
| **Accept**, **Reject**, **Uncertain**, **Correct** | l.140 (four feedback options) |
| **candidate triple(s)**, **dashed edge** | l.71, l.131, l.133 ("its dashed edge in the graph") |
| **TransE distance**, **Filtering decision not recorded.** | l.133 "displays its TransE distance and the corresponding filtering decision, when available" |
| **Recorded verdict** (semantic) | l.134 "presents the recorded LLM verdict and answer" |
| **Guided scenarios**: 1. **Exploring and Validating Missing Candidates**, 2. **KG Refinement through User Feedback** | `\subsection` titles of the Demonstration Outline (l.129, l.139) |
| **Experimental Evaluation** (header page) | `\section{Experimental Evaluation}` (l.163) |
| **Candidate Generation on Sparse Graphs**, **Embedding Adaptation from User Feedback** (evaluation sections) | `\subsection` titles (l.167, l.191) |
| **Refinement experiments** (recorded CoDEx-M adaptation runs) | l.191–195 (CoDEx-M, simulated acceptance/rejection from benchmark labels, 20,622 labelled test triples) |
| **Graph Explorer** / **Back to Workflow** | user request (replaces "Full screen"); not a manuscript term |
| **Precomputed experimental results.** | l.134 "Prepared results are distinguished from live execution" |

## Removed or replaced labels (absent from the active interface; checked by A29/A34)

| Old label | Replacement |
|---|---|
| Structural Validation | Structural Filtering |
| Graph Refinement (stage) | Interactive Validation (stage) / Knowledge Graph Refinement (comparison) |
| Full screen / Exit full screen | Graph Explorer / Back to Workflow |
| Session graph, Your graph completion | Refined KG |
| Regeneration track (simulated) | removed from the public interface |
| Start Knowledge Completion | Start |
| Free explore (as a permanent mode button) | normal mode; "Exit guide" only inside a guided scenario |

## Wording differences inside the manuscript (for the authors)

These are reported, not changed (the manuscript is out of scope):

1. l.133 calls stage 2 "the structural validation interface" while l.85 and l.110 call it Structural Filtering. The UI follows l.85/l.110.
2. l.140 calls stage 4 "the graph refinement interface" while l.117 titles it Interactive Validation. The UI uses Interactive Validation for the stage and Knowledge Graph Refinement for the comparison page.
3. l.134 describes "a context panel" with the triples retrieved through RAG and "recorded semantic examples". The archive records no retrieved context (`retrieved_context_recorded: false` for the nine datasets that have semantic records; CoDEx-L has no semantic record at all) and the supervisor asked to remove the semantic examples, so neither is shown. See `scientific-integrity.md`.
4. l.140 says uncertain candidates "are placed in a review queue". The demo counts them (Uncertain counter) and adds nothing; there is no separate queue view.
