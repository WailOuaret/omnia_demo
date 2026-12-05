# Paper alignment notes (proposals only — the paper and Overleaf were not changed)

Wording changes needed so the ICDE demo paper matches what the presentation shows. Each needs the owner's and supervisor's review.

1. **Feedback step.** The current text says attendees "initiate an embedding update".
   - Proposed: "Attendees review candidates and refine a session copy of the graph; they then inspect archived feedback-adaptation runs (CoDEx-M, TransE) recorded on HPC, including controls and declines. No model is updated during the demonstration."
2. **Pipeline order.** Do not describe the archived campaign as a sequential pipeline in which the LLM validates only structurally accepted candidates.
   - The recorded LLM stage judged the top-40 OMNIA+ candidates in rank order, without a TransE gate.
   - TransE distances exist only for the S7 scoring pool: 11 of 1,800 OMNIA+ top-200 candidates over nine datasets. Only 3 candidates have generation, TransE and LLM records together.
3. **TransE keep/filter.** The saved rows do not carry the keep flag, and the recorded rule applied to them does not reproduce the runs' kept counts. Report distances and thresholds; avoid "filtered by TransE" claims for specific candidates.
4. **LLM context.** The recorded prompts carried provenance identifiers only; no retrieved graph context was saved. Avoid "graph-grounded RAG" for this campaign.
5. **Adaptation numbers.** Each figure must name its source run:
   - +1.05 pp for the corrected protocol, seed 42, distill, 100 reviews, official CoDEx-M test (retrospective);
   - the full range across the 30 corrected runs, −1.86 to +1.87 pp;
   - the V5 selection-lock aggregate of +3.80 pp (`calibrated_signed`, review seeds 42–44, on D_dev, different checkpoint), aggregate only;
   - the older +2.09 pp has no local source record.

   Do not mix these.
6. **Generation results.** Use the matched pairs in `icde_evidence/v3/archive/paper_results_matched.csv` (campaign `demo_readiness_20261201`, seed 42, B = 200, P = 10,000): OMNIA+ is higher on 7 of 10 datasets and lower on 3 (NELL23K, FB15K-237-50, FB15K-237, where OMNIA+ recovers 0).
   - On the five sparse datasets: 3 higher, 2 lower.
   - The rules-only arm exceeds OMNIA+ on CoDEx-M (48 vs 40) and CoDEx-S (24 vs 20).
   - The earlier paper numbers (e.g. WD-singer 4 → 27) come from another experiment and should not be mixed with these.
7. **Architecture figure.** Unchanged for now. Proposed later edits: a sparse 2-hop branch, a feedback-adaptation arrow drawn as "recorded runs", and a clear split between conceptual design and recorded demonstration.

## Graph exploration release (2026-12-05) — wording for author review (paper not edited)

- The "+2.09 pp" adaptation figure corresponds to the **V5b retrospective +2.095 pp** classification result (source: `omnia-plus-feedback-next/analysis/v6/SUPERVISOR_SUMMARY.md`). The demo shows recorded adaptation runs by exact name; it does not attribute this figure to visitor clicks.
- Suggested sentence for the demo section: "Attendees explore the observed training graph around any entity (paged, relation- and direction-specific expansion with exact counts), inspect the archived candidates of OMNIA and OMNIA+ with their recorded evidence, and review them in a private session; recorded embedding-adaptation results are inspected separately."
- Keep the correction already noted: "trigger an embedding update" → "inspect recorded embedding adaptation results".
