# Structural scoring coverage — resource audit and feasibility

**Date:** 2026-12-07  
**Mode:** read-only inventory. No training, HPC job submission, LLM inference, archive rebuild, or production deploy was performed.  
**Live demo left untouched:** `https://omnia-plus-demo-lac.vercel.app/paper-demo` (archive `6250d0663c3e03ec`).

---

## Executive answer

| Question | Evidence-based answer |
|---|---|
| Can we score all OMNIA+ top-200 structurally? | **Yes for 9/10 datasets**, if we use the **original Panther checkpoints** and `baseline/corrected_transe.score_candidates`. |
| Is GPU required? | **No** for inference of dim-50 TransE on ≤200 triples. CPU is enough. GPU optional for faster load. |
| Fastest scientifically valid path | **scp 9× `.pt` from Panther → local verify vs S7 sample → score V1 top-200 → supplementary archive layer → preview → promote.** Wall-clock expected **~0.5–1 working day** including QA; pure scoring minutes. |
| CoDEx-L without training? | **No.** Panther `cache/models/CoDEx-L/` exists but **`transe_s42_d50_e40.pt` is MISSING**. Including CoDEx-L needs new training (separate approval). |
| Principal blocker | Not compute time — **checkpoint authenticity**. Local retrain of WD-singer already failed agreement (Spearman ρ≈0.13). Do **not** substitute incompatible weights. |

---

## 1. Computing resources actually accessible now

### A. Local Legion (measured 2026-12-07)

| Resource | Measured |
|---|---|
| GPU | NVIDIA GeForce RTX 4060 Laptop, **8188 MiB** VRAM (~7.8 GiB free at audit) |
| Driver / CUDA | nvidia-smi 621.24 / CUDA UMD 13.5; PyTorch `2.11.0+cu126`, `cuda=True` |
| CPU | Intel Core i9-14900HX, **24 cores / 32 threads** |
| RAM | **31.7 GB** total, ~5.9 GB free (Windows); WSL shows ~15 GiB available to WSL |
| Disk | C: **~28 GB free** of 766 GB (tight for large transfers; WSL `/` has ~902 GB free) |
| Concurrent TransE scoring | Safe: **1 dataset at a time on GPU** (small models, but avoid contention with Cursor/Ollama). CPU: **several datasets sequential or 2–3 light processes**; checkpoint load dominates, not the 200 rows. |

**Evidence type:** measured (`nvidia-smi`, PyTorch probe, CIM, WSL `free`/`df`).

### B. Panther HPC (authorized SSH as `wouaret@panther-login.qcri.org`)

| Item | Status |
|---|---|
| Login | **Works** (`hostname=panther-login`) |
| Queue | Empty for `wouaret` at audit |
| Partitions visible | `cpu-all`, `gpu-A100`, `gpu-all` (P100/V100/T4/…), `gpu-H200` (H200_141GB), `gpu-dev`/`gpu-short` |
| Home disk | `/export/home` **50G used / 51G free** of 100G |
| Jobs submitted this audit | **None** |

**Evidence type:** measured (`ssh` + `sinfo`/`squeue`/`ls`/`sha256sum`).

### C. Paid demo VPS (`atlas-vps` = `179.198.195.101`)

| Item | Measured |
|---|---|
| Host | `srv1941885` |
| CPU | **2** cores |
| RAM | **7.7 GiB** (~4.5 GiB available) |
| Disk `/` | **96G**, **14G free** (86% used) |
| Load | ~0.00 |
| Containers | `omnia-icde-archive` Up (production demo backend) |

**Do not** run TransE/LLM on this host without explicit approval — it hosts the live archive. Transfer of a **built** archive tarball is fine; scoring is not.

**Evidence type:** measured (read-only SSH).

### D. Other

| Resource | Available? |
|---|---|
| Other Hostinger VPS keys (`afaq`, `enoor`, `nour`, `midad`) | SSH configs exist; **not** inventorying them as TransE workers (unrelated apps; no purchase/provision). |
| Cloud credits / new GPUs | **Not used / not purchased** this audit. |
| Institutional idle GPUs beyond Panther | Only Panther login confirmed. |

---

## 2. Original checkpoints (Panther)

Canonical path from import manifests:

`/export/home/wouaret/omnia-plus-feedback-next/cache/models/<dataset>/transe_s42_d50_e40.pt`

