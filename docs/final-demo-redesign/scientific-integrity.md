# Scientific integrity

The demonstration replays recorded results. It does not run a model, an LLM, a knowledge-graph provider or a compute service while someone uses it. The archive policy says so in its own manifest: `"recorded results only; no model execution at presentation time"`. The interface code was the only thing changed in this revision. The archive, the API and the manuscript were not modified.

| Check | Result | Evidence |
|---|---|---|
| Archive content identical to the baseline revision | identical: combined SHA-256 of `runtime_data/icde_archive_v3` and `runtime_data/icde_import_v1` equals the value at `9c999bc`; manifest entries 70/70 match | `test-results/archive-checksum.txt` (`python -I scripts/archive_checksum.py --rev 9c999bc`) |
| Archive identity and mode | `archive_id 6250d0663c3e03ec`, version `icde_archive_v3`, campaign `demo_readiness_20261201`, seed 42, B = 200, P = 10,000; the service reports `compute: disabled` and no loaded research or model module | `test-results/health.json` (`/api/icde/archive/v1/health`) |
| Network calls during a full walkthrough | only same-origin `/api/icde/archive/v1/*`, review-session calls and static assets; no request to an LLM, compute or KG provider | A35, R09, `test-results/network-audit.json` |
| Backend changed | no; the API is the one deployed at `c37d53d` | `git diff 9c999bc -- backend/ scripts/run_archive_server.py` is empty |

## 1. Archive coverage, per dataset

What the archive holds decides what the interface shows. Where a record is missing, the interface says so and offers a way forward. It never fills the gap with a computed or guessed value.

| Dataset | Candidate generation (OMNIA, OMNIA+, rules, S7) | Structural track: TransE pool, threshold | Semantic track: top-40 OMNIA+ candidates | Entity labels |
|---|---|---|---|---|
| WD-singer | all present | 10,000 scored · 5.84 | 40 · 40 plausible | 2,790 of 10,282 |
| NELL23K | all present | 10,000 · 5.34 | 40 · 21 plausible, 18 insufficient, 1 implausible | 21,878 of 22,925 |
| FB15K-237-10 | all present | 10,000 · 5.86 | 40 · 29 plausible, 11 insufficient | none (identifiers only) |
| FB15K-237-20 | all present | 10,000 · 6.26 | 40 · 30 plausible, 7 insufficient, 3 malformed | none |
| FB15K-237-50 | all present | 10,000 · 7.88 | 40 · 40 plausible | none |
| FB15K-237 | all present | 10,000 · 7.56 | 40 · 40 plausible | none |
| CoDEx-S | all present | 10,000 · 6.01 | 40 · 40 plausible | complete |
| CoDEx-M | all present | 10,000 · 8.55 | 40 · 40 plausible | complete |
| WN18RR | all present | 10,000 · 6.76 | 40 · 38 plausible, 2 insufficient; prompt identifiers differ from the canonical triple in 40 of 40 | none (0 of 40,559) |
| CoDEx-L | OMNIA, OMNIA+, rules present; **S7 missing** | **missing** | **missing** | complete |

The semantic model is the recorded `mistral:latest` run. No retrieved context was recorded (`retrieved_context_recorded: false` for the nine datasets with semantic records). The interface therefore shows the verdict and its recorded rationale, and no "context panel".

The archive's own audit (`archive_audit.csv`) counts PASS 248, WARN 1, MISMATCH 9, FAIL 0, MISSING 1. The exceptions all affect what can be claimed:

- **MISMATCH ×9.** For every dataset that has a structural record, applying "distance ≤ threshold" to the saved rows does not give the recorded number of kept candidates. Two examples: NELL23K gives 9,898 from the saved rows but 2,238 were recorded, and CoDEx-S gives 8,015 against 8,605. No run records a per-candidate keep decision (`keep_decision_recorded: false`). The interface therefore shows the recorded TransE distance, the threshold and a bar placing the distance against it, followed by **"Filtering decision not recorded."** It never prints "kept" or "filtered out".
- **WARN ×1.** In WN18RR, the identifiers in the recorded prompts differ from the canonical triple in all 40 cases: the prompts wrote the synset identifiers without their leading zeros. The verdicts are shown as recorded, and the semantic stage says so next to the verdict, for example "The recorded prompt wrote 7940552 and 6037666 without the leading zeros." for `07940552 _synset_domain_topic_of 06037666` (A20, WN18RR case). Any other kind of difference would be quoted as the recorded triple; nothing is guessed (unit test `promptIdentifierNote`).
- **MISSING ×1.** CoDEx-L has no S7 scoring pool, so it has no structural record. Its semantic track is also missing because the campaign stage did not complete (`missing_hpc_artifacts.json`).

## 2. Separate tracks are never merged

Three recorded populations meet in the workflow, and the interface keeps them apart.

1. **Candidate generation** covers the top-B = 200 candidates of each generator (OMNIA = clustering, OMNIA+ = clustering + rules at the same budget). These are the candidates an attendee explores.
2. **Structural filtering** uses the S7 scoring pool of 10,000 TransE-scored triples. Only 0 to 4 of the 200 OMNIA+ top-B candidates fall in that pool, depending on the dataset (`missing_hpc_artifacts.json`). Most candidates therefore show **"No structural assessment available for this candidate."** with **"Continue without structural assessment"**. The guided NELL23K case (`flowers → concept:agriculturalproducttoattractinsect → insects`, rank 4, distance 6.00 against threshold 5.34) is one of the few that has a record.
3. **Semantic validation** has one verdict per top-40 OMNIA+ candidate. The interface labels it "Precomputed model assessment, not a confirmed fact."

