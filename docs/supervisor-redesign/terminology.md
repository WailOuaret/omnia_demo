# Terminology inventory (manuscript-first)

**Source:** attached `paper.md` (IEEE ICDE 2027 demo manuscript). Review-colored macros and commented blocks ignored. Status: **ALIGNED** against this attachment.

| Exact LaTeX term | Source | UI label | Old strings replaced | Status |
|---|---|---|---|---|
| Candidate Generation Module | §System Overview / `\subsection{Candidate Generation Module}` ~L94 | Candidate Generation | Candidate Generation (kept) | OK |
| Structural Filtering Module | `\subsection{Structural Filtering Module}` ~L110 | Structural Filtering | Structural Validation | OK |
| Semantic Validation Module | `\subsection{Semantic Validation Module}` ~L113 | Semantic Validation | Semantic Validation (kept) | OK |
| Interactive Validation Interface | `\subsection{Interactive Validation Interface}` ~L117 | Interactive Validation | Graph Refinement (stage chrome) | OK |
| graph refinement / refine the KG | Intro + Interactive Validation | Refined knowledge graph (outcome) | session's graph / session graph | OK |
| Exploring and Validating Missing Candidates | `\subsection{…}` ~L129 | Scenario 1 title | A sparse-graph proposal… | OK |
| KG Refinement through User Feedback | `\subsection{…}` ~L139 | Scenario 2 title (title case) | Review and refinement… | OK |
| Experimental Evaluation | `\section{Experimental Evaluation}` ~L163 | Experimental Evaluation / Evaluation | Evaluation (short nav OK) | OK |
| Candidate Generation on Sparse Graphs | §Eval ~L167 | Evaluation section heading | — | OK |
| Embedding Adaptation from User Feedback | §Eval ~L191 | Feedback-driven embedding adaptation | Recorded feedback experiments (detail OK) | OK |
| Accept / Reject / Uncertain / Correct | Interactive Validation ~L118 | same | same | OK |
| Explore candidates (demo outline) | Demo ~L130 | Explore candidate triples (button) | Explore candidates | OK |
| Get Started step 2 (supervisor) | Spec §4 | Explore candidate triples — **Inspect missing triples.** | Explore candidate relations… | OK |
| Get Started step 4 (supervisor) | Spec §4 | Refine the knowledge graph — review + separate refinement experiments | session's graph wording | OK |
| Full screen | Spec §7 / user | Graph Explorer | Full screen | OK |
| Exit Full Screen | Spec | Back to Workflow | Exit full screen | OK |
| A0 / V1 | Internal | OMNIA / OMNIA+ | A0/V1 hidden on primary UI | OK |
| L0 / L1 | Internal provenance | Clustering / two-hop relational rules | L0/L1 jargon off primary | OK |
| seeds / scope | Internal | Selected entities / Region of interest | seeds/scope off primary | OK |
| Fit | Spec | Fit graph | Fit | OK |

**Note:** Demo outline once says “structural validation interface” (~L133) while the module heading is Structural Filtering. UI uses **Structural Filtering** per module heading + specification.