| Dataset | Checkpoint | Entity/relation mappings | Scoring script | Threshold | Ready to score? |
|---|---|---|---|---|---|
| WD-singer | **On Panther** 2.2M · sha256 `385726e3…e66f09` | Inside `.pt` (`TransEArtifacts`: `entity_to_id`, `relation_to_id`) + train graph in campaign/import | `omnia-plus-v3/baseline/corrected_transe.py` (`score_candidates`, **L2** distance; train `scoring_fct_norm` p=1) | 5.843656… recorded | **Yes after scp + S7 verify** |
| NELL23K | **On Panther** 5.4M · `df17531a…863273` | same | same | 5.336637… | Yes after scp + verify |
| FB15K-237-10 | **On Panther** 2.6M · `11d99f96…058dd9` | same | same | 5.860609… | Yes after scp + verify |
| FB15K-237-20 | **On Panther** 2.9M · `90a15a5e…3dae99` | same | same | 6.255413… | Yes after scp + verify |
| FB15K-237-50 | **On Panther** 3.1M · `78a2a4e5…bdcb262` | same | same | 7.883658… | Yes after scp + verify |
| FB15K-237 | **On Panther** 3.2M · `b0218c1c…12889d` | same | same | 7.559558… | Yes after scp + verify |
| CoDEx-S | **On Panther** 450K · `b9fb3dfe…1bebacf` | same | same | 6.012014… | Yes after scp + verify |
| CoDEx-M | **On Panther** 3.6M · `a6d9e415…e540885` | same | same | 8.552380… | Yes after scp + verify |
| WN18RR | **On Panther** 8.6M · `4332a1b6…098725` | same | same | 6.764040… | Yes after scp + verify |
| CoDEx-L | **Missing** (empty dir on Panther) | N/A | N/A | N/A | **No — needs training** |

Local machine today:

- `omnia-icde-local-data/checkpoints/WD-singer/transe_s42_d50_e40.pt` = **LOCAL_REPRODUCTION** (not Panther bytes; agreement failed historically).
- Sparse-feedback / v3 caches for WD-singer, NELL23K, FB15K-237-10 = **other seeds/epochs** → treat as **incompatible** until proven against S7.

Manifests record `local_checkpoint: null` / `structural_checkpoint_local: false` for all nine.

**S7 structural scores + OMNIA+ top-200 lists:** present in local campaign tree  
`omnia-research/omnia-plus-feedback-next/campaigns/demo_readiness_20261201/runs_full/<ds>/seed42/`  
(`V1_matched/candidates.csv`, `S7_adaptive/scoring_pool.csv` checked present for campaign datasets).

---

## 3. Scoring function (actual implementation)

From `corrected_transe.py` (research code):

- Training: PyKeen TransE, `embedding_dim=50`, `epochs=40`, `seed=42`, `lr=0.05`, `scoring_fct_norm` **p=1**.
- Reported distance: **`||h + r − t||_2`** stored as `transe_l2` (manifest: `filter_distance: L2`).
- Keep rule historically: `eligible & (transe_l2 < threshold)` — **keep flags not saved**; demo must **not** invent filtering decisions.

CPU NumPy/PyTorch inference of 200 triples after load is negligible vs checkpoint I/O.

---

## 4. Compatibility warning (mandatory gate)

Prior acceptance evidence (`docs/v2/ACCEPTANCE_MATRIX.md` A08):

- Local WD-singer retrain matched **config_fingerprint** but **Spearman ρ ≈ 0.127** vs archived S7 distances; **65.2%** keep/filter agreement → labelled `LOCAL_REPRODUCTION` only.

**Gate before any new scores enter the demo:** load **Panther** `.pt`, rescore a sample of archived S7 triples, require tight numerical agreement (propose: median |Δ| ≪ threshold scale, Spearman ≫ 0.99). If fail → stop; do not publish.

*Proposed small benchmark (needs your approval before running inference):* for each of 9 datasets, score 50 random S7 rows with Panther ckpt; report MAE / Spearman / max |Δ|.

---

## 5. Options A–E

### Option A — Minimal guided demonstration

| | |
|---|---|
| Triples | ~3–10 (WD-singer showcase `Q259379/P22/Q103774`, NELL flowers complete-chain already has overlap, optional structural-sample heads) |
| Checkpoints | WD-singer + NELL23K from Panther |
| Elapsed | Transfer+verify **~30–90 min**; score **seconds** |
| Limit | Most free exploration still “not recorded” |

### Option B — Top-40 × 9 datasets (≤360)

| | |
|---|---|
| Intersection with LLM | Semantic is already top-40 V1 → **structural+semantic same population** if scored |
| Elapsed expected | **~2–4 h** calendar (mostly verify + archive rebuild + preview QA) |
| Scoring itself | Minutes |

