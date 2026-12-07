# Final report — supervisor MIMOSA-inspired redesign

**Branch:** `feature/supervisor-mimosa-redesign` (worktree `omnia-demo-icde-local`)  
**Base:** `c37d53d` · **Rollback tag:** `backup/icde-pre-supervisor-redesign-20261207`  
**Archive:** `6250d0663c3e03ec` / `icde_archive_v3` · local `:8012`  
**Promotion:** **not performed** (awaiting explicit authorization)

## What changed

1. Manuscript-aligned copy (`copy.ts`) — Structural Filtering, Interactive Validation, Graph Explorer, scenario titles, Get Started 2/4.
2. Empty ordinary entry — no default dataset/entity/candidate; Start demo → `/icde?icde=1`.
3. Progressive disclosure (`visibility.ts`) — search → graph → candidates → selection-gated evidence/assessments.
4. Centered `WorkflowStepper`; removed permanent technical strip from primary chrome.
5. Structural/semantic progressive “Inspect assessment”; semantic primary UI stripped of supervisor-deleted sections.
6. Default method `V1` (OMNIA+); OMNIA comparison remains advanced/evaluation.
7. Graph Explorer rename with persistent expanded workspace (same React Flow mount).
8. Refined knowledge graph wording; adaptation kept separate from interactive review.
9. E2e + selector tests updated for empty boot and reveal flow; new redesign specs.

## Verified

| Check | Result |
|---|---|
| `npm run build` | PASS |
| Selector + visibility unit tests | **34** PASS |
| Playwright archive suite | **26** PASS (~19s) |
| Archive API pytest | **44** PASS |
| Screenshots | 23 PNGs under `screenshots/` |
| Archive health | OK, compute disabled |
| Public production | Untouched |

## Remaining limitations

- `MIMOSA_VIDEO_PENDING` — video/screenshots not in repo; principles taken from written spec.
- T25 partial (1920 / 200% zoom not re-captured).
- T29 partial (no formal perf baseline re-run).
- T30/T31 blocked (no preview promote; no live first-time attendee study).
- WD-singer showcase triple still lacks structural score (honest missing UI).

## Release recommendation

**Do not promote** until you authorize a Vercel preview against the current VPS archive, walk through both scenarios once on HTTPS, then approve production alias switch. Rollback path is the existing production deploy + git tag above.

## Presenter walkthrough (~5 min)

1. Cover → Get Started (20s)  
2. Select WD-singer → entity → neighborhood → Explore candidate triples → select Anoushka case (90s)  
3. Structural (missing OK) → Semantic concise verdict (60s)  
4. Interactive Validation → accept → View graph changes (90s)  
5. Scenario 2 / Evaluation for adaptation & matched budget (40s)

## Key paths

`frontend/src/icde/{copy,visibility,store,IcdeWorkspace,icde}.ts(x)`  
`frontend/src/icde/components/{WorkflowStepper,StepViews,ScopePanel,GraphToolbar,GuideBar,CandidatePanels,SummaryView,EvaluationView}.tsx`  
`frontend/src/pages/IcdePresentationEntry.tsx`  
`frontend/e2e-archive/icde-*.spec.ts`  
`docs/supervisor-redesign/*`
