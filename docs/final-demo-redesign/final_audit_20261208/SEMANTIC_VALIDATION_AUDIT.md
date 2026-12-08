# Semantic Validation audit

**Verdict: PASS.** Every recorded prompt and answer was checked: 1,342 for WD-singer and 297 for NELL23K. There are two documented limitations (§3).

- Script: `scripts/final_audit_semantic.py`
- Output: `semantic/semantic_validation_audit.json`

## 1. Protocol (campaign `icde_embedding_rag_v1_20261208`)

- **Template.** Upstream OMNIA `experiment/prep_llm.py` `RAG_triple` (`fieng94/OMNIA@ab855bb`, template sha `83c1a902…`).
- **Retrieval.** all-mpnet-base-v2 embeddings; LangChain SemanticChunker with default settings; FAISS IndexFlatL2; k = 2. The index is built from the observed training triples only, never from validation, test or candidates.
- **Query.** `Head:{head}\t Relation:{relation}\t Tail:{tail}`, with ids decoded to the dataset's verified labels.
- **LLM.** `mistral:latest` (digest `6577803a…`), temperature 0.1.
- **Parsing.** `Score: 1` → plausible, `0` → implausible, `-1` → uncertain (the template's "if you don't know" option).

Only structurally retained candidates were sent to the LLM. When the embedding-RAG layer is present, it is the single source of verdicts for list counts, filters, graph colours and the inspector (`_apply_embedding_rag_partition`).

## 2. Checks

| Check | WD-singer | NELL23K |
|---|---|---|
| Prompts / results / served records | 1,342 / 1,342 / 1,342 | 297 / 297 / 297 |
| Status ok | 1,342 | 297 |
| Verdicts | plausible 758, implausible 584, uncertain 0 | plausible 54, implausible 243, uncertain 0 |
| Prompt labels equal the dataset labels (head, relation, tail) | 0 mismatches | 0 mismatches |
| Query in the OMNIA format; prompt contains the query and exactly the retrieved texts | 0 problems | 0 problems |
| Prompt templates in use | 1 | 1 |
| Retrieved facts are observed training triples (never the candidate itself) | 2,684 / 2,684 | 594 / 594 |
| Retrieved text carries the fact's labels | 2,663 exact, 21 whitespace-only (§3) | 594 exact |
| Verdict equals the parse of the answer | 0 disagreements | 0 disagreements |
| Served records equal the campaign records (verdict, answer, prompt) | 0 differences | 0 differences |
| API verdict equals the record for every retained candidate; no verdict for filtered-out ones | 0 problems | 0 problems |
| Confidence or probability fields served | none | none |

**In the UI** (browser tests, every scenario with retained candidates):

- the verdict is shown;
- "Retrieved KG facts given to the LLM" and "LLM explanation" are separate blocks;
- no "Score: 1" text and no confidence, probability or percentage appear in the semantic record;
- a filtered-out candidate shows "Filtered out by Structural Filtering, so it was not sent to the LLM";
- an entity whose candidates were all filtered out shows "All N candidates were filtered out by Structural Filtering, so none was sent to the LLM".

## 3. Limitations, reported

1. **Label gaps (WD-singer, 27 prompts).** The entity has no verified English label, so the LLM saw its Wikidata id (for example `Head:Q53155524`). The campaign records these in `label_gaps`; the UI shows the same id (its graph node is announced to screen readers as "label unavailable").
2. **Chunker whitespace (WD-singer, 21 retrieved facts).** The upstream SemanticChunker re-joins a few documents whose head label ends a "sentence" ("Jr.", "!", "?"), so a newline becomes a space. The words and the fact are unchanged.
3. **No uncertain verdicts.** The LLM never answered −1 for these two datasets, so the Uncertain filter shows 0. This is recorded data, not a display error.
4. **The LLM can be wrong, and the UI does not hide it.** Example: Argentina — diplomatic relation — Belgium.
   - Retrieved: "United Kingdom — diplomatic relation — Argentina" and "Argentina — diplomatic relation — Angola".
   - Recorded verdict: implausible.
   - Explanation: "Argentina and Belgium do not have diplomatic relations as of now". This is factually false.

   The demo reproduces the record faithfully. A plausible or implausible verdict is not a decision; only the reviewer's Accept adds a triple. Presenters can use this case to show why the human review step exists (`PRESENTER_WALKTHROUGH.md`).

## 4. Earlier semantic layers (not served while this layer is present)

| Layer | Status |
|---|---|
| `structured_relation_entity_overlap` (diverse campaign) | Superseded |
| Labelled revalidation | Superseded |
| Sequential T4 | Superseded |

These layers' verdicts differ from the embedding-RAG ones; for example, the diverse campaign had WD-singer plausible 1,287 / implausible 55. They remain in the archive for provenance and are never mixed into counts.
