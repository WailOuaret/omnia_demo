# DEMO_WALKTHROUGH_SIMPLE — presenter script (about 6–8 minutes)

Start at `/paper-demo` (public URL after deployment, or locally `http://127.0.0.1:8011/paper-demo` with `python scripts/run_archive_server.py --port 8011` after `npm run build` in `frontend/`).

Everything shown comes from results already computed on HPC. Nothing is generated, scored or judged live. Say this once: "Explore precomputed results. Your review changes this session's graph only."

## Scenario 1 — WD-singer (sparse): from the original graph to your completed graph

1. **Cover → Start Knowledge Completion → Get Started → Start demo.** The workspace opens on Candidate Generation with the *original* graph around Anoushka Shankar. Guide bar: "Choose an entity or explore its neighbours".
   - Optional: right-click a node → *Expand neighbours…* to show exact relation / direction groups and paging. Or Ctrl-click two nodes → **Use selected nodes**.
2. **Explore candidates** (guide button, or the left panel).
   - Dashed edges are recorded proposals for this region (candidates starting in this region, top-ranked).
   - The guided case is selected: Anoushka Shankar → P22 → Ravi Shankar. It is *only in OMNIA+'s top-ranked results*, at rank #7.
   - Point at the list counts: both methods / only OMNIA / only OMNIA+.
3. **Show evidence.**
   - The recorded rule (x —sibling→ z —P22→ y ⇒ x —P22→ y, confidence 0.585, support 83) and its real observed path are highlighted, with the rest of the graph dimmed.
   - Say: "a rule is a statistical pattern, not proof."
   - Clustering evidence is marked *reconstructed* (the run did not save cluster membership).
4. **Full screen** (toolbar).
   - The same graph, same positions and same camera, now filling the screen. Drag a node and pan.
   - Open *Details* or *Explore* as drawers when needed. **Esc** returns.
5. **Structural Validation.** Same triple, same graph.
   - This case has **no recorded structural score**, shown as unavailable, not as a rejection.
   - Optional: "Another example with every recorded assessment" opens the NELL23K complete-chain example. It is a different candidate whose structural and LLM records are independent, not one gated pipeline. There the raw TransE distance is shown with "lower = more plausible" and "Filtering decision not recorded".
6. **Semantic Validation.** Recorded verdict **Plausible**.
   - "A model judgement recorded on HPC, not a confirmed fact."
   - "Retrieved context not recorded."
   - Open *Raw response* only if asked.
7. **Graph Refinement.** In Details: **Accept** (or Reject / Uncertain / Correct…). The accepted edge turns solid green. Only this session changes.
8. **View completion summary.**
   - Cards: original observed facts in this view · OMNIA proposals · OMNIA+ proposals · your added relationships.
   - Default: **Original vs your refined graph**, side by side. The one new relationship is the difference. Tick *Show only differences*.
   - Switch to **Compare OMNIA / OMNIA+**: same positions, both panes pan together. The chart below shows shared vs method-only proposals on one scale, with *Show as table*.
   - **Changes → New relationships**: click the row to reveal the edge and see its recorded rank and assessments.
   - Say: "These are proposal counts for this region and your review — not accuracy. Accuracy is on the Evaluation page."
9. **Explore another region** (the session is kept), or **See benchmark evaluation**.

For a larger comparison, use Free explore → WD-singer → Visible neighbourhood → Advanced options → "touches region" and "Stored candidates" → Update candidates → summary. Recorded counts: 1,853 OMNIA, 1,881 OMNIA+, 1,852 shared.

## Scenario 2 — CoDEx-M review → summary → recorded adaptation

1. **Guided scenarios ▾ → 2.** A recorded CoDEx-M proposal is selected in Graph Refinement (James LaBrie → country of citizenship → United States of America).
2. Review it (Accept / Reject / …). The guide offers **View completion summary**: before vs after for this session. A rejection removes nothing from the original graph.
3. **Recorded adaptation experiments.**
   - Archived CoDEx-M feedback runs; negative outcomes stay selectable in the "Archived run" list. The default record: official AP 0.6654 → 0.6760 (+1.05 pp), 100-review batch, seed 42.
   - Say: "Your session did not produce or change these records; nothing is trained here."

## If something is slow or missing

- **The archive service is waking up:** the workspace shows the loading or error state with *retry*. There is never a fake progress bar or a mock fallback.
- **Missing structural or semantic records:** they are shown as unavailable. Choose another candidate or continue to the review.
- **Full screen refused by the browser:** the expanded CSS view still fills the window. Esc leaves it.