### Option C — Top-200 × 9 datasets (1,800; 11 already overlap)

| | |
|---|---|
| New scores needed | ~1,789 |
| Resources | Local CPU or 4060; **or** one Panther CPU/gpu-short job — overkill for size |
| Elapsed expected | **~0.5–1 day** incl. verify, rebuild, API/frontend tests, preview |
| Parallelism | Little gain: 9 tiny models sequential on laptop is fine |

### Option D — Top-200 × 10 (include CoDEx-L)

| | |
|---|---|
| Extra | **Train** TransE for CoDEx-L (551k train triples) with same recipe |
| Elapsed | Training alone historically **hours on GPU** (not measured this audit); then score 200 |
| Risk | New weights = new fingerprint; must be labelled supplementary |

### Option E — OMNIA ∪ OMNIA+ top-200

| | |
|---|---|
| Extra | Dedup union of A0+V1 top-200 (~200–400/ds) |
| Need for ICDE demo? | **No** |
| Extra cost | Small vs C if checkpoints already loaded |

---

## 6. Parallel execution

| Dataset | Recommended resource | Ckpt size | Memory | Runtime (score 200 after load) |
|---|---|---:|---:|---:|
| All 9 with ckpt | **Local sequential** (or WSL) | 0.45–8.6 MB | ≪1 GB | seconds–low minutes each |
| Optional | Panther `cpu-all` or `gpu-short` array `%3` | same | low | queue wait dominates |

**Sequential score wall-clock:** ~minutes.  
**Parallel wall-clock:** often **slower** once queue + transfer counted.  
**Do not** use demo VPS for scoring.

---

## 7. Time estimates (Option C as primary)

Evidence tags: **M**=measured, **H**=historical project notes, **C**=calculated from sizes, **A**=assumption.

| Operation | Optimistic | Expected | Pessimistic | Basis |
|---|---:|---:|---:|---|
| Recover checkpoints (scp 9×) | 5 min | 15 min | 1 h | C (~30 MB) + A network |
| Transfer / place next to research tree | 5 min | 15 min | 30 min | A |
| Prepare env (pykeen/torch already local) | 0 | 30 min | 2 h | H if deps break |
| Wait for HPC | 0 | 0 | 0 | Local path; M queue empty if used |
| Load models | 1 min | 5 min | 20 min | C tiny files |
| Verify vs S7 sample | 10 min | 1 h | 4 h | H WD mismatch risk |
| Score V1 top-200 ×9 | 2 min | 15 min | 1 h | C 1800 L2 ops |
| Validate / provenance files | 15 min | 1 h | 3 h | A |
| Rebuild demo archive | 10 min | 45 min | 2 h | H `build_icde_archive.py` |
| API + frontend tests | 20 min | 1.5 h | 4 h | H e2e ~1.5 m + manual |
| Prepare deploy / rollback | 15 min | 1 h | 2 h | H prior Vercel deploys |
| **Total elapsed** | **~1.5 h** | **~0.5–1 day** | **~2 days** | Gate failure → stop |

Option B: expect **~half** of Option C calendar time.  
Option A: **same morning**.  
Option D: add **CoDEx-L train** (H: hours on GPU; not re-timed here).

---

## 8. Semantic coverage (optional, not executed)

| Item | Status |
|---|---|
| Recorded LLM | **40 / dataset × 9**; CoDEx-L **0** |
| Missing for top-200 | **160×9 + 200** ≈ **1,640** (+ CoDEx-L) |
| Model | `mistral:latest` (recorded host `127.0.0.1:12000`) |
| Local GPU | Feasible but tight (~4.3 GB of 8 GB per prior notes) |
| RAG context | **Not recorded** historically → new runs would **not** match original protocol unless retrieval restored |
| Concurrent with structural | Structural first (tiny); LLM later / other GPU night jobs |
| Cost | Time-dominant; no paid API required if Ollama/HPC used |

**Do not** claim new LLM rows are the same campaign as the paper’s recorded 40.

---

## 9. Integration plan (when approved)

1. Keep archive `6250d0663c3e03ec` immutable as historical campaign.  
2. Add **supplementary** structural rows keyed by canonical `(h,r,t)` with provenance: `scoring_campaign`, `checkpoint_sha256`, `distance_norm=L2`, `threshold` (historical reference only), `historical_filtering_decision=null`.  
3. Extend `store.structural_for` / import builder (`scripts/import_icde_artifacts.py`, `scripts/build_icde_archive.py`) to merge supplementary scores **without** deleting S7 pool.  
4. On duplicates: prefer historical S7 value if present; else supplementary.  
5. Frontend: unchanged progressive disclosure; “available” when either source has a distance.  
6. Test on preview Vercel + local archive; promote only after A19-style checks.  
7. Rollback: previous archive tarball + prior Vercel deployment ID.