The S7 track ("graph regeneration with simulated oracle labels on a fixed evaluation pool; not embedding adaptation") is not shown as a result. It uses simulated labels, and the manuscript does not report it as a feature of the demonstration.

## 3. Review in the demo and recorded adaptation are different things

- **An attendee's decision** (accept, reject, uncertain, correct) changes only that browser's review session. The session is owner-scoped: export is refused without its token (R07). An accepted triple is added to *that session's* refined graph. A rejected or uncertain triple adds nothing. A correction whose replacement is already in the original graph also adds nothing, and the interface says so.
- **No decision retrains a model.** The refinement page says "Recorded experiment; your review does not retrain the model." The guided-scenario hint on that page says "Your decisions in this demo do not retrain the model."
- **Recorded adaptation runs** are HPC runs on CoDEx-M with reviewer decisions simulated from benchmark labels (`review_source`: "labelled CoDEx-M review pool (simulated reviewer from benchmark labels)"). The default run is `corrected-seed42-distill-bud-100`: 100 reviews (52 accepted, 48 rejected), AP 0.6654 → 0.6760 (+1.05 pp) on 20,622 test triples. Those test triples are disjoint from the reviewed ones (overlap 0), and the AP recomputed from the recorded scores matches. The run's own caveat is shown under "Record details".
- **Development-split aggregates** (selection lock +3.80 pp; transfer analyses +2.67, +1.90 and +3.73 pp) appear in a separate list titled "Selection and transfer analyses on the development split. They are not test results and are not combined with them." Their candidate-level rows are not in the local archive, and the interface says that instead of inferring probe scores.

## 4. Metrics and how they are drawn

The Experimental Evaluation page shows the matched OMNIA/OMNIA+ pairs of the campaign. The metric is **held-out reference triples recovered in the top-200 candidates**, defined by the archive as `|unique top-B triples ∩ eligible held-out positives|`: top-B pool recovery for one seed, not link-prediction Hits@K or MRR, and not precision. Unlabelled is not negative.

| Dataset | Regime | Eligible held-out | OMNIA | OMNIA+ |
|---|---|---|---|---|
| WD-singer | sparse | 2,134 | 7 | 41 |
| NELL23K | sparse | 4,952 | 9 | 3 |
| FB15K-237-10 | sparse | 18,150 | 7 | 9 |
| FB15K-237-20 | sparse | 19,776 | 6 | 12 |
| FB15K-237-50 | sparse | 20,324 | 7 | 4 |
| FB15K-237 | full | 20,438 | 7 | **0** (a recorded zero, drawn as zero) |
| CoDEx-S | full | 1,828 | 12 | 20 |
| CoDEx-M | full | 10,311 | 6 | 40 |
| WN18RR | full | 2,924 | 5 | 6 |
| CoDEx-L | full | 30,622 | 1 | 43 |

All recorded counts equal the counts recomputed from the saved candidates (`*_hits_recomputed`). How the page encodes them:

- **Colour.** OMNIA is neutral slate (`#64748b`) and OMNIA+ is blue (`#2563eb`). Colour is never the only cue: each pair carries a legend and a direct label, the bars sit in a fixed order, and a "Show as table" view is available. The palette validator flags the slate's low chroma. That is deliberate (a neutral comparator), and the secondary encodings cover it.
- **Zero versus unavailable.** A recorded zero is drawn at the baseline with its value. A pair that cannot be compared is labelled "Comparison unavailable" and never drawn as zero. With this archive every pair is comparable, so the unavailable state is covered by tests with a simulated archive answer (A27).

### Discrepancy with the manuscript (not edited)

`paper.md` l.170 and its table (l.185–186) report top-200 recovery of **4 → 27** for WD-singer and **9 → 6** for NELL23K, plus full-pool counts (523 → 609 and 1,753 → 1,759). The archive campaign `demo_readiness_20261201` records **7 → 41** and **9 → 3** for the same quantity. The full-pool counts are not in the archive. The interface shows the archive values, because these are the records it can replay and audit. The manuscript was not changed. Whether the paper's table comes from an earlier campaign is a question for the authors. The adaptation figure cited in the manuscript's commented-out paragraph (l.195, "+2.09 points after 100 reviews") also has no source record in the archive (`missing_hpc_artifacts.json`), so the interface does not show it.

## 5. Known limitations an attendee may notice

- Most OMNIA+ candidates have no structural record (section 2). The interface states this. It does not leave the user at a dead end.
- FB15K-237 variants and WN18RR have no entity labels, so identifiers are shown as recorded, for example the leading-zero WordNet identifier `00001740`. Duplicate labels, such as two CoDEx-M entities called "John Waters", are marked in search results and show their identifiers (A05).
- Very connected entities (for example Q1860, "English", with 4,024 incident triples) open with a bounded neighbourhood. The number of hidden relationships is shown, and expansion is explicit and limited (A16, A17).
- A region can have zero candidates (guided case: `raccoons`, NELL23K). The interface says "No candidate triples available for this region." and does not draw an empty result as a failure.
- The public archive API returns, in each adaptation record's `source` field, the name of the private evidence bundle the run was imported from. The name is relative, with no host or user details. This was already the case at the baseline. The interface now shows only the run path inside that bundle. Removing the field from the API requires a backend release, which this revision does not include.
