# OMNIA+ demo: presenter walkthrough

**Setup**

- URL: <https://omnia-plus-demo-lac.vercel.app/icde?icde=1> (production).
- Duration: about 8 minutes for the full path; each part can be shown alone.
- Before you start: open the page once, check that the dataset menu lists WD-singer and NELL23K, then press **Home**.
- Every number below was verified in the browser audit (`BROWSER_TEST_RESULTS.json`).

## What to say first (20 s)

"OMNIA+ completes a sparse knowledge graph in four stages:
1. propose missing triples by clustering and by two-hop rules;
2. filter them with TransE;
3. let an LLM judge the remaining ones with retrieved facts;
4. let you decide.

Assessments come from recorded experiments; your review decisions are live."

## Path A: WD-singer, Moscow (main path)

### 1. Candidate Generation

Choose **WD-singer**, then click **Moscow** in Suggestions (or search "Moscow") and press **Explore candidates**.

- **The three summaries.** OMNIA (clustering) 111, Two-hop rules 59, OMNIA+ 114. "OMNIA+ is the union; 56 candidates are found by both methods, so 111 + 59 − 56 = 114."
- **The filters.** All 114 · Clustering only 55 · Rules only 3 · Both methods 56.
- **A clustering candidate.** Choose **Clustering only**, then a candidate (for example *Vasily Smyslov — place of death → Moscow*).
  - The **blue** edges show the shared pattern.
  - The panel names the pattern, its size ("N entities share it") and how many members already have *place of death → Moscow*.
  - Use the cluster picker to switch to another supporting cluster.
  - Say: "OMNIA proposes the relation because entities with the same pattern already have it."
- **A rule candidate.** Choose **Rules only**, then a candidate: the **orange** path is the two-hop rule. Under **Both methods** a candidate opens on its blue clustering evidence; press **Highlight on graph** on the *Two-hop rule* card to switch to the orange path.
  - Open *Rule details*: the expression r1(x,z) ∧ r2(z,y) ⇒ r3(x,y), the recorded support and the recorded confidence.
  - Say: "Confidence is how often the rule held on observed paths, not the probability that this candidate is true."

Press **Next: Structural Filtering** (selection is optional; Next always moves the whole population).

### 2. Structural Filtering

- Summary: 114 candidates · retained 112 · filtered out 2; threshold τ = 5.844.
- **Graph colours.** Observed triples are thin grey, retained candidates green dashed, filtered-out candidates red dashed.
- Choose **Filtered out (2)**, then *Jan Hřímalý — place of death → Moscow*. The panel shows d = 6.009 ≥ τ, so it is filtered out, and its edge becomes thicker dark red.
- Choose **Retained**, then any candidate: d < τ, and its edge becomes thicker dark green.
- Say: "τ was chosen on validation data. It is a coarse filter, not a probability." The ⓘ button next to τ explains this.

### 3. Semantic Validation

- Summary: 112 retained candidates · plausible 88 · implausible 24 · uncertain 0. Only retained candidates were sent to the LLM.
- Choose **Plausible**, then *Maria Maksakova, Sr. — place of birth → Moscow*.
  - "Retrieved KG facts given to the LLM" shows the two nearest observed facts.
  - "LLM explanation" is shown separately.
- Say: "A plausible verdict is not an acceptance. Only your review adds a triple."

### 4. Graph Refinement

- Review queue 112 · pending 112 · decided 0.
- Accept one candidate: its edge turns **solid green**. Reject another: muted red dashed. Counts show pending 110 · decided 2.
- **Undo** removes the last decision. **Open summary** shows the refined graph and lets you export it as JSON or CSV.

## Path B: the LLM can be wrong (Argentina, 1 minute)

Search **Argentina** and explore (26 candidates; retained 24, filtered out 2; plausible 14, implausible 10).

- Go to Semantic Validation → **Implausible**, then *Argentina — diplomatic relation — Belgium*.
  - Rule: diplomatic relation(x,z) ∧ diplomatic relation(z,y) ⇒ diplomatic relation(x,y).
  - d = 4.730 < τ, so it was retained.
- The recorded LLM explanation says Argentina and Belgium have no diplomatic relations. That is false.
- Say: "This is why the human decides." In Graph Refinement, **Accept** it.

## Path C: NELL23K (optional, 1 minute)

Choose **NELL23K**, then search **window (buildingfeature)**: 17 candidates; rules only 1, both 16.

- Show the orange rule path.
- Structural: retained 11, filtered out 6.
- Semantic: 11 implausible.
- Say: "On NELL23K most candidates are filtered out (1,703 of the 2,000 prepared), and the LLM rejects many of the rest."

## Path D: adaptation (recorded, 1 minute)

**Evaluation → Adaptation.**

- These are the recorded CoDEx-M results of updating TransE from accepted (positive) and rejected (negative) reviews.
- The scores and ranks of the same unreviewed candidates are shown before and after the update.
- The live update runs locally, not in the public demo, which serves recorded results only. See `EMBEDDING_ADAPTATION_VERIFICATION.md` if asked.

## If something goes wrong

| What you see | What it means / what to do |
|---|---|
| "The candidate triples could not be read … Retry" | The server did not answer; this is not "zero candidates". Press **Retry**. |
| "No candidate triple involves this entity in the demo's prepared candidate set" | True zero: the demo uses 2,000 prepared candidates per dataset. Pick a suggested entity. |
| "All N candidates were filtered out … none was sent to the LLM" | Correct for that entity (for example Wendy Wilson). Go back or pick another entity. |
| The graph looks crowded | **Fit graph**; the counts line shows "N of M candidate triples drawn". |
| Need to restart | **Start over** (keeps the dataset) or **Home**. |
| Phone or tablet | It works at 390 px wide, but present on a laptop. |

## Words to avoid

Do not say "probability" for TransE or rule confidence, "confirmed" for LLM verdicts, or "live training" for the public demo.
