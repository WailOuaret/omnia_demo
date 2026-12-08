# D-Series Provenance Report — Genuine OMNIA+ Rule-Only Candidates

**Status:** investigation gate complete (Steps 1–3). No region freeze / new semantics until this report existed.  
**Production archive preserved:** `8791fc978e9922ee` / population `sequential_T4` — not mutated.  
**Date:** 2026-12-08  

Supporting artifacts (hashes below):

- `docs/final-demo-redesign/d_series_provenance/set_algebra_audit.json`
- `docs/final-demo-redesign/d_series_provenance/rule_only_examples_and_crosswalk.json`

---

## 1. Recovered independent populations (Step 1)

Canonical campaign for demo set algebra: **`demo_readiness_20261201`**, seed **42**, arms `A0_cluster` / `RULE_only` / `V1_matched`.

Root:

`omnia-research/omnia-plus-feedback-next/campaigns/demo_readiness_20261201/runs_full/{WD-singer,NELL23K}/seed42/{A0_cluster,RULE_only,V1_matched}/`

| Dataset | Arm | `generated_union` (full pop) | On-disk enumerable | Notes |
|---------|-----|------------------------------|--------------------|-------|
| WD-singer | A0_cluster (C) | **446,626** L0 | scoring_pool **10,000** (truncated) | Full C not dumped as CSV |
| WD-singer | RULE_only (R) | **2,160** L1 | scoring_pool **2,160** = full R | `underfill_pool=true` |
| WD-singer | V1_matched (C∪R meta) | **447,684** | scoring_pool **10,000** | Ranked P-cap |
| NELL23K | A0_cluster | **457,829** | scoring_pool **10,000** | |
| NELL23K | RULE_only | **275** | scoring_pool **275** = full R | |
| NELL23K | V1_matched | **457,971** | scoring_pool **10,000** | |

Run IDs (seed42):

| Dataset | A0 | RULE | V1 |
|---------|----|------|----|
| WD-singer | `447ab57694be8d2c` | `554c82871554c8f2` | `9649249317f1031d` |
| NELL23K | (see `result.json`) | (see `result.json`) | (see `result.json`) |

**Membership policy used here:** treat full **R** as RULE `scoring_pool.csv` (complete). Treat full **C** size and C∪R size from `result.json` `generation` unions. Exact R∖C membership = R triples absent from the V1 ranked 10k pool, which equals meta `|C∪R|−|C|` on both datasets (see §2). Full A0 triple dump was **not** reinvented or retuned.

---

## 2. Exact generation membership (Step 2)

### Meta set algebra (`generated_union` sizes)

| Set | WD-singer | NELL23K |
|-----|-----------|---------|
| \|C\| | 446,626 | 457,829 |
| \|R\| | 2,160 | 275 |
| \|C∪R\| | 447,684 | 457,971 |
| \|R∖C\| | **1,058** | **142** |
| \|C∩R\| | **1,102** | **133** |
| \|C∖R\| | 445,524 | 457,696 |
| Check \|C∪R\|=\|C\|+\|R\|−\|C∩R\| | true | true |

### Enumerable checks (RULE pool vs A0/V1 10k pools)

| Check | WD-singer | NELL23K |
|-------|-----------|---------|
| \|R ∩ A0_pool\| | 504 | 0 |
| \|R ∖ A0_pool\| | 1,656 | 275 |
| \|R ∩ V1_pool\| | 1,102 | 133 |
| \|R ∖ V1_pool\| | **1,058** | **142** |
| \|R∖V1\| equals meta \|R∖C\| | **yes** | **yes** |

Interpretation: every rule-only triple (R∖C) is present on disk in RULE_only and **absent** from the V1 scoring pool. Overlap C∩R that survives into the V1 pool is exactly the V1 rows tagged **Both**.

### V1 L0\|L1 tag fidelity vs C∩R

Fusion stamps `sources` by joining layer labels with `|` (`sparse_generation/candidate_fusion.py`). On the V1 10k pools:

