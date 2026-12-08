#!/usr/bin/env python3
"""Merge diverse_regions_v1 campaign into archive as a new immutable layer.

Preserves sequential_demo / 8791fc parent bytes. Produces a new archive_id with
parent_archive_id pointing at the current archive. Does not mutate sequential T4.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "runtime_data" / "icde_archive_v3"
DIRNAME = "diverse_regions_demo"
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
    camps = sorted((ROOT / "campaigns").glob("icde_diverse_regions_v1_*"), key=lambda p: p.name, reverse=True)
    if not camps:
        raise SystemExit("missing diverse_regions campaign")
    return camps[0]


def main() -> int:
    camp = find_campaign()
    sci = json.loads((camp / "scientific_summary.json").read_text(encoding="utf-8"))
    protocol = json.loads((camp / "protocol.json").read_text(encoding="utf-8"))
    inventory = json.loads((camp / "cohort_inventory.json").read_text(encoding="utf-8"))
    regions_cov = (camp / "coverage.csv").read_text(encoding="utf-8") if (camp / "coverage.csv").exists() else ""

    dest = ARCHIVE / DIRNAME
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    for name in ("protocol.json", "scientific_summary.json", "cohort_inventory.json", "cohort_manifest.json", "SEED_POLICY.json", "coverage.csv", "structural_summary.json", "semantic_summary.json"):
        src = camp / name
        if src.exists():
            shutil.copy2(src, dest / name)

    man_path = ARCHIVE / "archive_manifest.json"
    bak = ARCHIVE / f"archive_manifest.json.bak_pre_diverse_{time.strftime('%Y%m%d_%H%M%S')}"
    shutil.copy2(man_path, bak)
    man = json.loads(man_path.read_text(encoding="utf-8"))
    parent_id = man.get("archive_id")

    index: Dict[str, Any] = {
        "campaign": camp.name,
        "population": "diverse_regions_v1",
        "parent_archive_id": parent_id,
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "policy": {
            "keep_rule": protocol.get("keep_rule"),
            "score_norm": protocol.get("score_norm"),
            "thresholds": protocol.get("thresholds"),
            "model_semantic": protocol.get("model_semantic"),
            "rag_protocol": protocol.get("rag_protocol"),
            "source": "diverse_regions_v1 gated structured RAG+Mistral on structurally retained candidates",
        },
        "datasets": {},
        "totals": {},
    }

    total_in = total_ret = total_filt = total_pl = total_impl = 0

    for ds in DATASETS:
        ds_src = camp / ds
        ds_dst = dest / ds
        ds_dst.mkdir(parents=True)
        shutil.copytree(ds_src / "structural", ds_dst / "structural")
        if (ds_src / "semantic").exists():
            shutil.copytree(ds_src / "semantic", ds_dst / "semantic")
        if (ds_src / "regions.json").exists():
            shutil.copy2(ds_src / "regions.json", ds_dst / "regions.json")
        if (ds_src / "prepared_cohort.jsonl").exists():
            shutil.copy2(ds_src / "prepared_cohort.jsonl", ds_dst / "prepared_cohort.jsonl")

        filt = json.loads((ds_src / "structural" / "filter.json").read_text(encoding="utf-8"))
        scores = {}
        with (ds_src / "structural" / "all_scores.jsonl").open(encoding="utf-8") as f:
            for line in f:
                o = json.loads(line)
                scores[(o["h"], o["r"], o["t"])] = o

        sem_map: Dict[str, Any] = {}
        sem_path = ds_src / "semantic" / "records.jsonl"
        if sem_path.exists():
            with sem_path.open(encoding="utf-8") as f:
                for line in f:
                    if not line.strip():
                        continue
                    try:
                        row = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    sem_map[triple_key(row["h"], row["r"], row["t"])] = {
                        "verdict": row.get("verdict"),
                        "parsed_score": row.get("parsed_score"),
                        "status": row.get("status"),
                        "model": row.get("model"),
                        "model_digest": row.get("model_digest"),
                        "answer": row.get("raw") or row.get("answer"),
                        "prompt": row.get("prompt"),
                        "retrieved_triples": row.get("retrieved_triples") or [],
                        "transe_l2": row.get("transe_l2"),
                        "prep_rank": row.get("prep_rank"),
                        "provenance_class": row.get("provenance_class"),
                    }

        by_key: Dict[str, Any] = {}
        cohort_rows: List[Dict[str, Any]] = []

        def upsert(row: dict, decision: str) -> None:
            h, r, t = row["h"], row["r"], row["t"]
            k = triple_key(h, r, t)
            sc = scores.get((h, r, t), {})
            dist = row.get("transe_l2")
            if dist is None:
                dist = sc.get("transe_l2")
            entry = {
                "head": h,
                "relation": r,
                "tail": t,
                "decision": decision,
                "transe_l2": float(dist) if dist is not None else None,
                "tau": filt.get("tau"),
                "prep_rank": row.get("prep_rank") or sc.get("prep_rank"),
                "provenance_class": row.get("provenance_class") or sc.get("provenance_class"),
                "sources": sc.get("sources"),
                "rule_id": sc.get("rule_id"),
                "semantic": sem_map.get(k),
            }
            by_key[k] = entry
            cohort_rows.append(
                {
                    "key": k,
                    "head": h,
                    "relation": r,
                    "tail": t,
                    "decision": decision,
                    "transe_l2": entry["transe_l2"],
                    "prep_rank": entry["prep_rank"],
                    "provenance_class": entry["provenance_class"],
                    "verdict": (entry.get("semantic") or {}).get("verdict") if entry.get("semantic") else None,
                    "sources": entry.get("sources"),
                    "rule_id": entry.get("rule_id"),
                }
            )

        for row in filt.get("retained") or []:
            upsert(row, "retained")
        for row in filt.get("filtered_out") or []:
            upsert(row, "filtered_out")
        for row in filt.get("unscored") or []:
            upsert(row, "unscored")

        # Prefer prepared_cohort provenance/sources when available
        prep_path = ds_src / "prepared_cohort.jsonl"
        if prep_path.exists():
            with prep_path.open(encoding="utf-8") as f:
                for line in f:
                    o = json.loads(line)
                    k = triple_key(o["h"], o["r"], o["t"])
                    if k in by_key:
                        by_key[k]["sources"] = o.get("sources") or by_key[k].get("sources")
                        by_key[k]["rule_id"] = o.get("rule_id") or by_key[k].get("rule_id")
                        by_key[k]["provenance_class"] = o.get("provenance_class") or by_key[k].get("provenance_class")
                        by_key[k]["rule_confidence"] = o.get("rule_confidence")
                        by_key[k]["rule_support"] = o.get("rule_support")
                        by_key[k]["in_a0_pool"] = o.get("in_a0_pool")
                        by_key[k]["in_rule_pool"] = o.get("in_rule_pool")
                        by_key[k]["in_v1_pool"] = o.get("in_v1_pool")
            for row in cohort_rows:
                meta = by_key.get(row["key"]) or {}
                row["sources"] = meta.get("sources")
                row["rule_id"] = meta.get("rule_id")
                row["provenance_class"] = meta.get("provenance_class")
                row["rule_confidence"] = meta.get("rule_confidence")
                row["rule_support"] = meta.get("rule_support")

        cohort_rows.sort(key=lambda r: (r["prep_rank"] is None, r["prep_rank"] if r["prep_rank"] is not None else 10**9, r["key"]))
        cohort_path = ds_dst / "cohort.jsonl"
        with cohort_path.open("w", encoding="utf-8") as f:
            for row in cohort_rows:
                f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")

        (ds_dst / "by_key.json").write_text(json.dumps(by_key, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        (ds_dst / "semantic_by_key.json").write_text(json.dumps(sem_map, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        pl = sum(1 for r in cohort_rows if r.get("verdict") == "plausible")
        impl = sum(1 for r in cohort_rows if r.get("verdict") == "implausible")
        prov = {"cluster_only": 0, "rule_only": 0, "both": 0, "unknown": 0}
        for r in cohort_rows:
            p = r.get("provenance_class") or "unknown"
            prov[p] = prov.get(p, 0) + 1

        n_in = len(cohort_rows)
        n_ret = sum(1 for r in cohort_rows if r["decision"] == "retained")
        n_filt = sum(1 for r in cohort_rows if r["decision"] == "filtered_out")
        total_in += n_in
        total_ret += n_ret
        total_filt += n_filt
        total_pl += pl
        total_impl += impl

        index["datasets"][ds] = {
            "n_by_key": len(by_key),
            "n_cohort": len(cohort_rows),
            "n_retained": n_ret,
            "n_filtered_out": n_filt,
            "plausible": pl,
            "implausible": impl,
            "provenance_totals": prov,
            "regions": inventory.get("datasets", {}).get(ds, {}).get("n_regions"),
            "by_key_sha256": sha256_file(ds_dst / "by_key.json"),
            "cohort_sha256": sha256_file(cohort_path),
            "tau": filt.get("tau"),
        }

    index["totals"] = {
        "input": total_in,
        "retained": total_ret,
        "filtered_out": total_filt,
        "plausible": total_pl,
        "implausible": total_impl,
    }
    index_path = dest / "index.json"
    index_path.write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")

    blob = (parent_id or "").encode() + b"|diverse_regions_v1|" + index_path.read_bytes()
    new_id = hashlib.sha256(blob).hexdigest()[:16]

    man["archive_id"] = new_id
    man["parent_archive_id"] = parent_id
    # Keep sequential layer intact; add diverse layer as primary demo population metadata
    man["diverse_regions"] = {
        "campaign": camp.name,
        "dirname": DIRNAME,
        "population": "diverse_regions_v1",
        "index_sha256": sha256_file(index_path),
        "datasets": list(DATASETS),
        "totals": index["totals"],
        "merged_at": index["built_at"],
        "policy": index["policy"],
        "preserves_sequential_archive": True,
        "do_not_mutate": "8791fc978e9922ee sequential_T4 scientific record remains readable via sequential layer",
    }
    files = man.setdefault("files", {})
    for p in sorted(dest.rglob("*")):
        if not p.is_file():
            continue
        rel = str(p.relative_to(ARCHIVE)).replace("\\", "/")
        files[rel] = {"sha256": sha256_file(p), "bytes": p.stat().st_size}
    man["files"] = files

    for d in man.get("datasets", []):
        if d.get("id") in DATASETS:
            sec = d.setdefault("diverse_regions", {})
            sec["state"] = "recorded"
            sec["campaign"] = camp.name
            sec["population"] = "diverse_regions_v1"
            sec["n_input"] = index["datasets"][d["id"]]["n_cohort"]
            sec["n_retained"] = index["datasets"][d["id"]]["n_retained"]
            sec["provenance_totals"] = index["datasets"][d["id"]]["provenance_totals"]

    man_path.write_text(json.dumps(man, indent=2) + "\n", encoding="utf-8")

    out = {
        "parent_archive_id": parent_id,
        "archive_id": new_id,
        "campaign": camp.name,
        "population": "diverse_regions_v1",
        "totals": index["totals"],
        "manifest_backup": str(bak),
        "diverse_dir": str(dest),
        "coverage_csv_bytes": len(regions_cov.encode("utf-8")),
    }
    out_path = ROOT / "docs" / "final-demo-redesign" / "d_series_provenance" / "D4_merge_result.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
