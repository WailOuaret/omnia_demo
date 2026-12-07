# Supervisor redesign — baseline (2026-12-07)

## Checkout

| Item | Value |
|---|---|
| Worktree | `C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local` |
| Branch (work) | `feature/supervisor-mimosa-redesign` |
| Base commit | `c37d53d` (simple-release U21 live) |
| Rollback tag | `backup/icde-pre-supervisor-redesign-20261207` |
| Untracked left alone | `icde_evidence/v3/release_smoke/`, `runtime_data/archive_sessions/`, preview evidence |

## Live deployment (verified before changes)

| Layer | Value |
|---|---|
| Public site | https://omnia-plus-demo-lac.vercel.app |
| Production deploy | `dpl_3o4fqiRhFYTWVmxhmFyyubZKyVQ9` |
| Archive API | Hostinger VPS `omnia-icde.179.198.195.101.sslip.io` |
| Health | `status=OK`, `archive_id=6250d0663c3e03ec`, `compute=disabled`, 10 datasets |
| Architecture | Vercel frontend → `/api/*` rewrite → VPS Docker `omnia-icde-archive:simple-release` |

## Current capabilities (preserve)

- Archive-only FastAPI reads; owner-token review sessions
- Exact pair paged expansion, incidence counts, comparison-summary/export
- Full-screen CSS workspace (`layout.ts` / `icde-expanded`)
- Completion summary (original vs refined, OMNIA vs OMNIA+)
- Guided scenarios 1/2, free explore, evaluation panel
- Ten datasets; CoDEx-L missing structural/semantic tracks disclosed

## Supervisor defects (to fix)

1. Crowded three-column layout; permanent technical/status chrome
2. Default dataset `WD-singer` + auto first suggestion seed on open
3. Default method `compare` instead of OMNIA+ (`V1`)
4. Evidence / “Why proposed?” visible as stage chrome before selection
5. Semantic panel shows raw response, prompt, experiment details, “View recorded semantic examples”
6. Stage labels: Structural Validation / Graph Refinement vs paper Structural Filtering / Interactive Validation
7. “Full screen” / “Exit full screen” vs Graph Explorer / Back to Workflow
8. “session's graph” wording; Get Started steps 2/4 not matching supervisor text
9. Left-aligned stage strip; MIMOSA-style progressive disclosure incomplete
10. Start demo deep-links `scenario=1` (auto-fills workspace)

## MIMOSA reference

No `MIMOSA.mp4` or supervisor image files were found under `omnia demo` at audit time. Progressive-disclosure principles from the specification §3 are applied without copying MIMOSA branding. Marked `MIMOSA_VIDEO_PENDING` in design-decisions.

## Tests at baseline (simple-release, already documented)

90 backend · 32 selectors · 21 Playwright archive e2e · production verified earlier.
