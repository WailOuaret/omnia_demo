# Demo walkthrough V3 — recorded HPC results only

For the presenter: the two ICDE scenarios on archived results. No internet, GPU, Ollama or model weights are needed, and nothing is generated, scored, judged or trained during the demo.

## Start (one process)

```powershell
cd "C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local"
python scripts/run_archive_server.py --port 8011        # archive-only service, loopback only
```

Open **http://127.0.0.1:8011/icde?icde=1**. The same process serves the built frontend; rebuild it only after code changes (`cd frontend; npm run build`).

Health check: http://127.0.0.1:8011/api/icde/archive/v1/health must show `"mode":"archive"`, `"compute":"disabled"`, `"status":"OK"` and an empty `loaded_research_or_model_modules`.

If the archive is missing or changed, the page says so. Rebuild it offline with `python scripts/build_icde_archive.py` (preparation only) and restart the service.

## Screen

- **Header:** dataset picker (with per-track availability), **Recorded HPC results** (click for archive id, campaign and integrity), **Free explore**, Scenario 1, Scenario 2, Evaluation, Presenter (Esc exits).
- **Stages:** Candidate Generation, Structural Validation, Semantic Validation, Graph Refinement. Below them: recorded evidence line + archived population sizes (top-B / S7 pool / LLM top-40 / adaptation).
- **Left:** explorer — search, seeds, the observed graph view, and "Explore archived candidates for this region".
- **Centre:** graph explore modes (**Overview** hub sample · **Entity** neighbourhood · **Completion** candidates), toolbar, EdgeKind legend toggles, lower candidate table with server filters.
- **Right:** inspector for the active stage.
- **URL:** `dataset`, `stage`, `explore=free|guided`, `graph=overview|entity|completion`, `scenario=1|2`, `page=evaluation`.

## Scenario 1 — explore and validate missing candidates (WD-singer, sparse)

1. Press **Scenario 1**. The app opens WD-singer, seeds Anoushka Shankar and loads the archived top-200 rows for that head. It selects Anoushka Shankar —P22→ Ravi Shankar, chosen because it has a recorded rule, a recorded LLM trace and labelled endpoints.
   - *Say:* "These are candidates the HPC run already produced; we only filter them by the region I chose, keeping their global ranks."
2. Inspector: "Only in OMNIA+'s archived top-200", OMNIA+ global #7, "source L0+L1". Then the recorded rule sibling ∘ P22 ⇒ P22: confidence 0.585, support 83.
   - Press **Focus on graph**: the observed path Anoushka → Q3482622 → Ravi Shankar is highlighted and the rest is dimmed.
   - *Say:* "A rule is a statistical pattern, not proof."
3. Right-click a node with a **+n** badge → **Preview expansion…**, tick relations, **Add**. Exact counts are shown; existing nodes keep their place.
4. **Structural Validation:** the candidate keeps "not recorded". The campaign saved TransE only for its S7 pool, and 0 of the 200 OMNIA+ top-200 on WD-singer are in it.
   - Press **Browse the recorded structural sample** and pick a row: recorded distance and threshold; the keep decision is "not recorded for this row".
   - **← back** returns to the candidate.
5. **Semantic Validation:** the recorded mistral verdict, the exact prompt and the raw answer.
   - *Say:* "A model judgement, not a fact; the prompt carried identifiers only."
6. Free exploration: search any entity (try "Nena": two singers, two ids), choose **Displayed**, **head or tail** and **stored pool**, then **Show archived candidates**. Compare OMNIA and OMNIA+ (overlay, or **side by side** with synchronized views).

## Scenario 2 — refine the graph through feedback (CoDEx-M)

1. Press **Scenario 2**. The app opens CoDEx-M at Graph Refinement with James LaBrie —country of citizenship→ USA selected and an empty review session for this tab.
2. **Accept** it, then pick other rows and **Reject**, **Uncertain** and **Correct…** (the correction is vocabulary-checked and "attendee-confirmed").
   - Graph views: **Review overlay** shows green additions, red dotted rejections and amber uncertain rows. **Refined** shows only observed edges plus unique accepted additions.
   - **Undo**, **Reset…** (with confirmation) and **Export JSON/CSV** are available.
   - *Say:* "Your decisions change only this session's graph."
3. Lower panel → **Recorded adaptation (HPC)**. The default is the corrected-protocol run, seed 42, distill, 100 labelled reviews: AP 0.6654 → 0.6760 (+1.05 pp) on the official CoDEx-M test, recomputed from the recorded scores.
   - Show the review batch, probe statistics and largest probe moves (slope chart).
   - Choose a declining run (e.g. accepted-only, −1.86 pp) or a control (frozen, matched replay-only).
   - *Say:* "Recorded HPC runs; your clicks did not produce them."
   - The selection-lock aggregate (+3.80 pp, `calibrated_signed`) is shown as aggregate-only; its per-triple data is not on this machine.
4. **S7 regeneration track:** simulated labels, residual re-ranker NOT_FITTED. It is a separate experiment, not TransE adaptation.

## Evaluation

**Evaluation** shows 10 matched pairs: OMNIA+ is higher on 7 and lower on 3 (NELL23K, FB15K-237-50, FB15K-237 = 0, a recorded zero).

- The **sparse** filter gives 5 pairs: 3 higher, 2 lower.
- Hover or tab to a row for exact values, eligible denominators and run ids.
- One seed; no confidence intervals are claimed. CoDEx-L S7 is missing, not zero.

## If something goes wrong

| What you see | Meaning | Do |
|---|---|---|
| "The local archive service is not reachable" | Service not started or stopped | Run the start command, press **retry** |
| Integrity problem badge, or a dataset marked integrity failed | An archive or imported file changed | Pick another dataset; rebuild the archive afterwards |
| "not recorded" / "missing in archive" | The HPC run did not save that result | Say so; browse the recorded sample track instead |
| A region has no archived candidates | The recorded outcome for that scope | Widen the scope (displayed, head or tail, stored pool) |
