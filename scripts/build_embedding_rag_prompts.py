#!/usr/bin/env python3
"""Build OMNIA embedding-similarity RAG prompts (original protocol) for structurally retained candidates.

Faithful to upstream OMNIA (reference_sources/OMNIA-upstream, commit ab855bb):
  experiment/prep_llm.py::create_retriever  CSVLoader -> SemanticChunker(HuggingFaceEmbeddings())
                                            -> FAISS.from_documents(docs, HuggingFaceEmbeddings()) -> k=2 similarity
  experiment/prep_llm.py::get_triple_sentence  query "Head:{h}\\t Relation:{r}\\t Tail:{t}"
  experiment/prep_llm.py::RAG_triple       template (extracted verbatim from the upstream source with ast)
  experiment/prep_llm.py::prompt_answer    ChatPromptTemplate.from_template(template) -> Ollama(mistral, temperature 0.1)
The rendered prompt string is the exact text langchain sends to Ollama (ChatPromptValue.to_string()).

Documented engineering adaptations (not in upstream):
  * entity/relation identifiers are decoded with verified dataset labels before indexing (upstream CSVs
    already carried names); canonical ids are kept in every record;
  * the index is built from the canonical observed training graph (train.tsv) only;
  * embeddings run on CUDA when available (same model weights, sentence-transformers/all-mpnet-base-v2).
LLM inference happens elsewhere (scripts/hpc_rag/rag_worker.py); this script performs no LLM call.
"""
from __future__ import annotations

import argparse
import ast
import csv
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

DEMO = Path(__file__).resolve().parents[1]
UPSTREAM = DEMO / "reference_sources" / "OMNIA-upstream" / "experiment" / "prep_llm.py"
CANON = DEMO.parent / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201" / "manifests" / "canonical"
LABELS = DEMO / "runtime_data" / "icde_import_v1" / "datasets"
PARENT = DEMO / "campaigns" / "icde_diverse_regions_v1_20261208_014047"
TOP_K = 2


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def upstream_rag_template() -> str:
    tree = ast.parse(UPSTREAM.read_text(encoding="utf-8"))
    for fn in ast.walk(tree):
        if isinstance(fn, ast.FunctionDef) and fn.name == "RAG_triple":
            for node in fn.body:
                if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", None) == "template":
                    return ast.literal_eval(node.value)
    raise RuntimeError("RAG_triple template not found in upstream source")


