#!/usr/bin/env python3
"""Merge the OMNIA embedding-RAG campaign into the archive as a new, preferred semantic layer.

Gates (any failure aborts without writing):
  * every structurally retained candidate of the dataset has a prompt, and every prompt has >= 1 attempt;
  * semantic identities are a subset of the structural retained set (no filtered-out candidate is validated);
  * one canonical record per candidate, chosen BEFORE looking at verdicts: earliest ok attempt (started_at),
    otherwise the latest failed attempt; duplicates are counted and reported, never voted;
  * all ok records carry the same model digest.
Historical layers (diverse_regions_demo, labeled_semantic_demo, sequential_demo) are not modified.
Optionally (--wd-labels) installs WD-singer labels_v2 as the served labels.json (backup kept) and updates
the dataset manifest hash. A new archive_id is derived from the parent id and every new file hash.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "runtime_data" / "icde_archive_v3"
IMPORT = ROOT / "runtime_data" / "icde_import_v1" / "datasets"
DIRNAME = "embedding_rag_demo"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def tkey(h: str, r: str, t: str) -> str:
    return json.dumps([h, r, t], ensure_ascii=False, separators=(",", ":"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--camp", required=True)
    ap.add_argument("--datasets", default="WD-singer,NELL23K")
    ap.add_argument("--wd-labels", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    camp = Path(a.camp)
    protocol = json.loads((camp / "protocol.json").read_text(encoding="utf-8"))
    man_path = ARCHIVE / "archive_manifest.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))
    parent = man["archive_id"]
    staged: dict = {}
    index = {"campaign": camp.name, "parent_archive_id": parent, "protocol": protocol, "datasets": {}}
    for ds in [x for x in a.datasets.split(",") if x]:
        retained = {tkey(x["h"], x["r"], x["t"]) for x in json.loads((ARCHIVE / "diverse_regions_demo" / ds / "structural" / "filter.json").read_text(encoding="utf-8"))["retained"]} \
            if (ARCHIVE / "diverse_regions_demo" / ds / "structural" / "filter.json").exists() else None
        if retained is None:
            retained = {tkey(*json.loads(l)["key"]) for l in open(camp / ds / "rag" / "prompts.jsonl", encoding="utf-8")}
            print(ds, "WARNING: archive filter.json not found; using prompt set as retained set")
        prompts = {tkey(*o["key"]): o for o in (json.loads(l) for l in open(camp / ds / "rag" / "prompts.jsonl", encoding="utf-8") if l.strip())}
        attempts: dict = {}
        for f in sorted((camp / ds / "rag" / "results").glob("*.jsonl")):
            for l in open(f, encoding="utf-8"):
                if l.strip():
                    o = json.loads(l)
                    attempts.setdefault(tkey(*o["key"]), []).append(o)
        assert set(prompts) == retained, f"{ds}: prompts {len(prompts)} != retained {len(retained)}"
        missing = retained - set(attempts)
        assert not missing, f"{ds}: {len(missing)} retained candidates have no attempt"
        assert set(attempts) <= retained, f"{ds}: semantic records outside the retained set"
        by_key, counts, dup, digests = {}, {}, 0, set()
        for k, atts in attempts.items():
            oks = sorted((x for x in atts if x.get("status") == "ok"), key=lambda x: x.get("started_at") or "")
            chosen = oks[0] if oks else sorted(atts, key=lambda x: x.get("started_at") or "")[-1]
            dup += max(0, len(oks) - 1)
            if chosen.get("status") == "ok":
                digests.add(chosen.get("model_digest"))
            p = prompts[k]
            by_key[k] = {
                "verdict": chosen.get("verdict"), "parsed_score": chosen.get("parsed_score"), "status": chosen.get("status"),
                "answer": chosen.get("raw"), "prompt": p["prompt"], "query": p["query"],
                "retrieved_triples": [{"h": x["triple"][0], "r": x["triple"][1], "t": x["triple"][2]} for x in p["retrieved"] if x.get("triple")],
                "retrieved_text": [x["text"] for x in p["retrieved"]], "retrieved_l2": [x["l2"] for x in p["retrieved"]],
                "labels": p["labels"], "label_gaps": p["label_gaps"],
                "model": chosen.get("model"), "model_digest": chosen.get("model_digest"), "latency_s": chosen.get("latency_s"),
                "worker": chosen.get("worker"), "attempt": chosen.get("attempt"), "started_at": chosen.get("started_at"),
                "transe_l2": p.get("transe_l2"), "provenance_class": p.get("provenance_class"),
            }
            v = chosen.get("verdict") if chosen.get("status") == "ok" else chosen.get("status")
            counts[v] = counts.get(v, 0) + 1
        assert len(digests) == 1, f"{ds}: mixed model digests {digests}"
        staged[ds] = by_key
        index["datasets"][ds] = {"n": len(by_key), "retained": len(retained), "counts": counts, "duplicate_ok_attempts": dup,
                                 "model_digest": next(iter(digests)), "candidates_with_label_gaps": sum(1 for v in by_key.values() if v["label_gaps"])}
        print(ds, json.dumps(index["datasets"][ds]))
    if a.dry_run:
        print("DRY RUN: nothing written")
        return 0
    stamp = time.strftime("%Y%m%d_%H%M%S")
    shutil.copy2(man_path, ARCHIVE / f"archive_manifest.json.bak_pre_embedding_rag_{stamp}")
    dest = ARCHIVE / DIRNAME
    if dest.exists():
        shutil.move(str(dest), str(ARCHIVE / f"{DIRNAME}.bak_{stamp}"))
    dest.mkdir(parents=True)
    new_files = {}
    for ds, by_key in staged.items():
        (dest / ds).mkdir()
        p = dest / ds / "semantic_by_key.json"
        p.write_text(json.dumps(by_key, ensure_ascii=False, indent=1), encoding="utf-8")
        new_files[f"{DIRNAME}/{ds}/semantic_by_key.json"] = {"sha256": sha(p), "bytes": p.stat().st_size}
    (dest / "protocol.json").write_text(json.dumps(protocol, indent=2), encoding="utf-8")
    idx = dest / "index.json"
    index["built_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    idx.write_text(json.dumps(index, indent=2), encoding="utf-8")
    new_files[f"{DIRNAME}/index.json"] = {"sha256": sha(idx), "bytes": idx.stat().st_size}
    labels_note = None
    if a.wd_labels:
        lab_dir = IMPORT / "WD-singer"
        v2 = json.loads((lab_dir / "labels_v2.json").read_text(encoding="utf-8"))
        old = lab_dir / "labels.json"
        backup = lab_dir / "labels.codex_only.json"
        if not backup.exists():
            shutil.copy2(old, backup)
        served = {"source": v2["source"], "fetched_at": v2["fetched_at"], "coverage": {k: v2["coverage"][k] for k in ("entities", "relations")},
                  "entities": v2["entities"], "relations": v2["relations"], "provenance": v2["provenance"]}
        old.write_text(json.dumps(served, ensure_ascii=False), encoding="utf-8")
        dman_p = lab_dir / "manifest.json"
        dman = json.loads(dman_p.read_text(encoding="utf-8"))
        dman["output_files"]["labels.json"] = {"bytes": old.stat().st_size, "sha256": sha(old)}
        dman_p.write_text(json.dumps(dman, indent=2), encoding="utf-8")
        labels_note = {"WD-singer_labels_sha256": sha(old), "WD-singer_import_manifest_sha256": sha(dman_p), "coverage": served["coverage"], "backup": backup.name}
        dsets = man["datasets"]
        dsec = dsets["WD-singer"] if isinstance(dsets, dict) else next(x for x in dsets if x.get("id") == "WD-singer")
        dsec["import_manifest_sha256_previous"] = dsec.get("import_manifest_sha256")
        dsec["import_manifest_sha256"] = sha(dman_p)  # labels.json hash lives in the import manifest; the graph is unchanged
        print("WD labels installed", labels_note)
    blob = json.dumps({"parent": parent, "files": new_files, "labels": labels_note}, sort_keys=True).encode()
    new_id = hashlib.sha256(blob).hexdigest()[:16]
    man["files"].update(new_files)
    man["parent_archive_id"] = parent
    man["archive_id"] = new_id
    totals: dict = {}
    for d in index["datasets"].values():
        for k, v in d["counts"].items():
            totals[k] = totals.get(k, 0) + v
    man["embedding_rag"] = {"dirname": DIRNAME, "campaign": camp.name, "datasets": sorted(staged), "totals": totals,
                            "rag_protocol": protocol.get("rag_protocol"), "labels": labels_note,
                            "note": "Preferred semantic layer (manuscript protocol). Historical layers preserved unchanged."}
    man_path.write_text(json.dumps(man, indent=2) + "\n", encoding="utf-8")
    print("archive_id", new_id, "parent", parent)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
