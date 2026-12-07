# Acceptance matrix (A01–A39)

Runtime evidence is required for PASS. Code inspection alone is not enough. Browser results live in `test-results/e2e-list.txt` / `e2e-results.json` (A01–A35, R01–R15 against the archive on `127.0.0.1:8012`). Screenshots are under `screenshots/`. Unit: `frontend/scripts/test-icde-selectors.mjs` (49 pass). API: `test-results/api-pytest.txt` (90 + 33 pass). Archive integrity: `test-results/archive-checksum.txt` (70/70).

| ID | Result | Evidence | Unresolved |
|---|---|---|---|
| A01 | PASS | `icde-final-demo.spec.ts` A01; `landing--*.png` | — |
| A02 | PASS | A02; `get-started--*.png` | — |
| A03 | PASS | A03 (also asserts no scientific request before dataset); `workspace-empty--*.png` | — |
| A04 | PASS | A04 + R02; `dataset-selected--*.png` | — |
| A05 | PASS | A05 | — |
| A06 | PASS | A06; `observed-graph--*.png` | — |
| A07 | PASS | A07 | — |
| A08 | PASS | A08; `candidates-no-selection--*.png` | — |
| A09 | PASS | A09; `candidate-evidence--*.png` | — |
| A10 | PASS | A10 | — |
| A11 | PASS | A11 | — |
| A12 | PASS | A12 | — |
| A13 | PASS | A13 + R01; `graph-explorer--*.png` | — |
| A14 | PASS | A14; `one-node-incoming--*.png` | — |
| A15 | PASS | A15; R13 | — |
| A16 | PASS | A16; R11 | — |
| A17 | PASS | A17 | — |
| A18 | PASS | A18; R05; `advanced-dialog--*.png` | — |
| A19 | PASS | A19; `structural-available--*.png` | — |
| A20 | PASS | A20 + A20 WN18RR; `semantic-result--*.png` | — |
| A21 | PASS | A21 | — |
| A22 | PASS | A22; `review-before--*.png`, `review-after--*.png` | — |
| A23 | PASS | A23; network audit | — |
| A24 | PASS | A24/A25; `summary-additions--*.png` | — |
| A25 | PASS | A24/A25 (zero and non-zero additions); R14 | — |
| A26 | PASS | A26; `adaptation--*.png` | — |
| A27 | PASS | A27; `evaluation--*.png` | — |
| A28 | PASS | A28 Scenario 1 + 2; `guided-scenario-*.png`, `free-mode--*.png` | — |
| A29 | PASS | A29 | — |
| A30 | PASS | A30 + R12 + R15 (explicit resume, lost review) | — |
| A31 | PASS | A31; `backend-error--*.png` | — |
| A32 | PASS | A32 × 6 viewports (390/768/1280/1440/1920 + 640×360 zoom stand-in); screenshot grid | 200% zoom covered in screenshot capture script and selected `*-zoom200.png`; dedicated browser zoom assertion not separate from overflow suite |
| A33 | PASS | A33; `test-results/contrast-audit.json` (0 failures) | — |
| A34 | PASS | A34; `terminology.md` | Latest camera-ready LaTeX not re-fetched this run; mapping uses the available manuscript lines already inventoried |
| A35 | PASS | A35; `test-results/network-audit.json` (0 external, 0 forbidden) | — |
| A36 | PASS | `build-typecheck.txt` (tsc 0, vite build 0); unit 49; API 123; e2e A+R green; archive checksum identical to `9c999bc` bytes for research files; legacy routes R08 | Full e2e count after R15: see latest `e2e-list.txt` |
| A37 | PASS | `test-results/performance.json` (same machine, baseline vs final pageLoads) | — |
| A38 | NOT RUN | No first-time attendee available. Fresh-context heuristic walkthrough used instead: landing → Start → Start demo → NELL23K → flowers → explore → select → structural → semantic → accept → summary → experiments → evaluation (A28/A35 + screenshot set). | Record real attendee friction when a participant is available |
| A39 | PARTIAL | Local archive HTTPS not applicable (localhost); production-like path verified locally on `:8012` with final `dist` assets. Production alias left untouched. Rollback documented in `rollback.md`. Preview promotion not executed in this session (no release authorization). | Create/verify Vercel preview of this branch, then mark PASS and set promotion status |

## Regression (R01–R15)

All PASS on the archive service. R15 added at the stop point of the prior session and re-run after resume (`test-results/r15-run.log`: 1 passed, 2.7s). Full suite re-run recorded in `e2e-list.txt`.