def load_labels(ds: str) -> tuple[dict, dict, str]:
    for name in ("labels_v2.json", "labels.json"):
        p = LABELS / ds / name
        if p.exists():
            d = json.loads(p.read_text(encoding="utf-8"))
            return d.get("entities") or {}, d.get("relations") or {}, f"{name}:{sha256(p)[:16]}"
    return {}, {}, "none"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--camp", required=True)
    ap.add_argument("--datasets", default="WD-singer,NELL23K")
    ap.add_argument("--device", default="cuda")
    args = ap.parse_args()

    try:  # langchain_core still reads these legacy globals from the installed langchain package
        import langchain

        for attr, val in (("debug", False), ("verbose", False), ("llm_cache", None)):
            if not hasattr(langchain, attr):
                setattr(langchain, attr, val)
    except ImportError:
        pass
    from langchain_community.document_loaders.csv_loader import CSVLoader
    from langchain_community.embeddings import HuggingFaceEmbeddings
    from langchain_community.vectorstores import FAISS
    from langchain_core.prompts import ChatPromptTemplate
    from langchain_experimental.text_splitter import SemanticChunker

    template = upstream_rag_template()
    prompt_t = ChatPromptTemplate.from_template(template)
    camp = Path(args.camp)
    camp.mkdir(parents=True, exist_ok=True)
    emb_kwargs = {"model_kwargs": {"device": args.device}}
    embedder = HuggingFaceEmbeddings(**emb_kwargs)
    model_name = embedder.model_name
    protocol = {
        "campaign": camp.name,
        "parent_campaign": PARENT.name,
        "rag_protocol": "omnia_embedding_similarity_faiss",
        "embedding_similarity_rag": True,
        "upstream_source": "fieng94/OMNIA@ab855bb58963b3f19e14dd24ff47cedad4e6b00d experiment/prep_llm.py",
        "upstream_file_sha256": sha256(UPSTREAM),
        "template_sha256": hashlib.sha256(template.encode()).hexdigest(),
        "embedding_model": model_name,
        "embedding_device": args.device,
        "chunker": "langchain_experimental SemanticChunker(HuggingFaceEmbeddings()) defaults",
        "vector_store": "langchain_community FAISS.from_documents (IndexFlatL2), search_type=similarity",
        "top_k": TOP_K,
        "query_format": "Head:{head}\\t Relation:{relation}\\t Tail:{tail}",
        "prompt_rendering": "ChatPromptTemplate.from_template(template).invoke({triple, context}).to_string()",
        "llm": {"model": "mistral:latest", "temperature": 0.1, "endpoint": "/api/generate", "stream": False},
        "verdict_parse": "Score: 1 -> plausible, 0 -> implausible, -1 -> uncertain (original 'If you don't know' option); else unparseable",
        "adaptations": [
            "identifiers decoded with verified dataset labels before indexing (upstream CSVs carried names)",
            "index built from canonical observed train.tsv only (no valid/test/candidates)",
            "embedding on CUDA when available (same weights)",
        ],
        "built_at": datetime.now(timezone.utc).isoformat(),
        "datasets": {},
    }
    prev = camp / "protocol.json"
    if prev.exists():  # building datasets in separate runs keeps the earlier dataset entries
        protocol["datasets"] = json.loads(prev.read_text(encoding="utf-8")).get("datasets", {})
    for ds in [x.strip() for x in args.datasets.split(",") if x.strip()]:
        ents, rels, lab_fp = load_labels(ds)
        lab = lambda x, m: m.get(x) or x  # noqa: E731 — honest id fallback when no verified label exists
        out = camp / ds / "rag"
        out.mkdir(parents=True, exist_ok=True)
        train = CANON / ds / "train.tsv"
        rows, seen = [], set()
        for line in train.read_text(encoding="utf-8").splitlines():
            p = line.split("\t")
            if len(p) == 3 and tuple(p) not in seen:
                seen.add(tuple(p))
                rows.append(p)
        csv_path = out / "train_labeled.csv"
        with csv_path.open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow(["Head", "Relation", "Tail"])
            for h, r, t in rows:
                w.writerow([lab(h, ents), lab(r, rels), lab(t, ents)])
        docs = CSVLoader(file_path=str(csv_path), encoding="utf-8").load()
        documents = SemanticChunker(embedder).split_documents(docs)
        vector = FAISS.from_documents(documents, embedder)
        retriever = vector.as_retriever(search_type="similarity", search_kwargs={"k": TOP_K})
        chunk_rows = sum(1 for d in documents)
        filt = json.loads((PARENT / ds / "structural" / "filter.json").read_text(encoding="utf-8"))
        retained = filt["retained"]
        n_mismatch = 0
        with (out / "prompts.jsonl").open("w", encoding="utf-8") as f:
            for it in retained:
                h, r, t = it["h"], it["r"], it["t"]
                query = f"Head:{lab(h, ents)}\t Relation:{lab(r, rels)}\t Tail:{lab(t, ents)}"
                hits = vector.similarity_search_with_score(query, k=TOP_K)
                via_retriever = [d.page_content for d in retriever.invoke(query)]
                context = [d.page_content for d, _ in hits]
                if context != via_retriever:
                    n_mismatch += 1
                prompt = prompt_t.invoke({"triple": query, "context": context}).to_string()
                f.write(json.dumps({
                    "key": [h, r, t],
                    "labels": {"head": ents.get(h), "relation": rels.get(r), "tail": ents.get(t)},
                    "label_gaps": [x for x, m in ((h, ents), (r, rels), (t, ents)) if not m.get(x)],
                    "query": query,
                    "retrieved": [
                        {"row": d.metadata.get("row"), "triple": rows[d.metadata["row"]] if isinstance(d.metadata.get("row"), int) else None,
                         "text": d.page_content, "l2": float(s)}
                        for d, s in hits
                    ],
                    "prompt": prompt,
                    "transe_l2": it.get("transe_l2"),
                    "tau": it.get("tau"),
                    "provenance_class": it.get("provenance_class"),
                }, ensure_ascii=False) + "\n")
        protocol["datasets"][ds] = {
            "train_tsv_sha256": sha256(train),
            "train_unique_triples": len(rows),
            "labeled_csv_sha256": sha256(csv_path),
            "labels": lab_fp,
            "documents": len(docs),
            "chunks_after_semantic_chunker": chunk_rows,
            "faiss_ntotal": int(vector.index.ntotal),
            "retained_candidates": len(retained),
            "retriever_vs_scored_search_mismatches": n_mismatch,
            "candidates_with_label_gaps": sum(1 for it in retained if not (ents.get(it["h"]) and ents.get(it["t"]) and rels.get(it["r"]))),
        }
        print(ds, json.dumps(protocol["datasets"][ds]), flush=True)
    (camp / "protocol.json").write_text(json.dumps(protocol, indent=2), encoding="utf-8")
    print("WROTE", camp)


if __name__ == "__main__":
    sys.exit(main())
