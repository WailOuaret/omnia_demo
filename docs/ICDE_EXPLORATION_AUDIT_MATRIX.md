# ICDE exploration audit matrix (V3 → full exploration)

Archive `6250d0663c3e03ec` · campaign `demo_readiness_20261201` · live integrity VERIFIED on 2026-12-05 for all 10 datasets.

| Surface | Current behavior | Defect | Proposed / implemented correction | Verification |
|---------|------------------|--------|-----------------------------------|--------------|
| `/paper-demo` cover | Original OMNIA+ cover → Get Started | None | Preserve | Visual + route smoke |
| Get Started → `/icde?scenario=1` | Navigates with query | `scenario` ignored by workspace | Boot honors `scenario=1\|2` | Playwright scenario URL |
| `/icde` flag | `VITE_ICDE_INTERACTIVE` + `?icde=1` | None for prod | Keep | Incognito open |
| Dataset picker | From `/datasets` | Was integrity FAILED (CRLF); fixed `f4b06ce` | Keep API-driven picker | All 10 VERIFIED |
| Adaptation tray | Lists CoDEx-M runs | `loadAdaptationList` hardcoded CoDEx-M | Pass active dataset; honest empty elsewhere | CoDEx-M=36, WD-singer=0 |
| Candidate filters | Client-only on loaded page | Counts vs `page.total` misleading | Server-side filters + echo | Filter tests |
| Graph layers | 4 coarse groups | OMNIA/OMNIA+/session kinds bundled | EdgeKind legend toggles | Legend click smoke |
| Global overview | Seed neighborhood only | No hub overview | `POST .../overview` + UI mode | Cap ≤200/400 |
| Expansion next page | Same handler as Add | No continuation UX | Exclude-based next page | Expansion e2e |
| Footer badge | “local preview” | Stale on Vercel | Host-aware copy | Prod screenshot |
| Box-select hint | ScopePanel mentions Shift-drag | May not match RF selection | Align copy to click/Ctrl | Manual |
| Evaluation page | Matched Hits@200 | None for recorded pairs | Keep; missing≠zero | CSV + UI |
| Compute paths | 410 middleware | None | Keep denied | Pytest gate |
| CoDEx-L structural/LLM | Honest missing | Incomplete campaign | Leave missing; generation OK | Catalog test |
| V1 top-B TransE | 11/1800 overlap | Not a UI bug | Disclose; never invent | MISSING_HPC list |

## Route map

| Route | Role |
|-------|------|
| `/` | → `/paper-demo` |
| `/paper-demo` | Cover + Get Started (archive entry) |
| `/icde` | Archive workspace |
| `/paper-demo-legacy` | Legacy static presentation |
| `/demo`, `/workbench` | Live workbench (not public archive path) |

## URL contract (exploration release)

`dataset`, `stage`, `page=evaluation`, `scenario=1|2`, `explore=free|guided`, `graph=overview|entity|completion`, `icde=1`.