| Tag audit | WD-singer | NELL23K |
|-----------|-----------|---------|
| V1 `both` count | 1,102 | 133 |
| V1 `both` ∩ R | 1,102 (100%) | 133 (100%) |
| V1 `cluster_only` also in R | **0** | **0** |
| V1 `rule_only` count | **0** | **0** |
| False Both (tagged both but ∉ R) | **0** | **0** |

So V1 does **not** stamp `L0_omnia` on all fused rows as Both. Both tags are faithful to R∩V1_pool (= C∩R that cleared the rank cut). The failure mode is **absence** of R∖C rows, not mis-labeling of present rows.

### Loss-point trace (why V1 / T4 show zero rule-only)

1. **Generate** full C (L0) and R (L1) independently — R∖C exists (1,058 / 142).
2. **Fuse** into generated_union C∪R (sizes above) with provenance `L0_omnia`, `L1_rule`, or `L0_omnia|L1_rule`.
3. **Rank** with `pre_score` then `rank_score = pre_score + 0.2·type_score` (`select_scoring_pool` / `fuse_candidates` in `candidate_fusion.py`). Multi-source and L0 terms dominate; pure L1 scores are lower.
4. **Truncate** to **P = 10,000**. Empirical cutoffs (seed42):
   - WD: V1 pool min `rank_score` ≈ **0.424**; **all 1,058** R∖C scores ≤ **0.300** → **0** clear the cut.
   - NELL: V1 pool min ≈ **0.600**; **all 142** R∖C scores ≤ **0.300** → **0** clear the cut.
5. **Budget B / nested T4** (`sequential_freeze_cohorts.py`) only prefixes the already truncated V1 pool → cannot restore R∖C. Lengthening T4 cannot recover rule-only.

Primary loss point: **ranking + P-cap truncation**, not fusion provenance bugs and not archive export.

---

## 3. Genuine rule-only examples with observed supporting paths

Rule generator pattern (`rule_generator.py`): `r1(x,z) AND r2(z,y) => r3(x,y)` with `rule_id = r1|r2|r3`.

Witnesses resolved against canonical `manifests/canonical/{dataset}/train.tsv` (both hops present in training graph). Full sample set (12/dataset, all with ≥1 path): `rule_only_examples_and_crosswalk.json`.

### WD-singer (excerpt)

| Triple | rule_id | Observed path (bridge) |
|--------|---------|------------------------|
| (Q237178, P27, Q145) | P551\|P17\|P27 | Q237178 —P551→ Q1143278 —P17→ Q145 |
| (further 11) | … | see JSON; 12/12 have train witnesses |

### NELL23K (excerpt)

| Triple | rule_id | Observed path |
|--------|---------|---------------|
| (concept_animal_creatures, concept:animalsuchasinvertebrate, concept_animal_organisms) | …\|…\|… | via `concept_invertebrate_snails` (see JSON) |
| (further 11) | … | 12/12 have train witnesses |

These triples are in RULE_only, **not** in V1 10k, and **not** manufactured.

---

## 4. Manuscript recovery crosswalk (523/609 & 1753/1759)

| Item | Value |
|------|-------|
| Metric | Uncapped known-positive recovery in generated pool (`uncapped_L0_recovered` → `uncapped_L0L1L3_recovered`), **not** conventional Hits@K / precision |
| Campaign tree | `omnia-research/OMNIA_PLUS_V2_FROZEN_BEFORE_V3/outputs/` |
| Artifact | `matrix_summary_v2.json` per dataset |
| Arms / seed / B | **A0 → V1**, seed **42**, budget **200** |
| Demo scenario mirror | `omnia-research/icde-demo-2027/scenarios/sparse_wd_singer_a0_a1.json` (`config_hash`: `frozen_sparse_a0_a1`) |

