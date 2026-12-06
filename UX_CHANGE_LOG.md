# UX_CHANGE_LOG — simple demo, full-screen graph and completion summary

Unchanged:
- the original cover;
- the Get Started page;
- the four research stages;
- the archive data;
- the scientific method, claims, title, authors and datasets.

All changes are inside the ICDE workspace (`frontend/src/icde/`) plus two additive read-only API routes.

## 1. Shell and wording

| Before | After |
|---|---|
| Header with dataset picker, explore-mode toggle, campaign / status strip, technical badges | `OMNIA+ \| dataset \| Guided scenarios ▾ \| Free explore \| Evaluation \| (i)`. The status strip, archive id, run ids and hashes moved into (i) → Data availability / Technical details |
| Disclosure repeated in several cards | One line next to the stage bar: "Explore precomputed results. Your review changes this session's graph only." |
| Seeds | Selected entities |
| Scope / committed scope | Graph region / Candidates starting in this region |
| top-B / top-200 | Top-ranked candidates, "#7" ranks, "stored #4209 (not top-ranked)" |
| Stored pool / P = 10000 | Stored candidates (the cap stays in tooltips and details) |
| L0 / L1 | Clustering evidence / Rule-based evidence (A0, V1 and S7 remain in technical details) |
| "Show archived candidates" | **Explore candidates** (loading text "Retrieving recorded candidates…" only during a real request) |
| Membership "OMNIA only" etc. | "Only in OMNIA's top-ranked results" (no claim that the other method could never generate it) |
| Missing labels shown twice | Canonical id once plus "label unavailable" |
| Dataset rows with five coloured state badges | One row per dataset: name · sparse/full · training-triple count · optional "Limited evidence"; full capabilities under (i) → Data availability |

## 2. Explorer (left)

Visible:
- search;
- Selected entities (chips, "clear all");
- Neighbourhood 1 / 2 / 3 hops;
- **Graph region**: Selected entities / Visible neighbourhood / Selected nodes (n);
- Explore / Update candidates.

Collapsed under **Advanced options**:
- direction;
- node and edge caps;
- view relation filter;
- reset, show hidden, undo navigation;
- endpoint policy;
- candidate population;
- candidate relation filter;
- run metadata.

## 3. Graph toolbar (one row, wraps on narrow screens)

`Explore` · `Candidates (n)` · `Original | Proposals | Evidence | Refined` · `Side by side` · `Fit` · `Return to region` / `Exit evidence` (while focused) · `Undo` · selection badge with **Use selected nodes** · `Explore candidates` · `More` (proposals drawn per method, labels, re-arrange, review overlay, starting view) · `Details` · **Full screen**.

## 4. Full-screen graph workspace (new)

- The same mounted workspace becomes a fixed layer (`.icde-expanded`, `100dvh`, safe areas). The native Fullscreen API is also requested on click, with CSS as the fallback.
- Compact header (dataset, stage, region, Exit full screen) and compact stage bar with Previous / Next.
- Explore, Details and Candidates are drawers. They start closed, open on demand and sit below the toolbar, so the toggles stay usable.
- Escape closes an open dialog or menu first, then leaves full screen. Escape inside a text field is left to the field.
- Focus, page scroll and the body scroll lock are restored on exit. Leaving for the Evaluation page exits full screen.
- Available in all four stages and on the completion summary.

## 5. Candidate list (bottom drawer)

- Method switch Both / OMNIA / OMNIA+.
- Plain count line: "N top-ranked candidates · both methods · only OMNIA · only OMNIA+". For stored candidates the membership is marked "in the top-ranked lists: …".
- Visible: membership filter, search, and the stage coverage filter ("Only with a recorded structural score" / "… semantic verdict"). Other filters sit under **More filters**.
- Stale banner **"Region changed — update candidates"** with an Update button. The old list stays visible and marked.
- Empty state: "No stored candidates for this region and filter. Try a larger region, another entity or the stored candidate pool."

## 6. Stage inspectors (right)

| Stage | Contents |
|---|---|
| Generation | Membership, recorded rank, "Why was it proposed?" (rule-based / clustering evidence, "Show in graph"), technical details collapsed. **No review buttons**: Accept / Reject / Uncertain / Correct appear only in Graph Refinement |
| Structural | Recorded TransE distance (raw value) and "Lower distance = more structurally plausible. This is a raw model score, not a probability." **"Filtering decision not recorded."** The gauge / progress bar is removed; threshold, S7 rank, run and fingerprint sit under details. When missing: "No recorded structural score for this candidate", plus "View recorded structural examples" |
| Semantic | Verdict (Plausible / Implausible / Insufficient evidence) first, then "A model judgement recorded on HPC, not a confirmed fact." **"Retrieved context not recorded."** Raw response, exact prompt and model sit behind details; experiment details say top-40 OMNIA+, not gated by structural filtering |
| Refinement | Decision bar ("Your decision (this session only)"), session counts, **View completion summary**; exports, new or resume session, and revision under More |

## 7. Completion summary (new screen)

Opened from Graph Refinement ("View completion summary", or "Completion summary" in place of Next on the last stage). It contains:

1. **Your graph completion** — subtitle; dataset, region, and the population in plain words.
2. **Four cards**:
   - Original observed facts ("Observed triples in this view");
   - OMNIA proposals;
   - OMNIA+ proposals;
   - Your added relationships (in / outside the region).
3. **Graph comparison**:
   - Original vs your refined graph (default, side by side), or Compare OMNIA / OMNIA+;
   - Show only differences; Side by side / Overlay; draw K; Fit; Full screen;
   - an explicit "Drawing x of N" caption and a legend.
4. **Proposals in this region**: stacked horizontal bars (shared plus only-this-method, same scale, numeric labels), with **Show as table**.
5. **Your review** row: decisions, kept apart from unique added relationships.
6. **Changes**:
   - tabs New relationships / OMNIA+ only / OMNIA only / Both methods / Review decisions, with paging and search;
   - a row reveals the exact edge and shows its recorded rank, structural / semantic record, decision and note;
   - corrections link the original proposal to its replacement.
7. **Export JSON / CSV**: regional diff with fingerprint and archive id.
8. Next actions:
   - **Explore another region** / **Back to review** (the session is kept);
   - See benchmark evaluation;
   - Explore recorded feedback experiments (CoDEx-M).

## 8. Guided scenarios

- **Scenario 1** (WD-singer). Steps:
  1. Opens on the original graph: "Choose an entity or explore its neighbours".
  2. Explore candidates.
  3. Show evidence.
  4. Structural.
  5. Semantic.
  6. Review.
  7. Completion summary.

  At the structural step a link opens the separate NELL23K "complete-chain" example, labelled as a different candidate with independent assessments.
- **Scenario 2** (CoDEx-M): review → completion summary → recorded feedback experiments.
- When the attendee navigates away, the bar shows "Scenario paused" and offers **Resume guide**. A step text never describes another screen.
- Free explore uses the same code. Switching never resets the region unless asked.

## 9. Mobile (≤ 1023 px)

- Graph first, with a bottom tab bar: Details / Candidates / Search & region.
- Stage selector as a dropdown.
- Guide text takes the full width on its own line.
- No horizontal page scroll at 390 px. Full screen and the summary work.
