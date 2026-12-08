# P00–P11 Acceptance Matrix — Sequential Production Correction

**Date:** 2026-12-08  
**Archive:** `8791fc978e9922ee` (parent `5bf6dd828646c1f5`)  
**Campaign:** `icde_sequential_demo_20261208_000448`  
**Frontend commits:** `0faea85`, `e1e616e`  
**Production deploy:** `dpl_8paTQAyvk8CUv4UVpdg5WqF5paih` → https://omnia-plus-demo-lac.vercel.app  
**API:** `https://omnia-icde.179.198.195.101.sslip.io` (Vercel rewrite `/api/*`)

## Issue-by-issue

| ID | Requirement | Result | Evidence |
|----|-------------|--------|----------|
| P00 | Reproduce old individual-candidate failures on lac | PASS (reproduced, then fixed) | Pre-fix lac served `index-C8APy9nF.js`; API 422 on `sequential_T4` forced top-200 (2/3 Violeta) |
| P01 | Sequential archive integration; no silent legacy fallback | PASS | Validators accept `sequential_T4`; `loadCandidates` errors stay errors with Retry; WD/NELL default `sequential_T4` |
| P02 | Violeta Parra Q230499 = Generated 3 / Retained 1 / Filtered 2 | PASS | API + production UI: third triple `Q27430265` present; τ `5.843656301498413` |
| P03 | Candidate-set workflow (not selectedKey-gated) | PASS | Next advances cohort without selection; closing inspector keeps stage; lists persist across stages |
| P04 | Candidate Generation population + provenance views | PASS | Combined / Clustering / Two-hop rules / Both filters; no Assessments/rank badges by default |
| P05 | Structural Filtering partitions + threshold | PASS | Input 3 / Retained 1 / Filtered 2; All/Retained/Filtered filters; list remains visible |
| P06 | Semantic Validation = retained set | PASS | Semantic input 1; Plausible 1; list shows only retained |
| P07 | Interactive Validation queue + embedding adaptation | PASS | Review queue 1 / Pending 1; Observed KG title before decisions; Embedding Adaptation control present |
| P08 | Supervisor UX constraints | PASS | Explore candidates; advanced collapsed; no “Select a candidate triple to continue”; stage prompts |
| P09 | T4 coverage scopes | PASS | API matrix all PASS (see below) |
| P10 | Regression without selection + with inspection | PASS | Full 4-stage walk without selecting; screenshots under `icde_evidence/.../p_series_screenshots` |
| P11 | Release (preserve archive; deploy) | PASS | Archive unchanged; VPS API live; lac production aliased to new deploy |

## API scope matrix (`population=sequential_T4`, `policy=either`)

| Dataset | Entity | Expected | Observed | PASS |
|---------|--------|----------|----------|------|
| WD-singer | Q230499 | 3/1/2 | 3/1/2 | True |
| WD-singer | Q2599 | 26/18/8 | 26/18/8 | True |
| WD-singer | Q437049 | 12/6/6 | 12/6/6 | True |
| WD-singer | Q741513 | 12/6/6 | 12/6/6 | True |
| NELL23K | concept_buildingfeature_window | 16/10/6 | 16/10/6 | True |
| NELL23K | concept_sportsteam_bills | 12/3/9 | 12/3/9 | True |
| NELL23K | concept_mammal_dogs | 4/1/3 | 4/1/3 | True |

## Production UI walk (Q230499, no selection)

1. **Generation** — Generated 3; three rows including `Q27430265`; provenance filters; Next enabled.  
2. **Structural** — retained 1 / filtered out 2; threshold 5.8437; partition filters.  
3. **Semantic** — All retained (1); Plausible (1); Next enabled.  
4. **Refinement** — Review queue 1; graph titled Observed knowledge graph; Embedding Adaptation.

## Network note

Root cause of missing third candidate: production rejected `population=sequential_T4` (422) and clients fell back to historical top-200 (rank ≤200), which excluded `Q230499/P3373/Q27430265` (rank 222). Fix is server-side validator + sequential candidate path, not a UI count tweak.

## READY decision

**READY for sequential WD-singer / NELL23K demonstration** on https://omnia-plus-demo-lac.vercel.app after this deploy. Live CPU embedding adaptation remains separately gated (unchanged).
