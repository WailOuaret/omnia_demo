# Workflow state transitions

## Ordinary free exploration

| State | Visible | Hidden / not fetched |
|---|---|---|
| Fresh `/icde?icde=1` | Dataset picker, empty Get Started, stepper | Graph, candidates, evidence, scoped graph APIs |
| Dataset chosen | Entity search, suggestions (no auto-pick) | Candidates / evidence |
| Entity selected | Observed neighborhood graph, region controls, Explore candidate triples | Proposal edges until commit |
| Explore candidate triples | Candidate list (OMNIA+ default), loading then rows/empty | Auto-selected candidate; “Why proposed?” |
| Candidate selected | Matching evidence inspector; graph highlight | Review controls (until Interactive Validation) |
| Structural Filtering | Selected triple + Inspect structural assessment | Semantic verdict until that stage |
| After inspect structural | Recorded distance/threshold or honest missing | Invented keep/filter |
| Semantic Validation | Inspect → concise verdict (+ short rationale if recorded) | Raw prompt, examples button, verbose RAG claims |
| Interactive Validation | Accept / Reject / Uncertain / Correct | Automatic training |
| View graph changes | Original KG vs Refined KG comparison | Treating proposals as added facts |
| Inspect refinement experiments | Recorded CoDEx-M adaptation runs | Session feedback as training labels |

## Guided scenarios

1. **Exploring and Validating Missing Candidates** — WD-singer case; original graph first; Explore candidate triples on Next; selection-dependent evidence; structural may be missing for the showcase triple (independent NELL23K complete-chain offered).
2. **KG Refinement through User Feedback** — CoDEx-M; review + View graph changes + separate recorded adaptation.

Deep links may restore dataset/stage; scenario=`1|2` starts the guided script. Ordinary Start demo never auto-fills a dataset.

## Loading / empty / error

- Graph: “Loading graph…”
- Candidates: “Retrieving candidate triples…”
- Empty region: “No recorded candidate triples in this region.”
- Offline archive: boot error + Retry (no fabricated data)
