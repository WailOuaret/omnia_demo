# Critical semantic validation correction — investigation report

**Date:** 2026-12-08  
**Witness triple:** `(Q414, P530, Q31)` — Argentina — diplomatic relation — Belgium  
**Parent campaign (historical, preserved):** `icde_diverse_regions_v1_20261208_014047`  
**Corrected campaign (new):** `icde_labeled_semantic_v1_20261208_045550`

## 1. Stored evidence for Argentina–Belgium

| Field | Historical value |
|-------|------------------|
| Prompt triple | `(Q414, P530, Q31)` opaque IDs only |
| Retrieved context | `(Q145, P530, Q31)`, `(Q29999, P530, Q31)` — also opaque |
| Verified labels | Argentina, diplomatic relation, Belgium; UK / Netherlands → Belgium |
| Model | `mistral:latest` digest `6577803…` |
| Historical raw | Claimed P530 = “has primary continent”, Q31 = Antarctica; Score: 1 |
| Verdict | `plausible` (correct by chance; explanation scientifically wrong) |

## 2. Root cause

**Primary cause: opaque Wikidata identifiers in the LLM prompt.**

Verified `labels.json` mappings are correct. The model was never given those labels, so it invented Wikidata meanings. This is not a retrieval of wrong training triples (context was diplomatically related P530 facts) and not a parser bug.

Paper crosswalk (IV-B.2 / V-E / V-F) and original OMNIA `experiment/prep_llm.py`:

- OMNIA formats triples as `Head:…\t Relation:…\t Tail:…` using the **names already present in the evaluation CSV** (readable on CoDEx-style data).
- OMNIA RAG = HuggingFaceEmbeddings + FAISS similarity (`create_retriever`), top-k≈2 (V-F).
- Demo campaign used **structured relation–entity overlap** over `train.tsv` with **opaque Q/P strings** — must not be described as embedding-similarity RAG.

## 3. Audit (historical campaigns)

| Campaign | Dataset | Opaque prompts | Suspect explanations |
|----------|---------|---------------:|---------------------:|
| diverse_regions_v1 | WD-singer | 1342/1342 | 10 (continent / Earth / “is part of” ID inventions) |
| diverse_regions_v1 | NELL23K | 0 | 0 (concept strings already readable) |
| sequential_demo | WD-singer | 925/925 | 0 matched heuristic (still opaque; risk remains) |
| sequential_demo | NELL23K | 0 | 0 |

Artifact: `SEMANTIC_ID_HALLUCINATION_AUDIT.json`.

## 4. Correction protocol

1. Resolve entity/relation IDs with verified dataset labels **before** prompt construction.
2. Format candidate + retrieved context in OMNIA `Head/Relation/Tail` labeled lines.
3. Keep canonical IDs in records for reproducibility.
4. Keep structured train-only retrieval; document ≠ embedding RAG.
5. New versioned campaign; do not overwrite historical `raw` / verdicts.
6. No manual rewrite of explanations or cherry-picked verdicts.

## 5. Smoke result (labeled prompt)

Labeled Argentina–Belgium call returned `Score: 1` with justification about diplomatic relations; **no continent/Antarctica hallucination**.

## 6. Interface corrections (in progress)

- Strip `Score:` from displayed explanation; show verdict banner separately.
- Readable candidate + retrieved KG facts; separate sections.
- Graph: dashed green/red/orange for plausible/implausible/uncertain; solid green only after human accept (already in `EDGE_STYLE`).

## 7. Verification status

| Gate | Status |
|------|--------|
| Argentina labeled smoke | PASS (`plausible`; diplomatic-relation wording; no continent hallucination) |
| Diverse sample WD 26 + NELL 30 | PASS (`VERIFY_OK`) |
| Full retained revalidation | PASS — WD 1342 (1155/187), NELL 297 (45/252); 0 continent hallucinations |
| Archive merge + store prefer labeled | PASS — archive `bd0d37861ed6534e` parent `5a4a5425c49d5291`; `semantic_for` prefers labeled |
| Production deploy | Next: promote VPS archive + UI after production smoke |

## 8. Deployment gate

Deploy corrected semantic archive only after full revalidation and production verification. Historical `diverse_regions_demo` semantic files remain on disk; `labeled_semantic_demo` is a separate layer preferred by `semantic_for`.