---

## 10. Answers to the fifteen questions

1. **Resources now:** Legion 4060+32GB; Panther (A100/H200/CPU); atlas VPS 2vCPU/8GB (demo only).  
2. **Checkpoints:** 9/10 original on Panther; CoDEx-L missing; local copies mostly wrong/other.  
3. **Mappings/config:** Yes inside Panther `.pt` + manifests + `corrected_transe.py`.  
4. **Local without HPC compute:** Yes **after scp** of Panther weights.  
5. **CPU instead of GPU:** Yes for scoring.  
6. **Nine concurrent:** Possible but unnecessary; sequential local is enough.  
7. **CoDEx-L without training:** No.  
8. **Realistic structural count:** **~1,800** (9×200) + keep/verify 11 overlaps; not 2,000 until CoDEx-L trained.  
9. **Top-40 time:** Expected **~2–4 h** calendar.  
10. **Top-200×9 time:** Expected **~0.5–1 day** calendar.  
11. **All ten:** Top-200×9 + CoDEx-L train → **+hours to multi-day** depending on train.  
12. **Parallel savings:** **Little** for structural; bottleneck is verify+archive+QA.  
13. **Archive rebuild+verify:** Expected **~1–3 h** inside the totals above.  
14. **Blockers:** Authenticity of weights; CoDEx-L missing ckpt; C: disk only ~28GB free; demo VPS not for compute.  
15. **Fastest valid strategy:** **Option B or C with Panther checkpoints scored locally as a labelled supplementary campaign**; skip CoDEx-L until separately approved.

---

## Decision table

| Option | Coverage | Available resources | Expected elapsed time | Cost | Risk | Recommendation |
|---|---|---|---|---|---|---|
| A Minimal guided | Few showcase triples | Local + 2 Panther ckpts | Same morning | ≈0 | Low demo polish | Optional stopgap only |
| **B Top-40 ×9** | Up to 360; aligns with LLM set | Local + 9 Panther ckpts | **~2–4 h** | ≈0 | Medium (verify gate) | **Best for ICDE if time-tight** |
| **C Top-200 ×9** | ~1,800 | Same | **~0.5–1 day** | ≈0 | Medium | **Best scientific coverage without training** |
| D Top-200 ×10 | ~2,000 | + CoDEx-L train on Panther GPU | + hours–days | HPC quota | High | Only if supervisors require CoDEx-L structural |
| E A0∪V1 | Extra union | Same as C | +small | ≈0 | Low | Defer post-demo |
| Retrain-all locally | Misleading “full” | Legion | Hours but **invalid** | ≈0 | **Critical** (known ρ≈0.13) | **Reject** |

---

## Proposed commands (DO NOT RUN until approved)

```bash
# 1) Pull original checkpoints from Panther (read)
mkdir -p "$HOME/omnia_panther_ckpts"
for d in WD-singer NELL23K FB15K-237-10 FB15K-237-20 FB15K-237-50 FB15K-237 CoDEx-S CoDEx-M WN18RR; do
  scp "wouaret@panther-login.qcri.org:/export/home/wouaret/omnia-plus-feedback-next/cache/models/$d/transe_s42_d50_e40.pt" \
      "$HOME/omnia_panther_ckpts/$d.pt"
done

# 2) Verify hashes against the audit table in this document, then
# 3) (APPROVAL REQUIRED) S7 agreement benchmark + score V1 top-200
#    using omnia-plus-v3/baseline/corrected_transe.score_candidates
# 4) Write supplementary JSON/CSV with scoring_campaign=icde_struct_topB_YYYYMMDD
# 5) build_icde_archive.py → preview → promote
```

Panther array example (only if local path blocked; still no train):

```bash
#SBATCH --partition=cpu-all
#SBATCH --array=0-8%3
# one task per dataset: load ckpt, score V1_matched/candidates.csv head 200
```

---

## Bottom line

You already have the hard part on Panther: **nine authentic TransE checkpoints**. Structural top-200 coverage is a **data plumbing + verification** problem, not a multi-day GPU campaign. **Do not retrain** to “fill gaps.” Approve Option **B** or **C**, then authorize the S7 agreement benchmark and scp.
