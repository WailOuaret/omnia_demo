#!/usr/bin/env python3
"""Merge labeled semantic campaign into archive as a new layer; preserve historical semantics.

Does NOT overwrite diverse_regions_demo historical records.jsonl.
Writes labeled_semantic_demo/ and updates archive_manifest to prefer labeled semantics
for WD-singer / NELL23K when present.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "runtime_data" / "icde_archive_v3"
DIRNAME = "labeled_semantic_demo"
DATASETS = ("WD-singer", "NELL23K")


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def triple_key(h: str, r: str, t: str) -> str:
    return json.dumps([h, r, t], ensure_ascii=False, separators=(",", ":"))


def find_campaign() -> Path:
    camps = sorted((ROOT / "campaigns").glob("icde_labeled_semantic_v1_*"), key=lambda p: p.name, reverse=True)
    if not camps:
        raise SystemExit("missing labeled semantic campaign")
    return camps[0]


def main() -> int:
    camp = find_campaign()
    protocol = json.loads((camp / "protocol.json").read_text(encoding="utf-8"))
    dest = ARCHIVE / DIRNAME
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    shutil.copy2(camp / "protocol.json", dest / "protocol.json")

    man_path = ARCHIVE / "archive_manifest.json"
    bak = ARCHIVE / f"archive_manifest.json.bak_pre_labeled_{time.strftime('%Y%m%d_%H%M%S')}"
    shutil.copy2(man_path, bak)
    man = json.loads(man_path.read_text(encoding="utf-8"))
    parent_id = man.get("archive_id")

    index: Dict[str, Any] = {
        "campaign": camp.name,
        "parent_archive_id": parent_id,
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "prompt_protocol": protocol.get("prompt_protocol"),
        "rag_protocol": protocol.get("rag_protocol"),
        "embedding_similarity_rag": False,
        "datasets": {},
    }

    for ds in DATASETS:
        src = camp / ds / "semantic" / "records.jsonl"
        if not src.exists():
            raise SystemExit(f"missing {src}")
        ds_dst = dest / ds
        ds_dst.mkdir(parents=True)
        shutil.copytree(camp / ds / "semantic", ds_dst / "semantic")
        # copy structural filter pointer from parent diverse campaign for identity
        parent_struct = ARCHIVE / "diverse_regions_demo" / ds / "structural"
        if parent_struct.exists():
            shutil.copytree(parent_struct, ds_dst / "structural")

        by_key: Dict[str, Any] = {}
        counts = {"plausible": 0, "implausible": 0, "insufficient": 0, "other": 0}
        for line in src.open(encoding="utf-8"):
            if not line.strip():
                continue
            o = json.loads(line)
            k = triple_key(o["h"], o["r"], o["t"])
            by_key[k] = {
                "verdict": o.get("verdict"),
                "parsed_score": o.get("parsed_score"),
                "status": o.get("status"),
                "model": o.get("model"),
                "model_digest": o.get("model_digest"),
                "answer": o.get("raw"),
                "prompt": o.get("prompt"),
                "retrieved_triples": o.get("retrieved_triples"),
                "labels": o.get("labels"),
                "prompt_triple_labeled": o.get("prompt_triple_labeled"),
                "rag_protocol": o.get("rag_protocol"),
                "embedding_similarity_rag": False,
                "prompt_protocol": o.get("prompt_protocol"),
                "source": "labeled_semantic_v1",
            }
            v = o.get("verdict")
            if v in counts:
                counts[v] += 1
            else:
                counts["other"] += 1
        (ds_dst / "semantic_by_key.json").write_text(json.dumps(by_key, ensure_ascii=False, indent=2), encoding="utf-8")
        index["datasets"][ds] = {
            "n": len(by_key),
            "counts": counts,
            "records_sha256": sha256_file(src),
        }
        print(ds, len(by_key), counts)

    (dest / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")

    # new archive id derived from labeled layer + parent
    blob = json.dumps({"parent": parent_id, "labeled": index}, sort_keys=True).encode()
    new_id = hashlib.sha256(blob).hexdigest()[:16]
    man["archive_id"] = new_id
    man["parent_archive_id"] = parent_id
    man["labeled_semantic"] = {
        "dirname": DIRNAME,
        "campaign": camp.name,
        "prompt_protocol": protocol.get("prompt_protocol"),
        "rag_protocol": protocol.get("rag_protocol"),
        "embedding_similarity_rag": False,
        "note": "Prefer labeled_semantic_demo semantic_by_key over diverse_regions opaque-id prompts. Historical diverse_regions semantic files preserved.",
    }
    man_path.write_text(json.dumps(man, indent=2) + "\n", encoding="utf-8")
    print("archive_id", new_id, "parent", parent_id, "bak", bak.name)
    print("NOTE: wire ArchiveStore.semantic_for to prefer labeled_semantic before deploy.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
