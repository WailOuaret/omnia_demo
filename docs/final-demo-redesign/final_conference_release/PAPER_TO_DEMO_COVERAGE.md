# Paper-to-demo coverage (F09)

Manuscript: ICDE 2027 Demonstrations Track draft supplied 2026-12-08. No manuscript edits.

| Manuscript claim | Interface / backend | Evidence | Status |
|---|---|---|---|
| Candidate generation via clustering | Generation stage + provenance (Clustering) | sequential generation evidence in archive layer | VERIFIED_RECORDED |
| Two-hop relational rules with support/confidence | Generation provenance Rule + support/confidence | sequential generation + rule paths | VERIFIED_RECORDED |
| Combine clustering + rules; origin clustering/rules/both | Origin line on candidate | sequential/provenance fields | VERIFIED_RECORDED |
| Structural filtering with TransE | Structural Filtering stage | sequential T4 distances + τ | VERIFIED_LIVE (served) |
| Semantic validation with RAG + LLM verdict/explanation | Semantic stage + retrieved triples panel | 903 retained records with retrieved_triples + raw | VERIFIED_LIVE (served) |
| Interactive Accept/Reject/Uncertain/Correct | Graph Refinement decisions | session API | VERIFIED_LIVE |
| Original vs refined KG | View refined knowledge graph | SummaryView | VERIFIED_LIVE |
| Feedback adapts TransE; unreviewed scores/ranks change | Embedding Adaptation view | Local `calibrated_signed` F06 smoke; recorded Table II in Evaluation | VERIFIED_RECORDED / LOCAL_LIVE; public live BLOCKED |
| Uncertain excluded from adaptation | adaptation.learn contract | F05 crosswalk + F06 | VERIFIED_LOCAL |
| LLM not fine-tuned | health compute_disabled; adaptation docstring | health + code | VERIFIED_LIVE |
| Table I sparse generation numbers | Experimental Evaluation | preserved UI numbers | VERIFIED_RECORDED |
| Table II AP rows | Experimental Evaluation | preserved | VERIFIED_RECORDED |
| Batch cohort without requiring triple selection | Next advances cohort | store.advanceFrom* | VERIFIED_LIVE |
| Prepared results disclosure | UI.disclosure | copy.ts | VERIFIED_LIVE |
| Neighbourhood 1/2/3 hops | Neighbourhood control | ScopePanel | VERIFIED_LIVE |
| Occupation shared-entity demo example | CoDEx-M guided / recorded | needs named prepared case in walkthrough | PARTIAL |

## Wording discrepancies (for coauthors; not edited)

1. Paper subsection title “User Feedback and Refinement” vs UI stage label “Graph Refinement”.
2. Paper still narrates selecting one candidate of interest; UI primary flow is batch cohort with optional inspection.
3. Paper RAG described as embedding similarity; sequential campaign uses structured/graph retrieval — do not claim exact MPNet/FAISS reproduction.
4. Live session adaptation method is `calibrated_signed`; Table II method is `feedback_plus_score_distill_no_replay` — must stay distinct in speech.