| Dataset | Manuscript full pool | V2 matrix A0→V1 seed42 | Match |
|---------|----------------------|------------------------|-------|
| WD-singer | 523 → 609 | 523 → 609 | **yes** |
| NELL23K | 1753 → 1759 | 1753 → 1759 | **yes** |

Top-200 reference-positive counts (separate from full-pool metric):

| Dataset | Manuscript top-200 | V2 A0→V1 seed42 hits_at_B |
|---------|--------------------|---------------------------|
| WD-singer | 4 → 27 | **7 → 27** (V1 matches; A0 cell differs from manuscript 4) |
| NELL23K | 9 → 6 | A0/V1 cells differ from narrative 9→6 (V1 seed42 hits_at_B=10 in matrix) |

`demo_readiness_20261201` reports a **different** top-B protocol (WD V1 marginal 39→41 style), already documented as separate from Table I. Do not merge.

Extra candidates implied by WD sparse scenario: `|C∪R|−|C| = 1,058` — identical to meta R∖C here.

---

## 5. File hashes (blocking gate)

Selected SHA-256 (full map in JSON artifacts):

| File | sha256 |
|------|--------|
| WD A0 `result.json` | `2742a52899a2d4b4747a9ce5e552f246c47bdcaea2522ea0c973df7c9c46639e` |
| WD RULE `scoring_pool.csv` | `2c2624ba7d95766f7373fdc7d3c413bfacaba15ac430843f8df7a5b4c2f1ce24` |
| WD V1 `scoring_pool.csv` | `8fde44ac109cb23118b8301d3ab1356a3d0f7a56b21136b3caf28f7aec7766cd` |
| set_algebra_audit.json | (see file; regenerated audit embeds per-arm hashes) |
| rule_only_examples_and_crosswalk.json | (content-addressed with embedded `file_hashes`) |
| V2 `WD-singer/matrix_summary_v2.json` | embedded in crosswalk `file_hashes` |
| V2 `NELL23K/matrix_summary_v2.json` | embedded in crosswalk `file_hashes` |
| sparse_wd_singer_a0_a1.json | embedded in crosswalk `file_hashes` |

---

## 6. Implications for `diverse_regions_v1` (post-gate)

- Index **complete available C∪R for exploration** from A0∪RULE sources, **including R∖C**, not the V1 10k prefix.
- Region preparation must **force-include** rule-only (R∖C) quotas; global rank prefix will not surface them.
- Do not retune rule thresholds or manufacture triples.
- Keep lac / production on `8791fc978e9922ee` until the new archive passes gates.

**Investigation gate: PASSED.**

---

## 7. Diverse-regions witness verification (appended 2026-12-08 04:02 UTC)

Campaign `icde_diverse_regions_v1_20261208_014047`. Artifact: `docs/final-demo-redesign/d_series_provenance/witness_verification.json`.

### Both absent from exported A0 10k pool

| Dataset | |R∩V1| | |R∩V1| ∖ A0_pool | Prepared `both` with `in_a0_pool=false` |
|---------|-------|----------------------|--------------------------------------|
| WD-singer | 1102 | 598 | 270 |
| NELL23K | 133 | 133 | 133 |

Interpretation: every NELL Both in R∩V1 misses the A0 export (0 overlap). On WD, 598/1102 full-pool Both overlap are absent from the A0 10k CSV; the diverse_regions prepared slice includes 500 Both rows of which 270 carry `in_a0_pool=false` (quota-truncated export of the overlap class).

### Witness verification (prepared `rule_only` + `both`)

- **WD-singer:** checked 1558 candidates (1058 rule_only, 500 both); rule paths 1558/1558 (100.0000% if checkable); cluster witnesses on both 500/500.
- **NELL23K:** checked 275 candidates (142 rule_only, 133 both); rule paths 275/275 (100.0000% if checkable); cluster witnesses on both 133/133.

### Preserved provenance labels

- rule_only rows retain `L1_rule` sources: **True**.
- both rows retain fused L0|L1-style sources: **True**.
