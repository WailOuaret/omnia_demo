# Paper-to-implementation matrix (2026-12-08)

This matrix compares the three sources stage by stage:

- the original OMNIA paper ([arXiv 2603.11820v1](https://arxiv.org/abs/2603.11820v1));
- the original code (`fieng94/OMNIA@ab855bb`, kept in `reference_sources/OMNIA-upstream`);
- the OMNIA+ manuscript (`OMNIAplus_main_revised.tex`, read-only) and what the demo actually runs.

**Reading the paper column.** Paper statements marked *(summary)* come from a model summary of the arXiv HTML; the full text was not read verbatim past §IV-C. Check them against the PDF before quoting them.

**Status values:**
- **MATCH**: the implementation does what the source says.
- **DIFFERS (documented)**: a deliberate, stated difference.
- **PARTIAL**: implemented with a stated limitation.
- **BLOCKED**: not available in the public demo.

## 1. Candidate generation

| Item | OMNIA paper | Upstream code | OMNIA+ manuscript | Demo implementation | Evidence | Status |
|---|---|---|---|---|---|---|
| Cluster definition | heads sharing a (relation, tail) pair (Alg. 1, §IV-A1) | `extract_head_cluster`: heads with the same (Relation, Tail), kept if size > 1 | "clusters entities based on shared relational patterns" | Clustering pool (`A0_cluster/scoring_pool.csv`, `rt_freq` per pattern); the inspector rebuilds the clusters supporting a candidate (`evidence.cluster_groups`): pattern (r′, t′), members = heads with it (size ≥ 2), propagators = members that already have the candidate's (r, t) | `backend/app/icde_archive/evidence.py`; browser checks "cluster has real members", "second cluster selectable" | MATCH |
| Proposal | every head of a cluster × every (r, t) of the cluster (Alg. 2) | `generate_combination_cluster` | same | Precomputed pool (10,000 cluster candidates per dataset, capped). The cluster view is a reconstruction from the observed graph: the pool stores candidates, not cluster ids, and the UI says so in Technical details | Generation stage, "Technical details" | MATCH (reconstruction disclosed) |
| Two-hop rules r1(x,z) ∧ r2(z,y) ⇒ r3(x,y) | not in OMNIA | not in OMNIA | new in OMNIA+ ("Candidate Generation Module"), selected by support and confidence | `sparse_generation/rule_generator.py`: support ≥ 3, confidence ≥ 0.1, ≤ 100 rules. Pools: WD-singer 2,160 candidates from 80 rules (1,102 also found by clustering); NELL23K 275 from 12 rules (133 also found by clustering) | Rule details: expression, recorded support and confidence ("not the probability that this candidate is correct"), observed supporting path in orange | MATCH |
| Union, dedup, observed triples removed, origin recorded | dedup not stated | set of candidates | "Duplicates and observed triples are removed … records its origin: clustering, rules, or both" | Full generation (run records): clustering 446,626 / 457,829, rules 2,160 / 275, both 1,102 / 133, union 447,684 / 457,971 (WD-singer / NELL23K). Stored pools: every rule candidate and its both/rule-only class; the clustering candidates are a capped sample (10,598 / 10,133 stored). `provenance_class` ∈ {cluster_only, rule_only, both}; "both" is a rule candidate that clustering also generated | `coverage/coverage_summary.json`; UI summaries OMNIA (C), Two-hop rules (R), OMNIA+ (C∪R) | MATCH |
| Demo population | — | — | not specified | Fixed cohort `diverse_regions_v1`: 2,000 candidates per dataset prepared from the stored pools in 30 seed regions per dataset (seed 20261208); WD-singer rule-only 1,058, both 500, clustering-only 442; NELL23K clustering-only 1,725, rule-only 142, both 133. An entity's scope is every cohort candidate with that entity as head or tail. The UI states that the demo uses a fixed prepared set | `ALL_ENTITY_COVERAGE_*.csv` (cohort vs full pools for every entity) | DIFFERS (documented): the demo shows a 2,000-candidate cohort, not the full pools |

## 2. Structural filtering

| Item | OMNIA paper | Upstream code | OMNIA+ manuscript | Demo implementation | Evidence | Status |
|---|---|---|---|---|---|---|
| Model | TransE trained on the original KG (§IV-B1); PyKEEN *(summary)* | PyKEEN TransE, `embedding_dim = 5` | "embedding-based models (e.g., TransE)" | PyKEEN TransE, dim 50, 40 epochs, lr 0.05, seed 42. Checkpoint fingerprint equals the calibration run's | `threshold/threshold_verification.json` → `checkpoint` | MATCH (dimension differs from the upstream code) |
| Distance | not stated | `np.linalg.norm(h + r − t)` (L2) | not stated | d = ‖e_h + r − e_t‖₂, scored with L2. Note: the checkpoint was trained with `p_norm = 1` (L1) and is scored with L2, as in the upstream code | Independent numpy recomputation of all 4,000 cohort distances: max \|Δ\| = 8.9e-7 (WD-singer), 5.8e-7 (NELL23K) | MATCH (training/scoring norm difference documented) |
| Keep rule | "distance score falls below a threshold τ are retained" | `distance < threshold` | "structurally unlikely candidates are filtered out" | `eligible AND finite AND d < τ` | 0 rule violations in 4,000 rows | MATCH |
| Threshold choice | four candidates median ± 0.5 and mean ± 0.5; keep the best F1 on a validation set *(summary)* | mean ± {0, 0.5, 1}·std over candidate distances, chosen by (1 − reduction) × coverage against the hidden missing set | not stated | `paper_grid`: median ± 0.5, mean ± 0.5, best F1 of `d < thr` on 34 (WD) / 45 (NELL) validation positives vs 500 constructed negatives. τ = 5.8437 (WD-singer, F1 0.082), 5.3366 (NELL23K, F1 0.162) | Grid and argmax re-derived; same τ in 4 records | MATCH to the paper; DIFFERS from the upstream code (documented) |
| Reported F1 of the threshold | — | — | — | Low: 0.08 and 0.16 against constructed negatives. The threshold is a coarse filter, not a classifier; the UI never calls d a probability | `THRESHOLD_VERIFICATION.md` | PARTIAL (weak calibration evidence) |

## 3. Semantic validation

| Item | OMNIA paper | Upstream code | OMNIA+ manuscript | Demo implementation | Evidence | Status |
|---|---|---|---|---|---|---|
| Who is validated | candidates kept by the filter | filtered sample | "remaining candidates are prioritized for semantic validation" | Only retained candidates (1,342 WD-singer, 297 NELL23K); filtered-out ones never get a verdict, and the UI says "not sent to the LLM" | `semantic/semantic_validation_audit.json` → `api_cohort_verdict_problems = 0` | MATCH |
| Prompting | zero-shot, few-shot, RAG; triple or sentence (§IV-B2) | `prep_llm.RAG_triple` template | RAG | Upstream `RAG_triple` template (sha recorded), one template for all 1,639 prompts | `distinct_prompt_templates = 1` per dataset | MATCH |
| RAG | MPNet + FAISS + SemanticChunker, k = 2 *(summary)* | `create_retriever(top_k)` | — | all-mpnet-base-v2, LangChain SemanticChunker defaults, FAISS IndexFlatL2, k = 2, index of observed train triples only | 3,278 retrieved facts, all observed training triples, none is the candidate itself | MATCH |
| LLM, answer format | Mistral-7B *(summary)*; format not stated | "Score: 1 / 0", "-1" if unknown | — | `mistral:latest` (digest 6577803a…), temperature 0.1; Score 1 → plausible, 0 → implausible, −1 → uncertain | 0 parse disagreements; no −1 answer recorded, so the Uncertain filter shows 0 | MATCH |
| Labels in prompts | names | names (upstream CSVs carry names) | — | Ids decoded with the dataset's verified labels; 27 WD-singer prompts keep a raw id where no label exists (reported as `label_gaps`) | 0 label mismatches | PARTIAL (27 label gaps) |

## 4. Interaction and adaptation (new in OMNIA+)

| Item | OMNIA paper | OMNIA+ manuscript | Demo implementation | Evidence | Status |
|---|---|---|---|---|---|
| Review decisions | none | accept / reject / uncertain / correct | Live, per-browser session; Undo and Reset; accepted triples drawn solid green | Browser tests: accept + reject → decided 2; Undo → 1; second browser unaffected | MATCH |
| Refined graph | none | accepted triples added to the KG | Summary view of the session's refined graph; export JSON/CSV | `EDGE_session_isolation` | MATCH |
| Embedding adaptation from feedback | none | "use their feedback to adapt the TransE model" (Introduction; "User Feedback and Refinement"); evaluated on CoDEx-M with 100 simulated reviews ("Embedding Adaptation from User Feedback"); live before/after comparison described in the demonstration scenario "KG Refinement through User Feedback" | Public demo shows the recorded CoDEx-M results. The live update runs locally on CoDEx-M, using the validated `calibrated_signed` method unchanged. The public VPS is compute-disabled (no torch, no research modules) | `EMBEDDING_ADAPTATION_VERIFICATION.md` | Recorded: MATCH. Live public: BLOCKED |
