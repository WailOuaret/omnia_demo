# Final report — OMNIA+ ICDE final demo redesign

**Status: READY FOR RELEASE APPROVAL** (production not promoted)

## What changed

The always-mounted supervisor-redesign dashboard (`9c999bc`) was replaced by a single progressive-disclosure workspace. Attendees see one instruction and one primary action per state; scientific panels mount only when their inputs exist; Graph Explorer expands the same graph in place; Interactive Validation and recorded adaptation stay separate; no public compute or simulated regeneration.

Primary sources (worktree `omnia-demo-icde-local`, branch `feature/final-demo-redesign`):

| Area | Files |
|---|---|
| Copy / terms | `frontend/src/icde/copy.ts`, `docs/final-demo-redesign/terminology.md` |
| Visibility / phases | `frontend/src/icde/visibility.ts`, `store.ts`, `IcdeWorkspace.tsx` |
| Entry | `frontend/src/pages/IcdePresentationEntry.tsx` |
| Stages / graph | `components/StepViews.tsx`, `CandidatePanels.tsx`, `IcdeGraph.tsx`, `GraphToolbar.tsx`, `ScopePanel.tsx`, `SummaryView.tsx`, `RefinementView.tsx`, `EvaluationView.tsx`, `WorkflowStepper.tsx`, `GuideBar.tsx` |
| Tests | `frontend/e2e-archive/icde-final-demo.spec.ts`, `icde-final-regression.spec.ts` (R01–R15) |
| Evidence | `docs/final-demo-redesign/**` |

Baseline protected by tag `backup/icde-pre-final-redesign-20261207` → `9c999bc`. Backend and archive bytes unchanged (`archive_id 6250d0663c3e03ec`).

## Verification (this machine)

| Gate | Result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `vite build` (ICDE interactive + static demo) | exit 0 |
| Unit selectors | 49 passed |
| Archive API pytest | 90 passed; related API suite 33 passed |
| Playwright A01–A35 + R01–R15 | green on archive `:8012` (R15 re-verified after resume; full suite in `test-results/e2e-list.txt`) |
| Archive checksum | 70/70 files match `archive_manifest.json`; research tree hash identical to baseline |
| Network audit | 0 external hosts, 0 forbidden compute paths (`network-audit.json`) |
| Contrast audit | 0 WCAG failures (`contrast-audit.json`) |
| Performance | measured baseline vs final (`performance.json`) |

Acceptance matrix: `acceptance-matrix.md` — A01–A37 PASS; A38 NOT RUN (no participant); A39 PARTIAL (preview/promote pending authorization).

## Five-minute demo walkthrough (real identifiers)

1. Open `/paper-demo` → **Start** → **Start demo**.
2. Dataset **NELL23K** → search **flowers** → select entity `concept:flowers` (label flowers).
3. **Explore candidate triples** → select candidate `flowers → insects` (chain through bugs in provenance).
4. Inspect structural filtering, then semantic validation → **Accept**.
5. **View graph changes** (Original vs Refined) → open refinement experiments / **Experimental Evaluation** as needed.
6. Optional guided: Scenario 1 (NELL23K) or Scenario 2 (CoDEx-M) from Get Started; pause/exit keep state.

## Scientific caveats

- Results are archive reads only; compute is disabled on the service.
- Missing tracks (e.g. CoDEx-L structural/semantic) are stated, never invented.
- WN18RR prompts that dropped leading zeros are disclosed next to the verdict.
- Small signed metric changes keep their sign when rounded (`-0.00` vs `0.00`).

## Deployment / promotion

| Item | Value |
|---|---|
| Production today | still baseline `dpl_C4EQMMQYbE5piu1TPhyUoHCBegSH` @ `https://omnia-plus-demo-lac.vercel.app` |
| This revision | local build + archive e2e only in this session; **no production promote** |
| Rollback | `rollback.md` |
| Recommendation | Deploy a Vercel **preview** of `feature/final-demo-redesign`, re-check `/paper-demo` + `/api/icde/archive/v1/health` over HTTPS, then promote only with explicit approval |

## Blockers for promote

1. Authorized Vercel preview of this branch not yet created/verified in this continuation session (A39).
2. Optional: first-time attendee walkthrough (A38) when a participant is available.

No other critical gates remain for a preview. Do not announce production until A39 is closed on the preview URL.
