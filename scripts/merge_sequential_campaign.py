"""Merge verified sequential T1–T4 campaign into the ICDE archive as an immutable sequential layer.

Preserves Option C archive bytes. Produces a new archive_id with parent_archive_id = current archive_id
(expected 5bf6dd828646c1f5). Does not overwrite historical S7 or supplementary_structural scores.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[1]
CAMPAIGN = ROOT / "campaigns" / "icde_sequential_demo_20261208_000448"
ARCHIVE = ROOT / "runtime_data" / "icde_archive_v3"
SEQ_DIRNAME = "sequential_demo"
CAMPAIGN_ID = "icde_sequential_demo_20261208_000448"
DATASETS = ("WD-singer", "NELL23K")
TIERS = ("T1", "T2", "T3", "T4")
DEFAULT_TIER = "T4"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def triple_key(h: str, r: str, t: str) -> str:
    return json.dumps([h, r, t], ensure_ascii=False, separators=(",", ":"))


def row_hrt(x: Any) -> Tuple[str, str, str]:
    if isinstance(x, dict):
        if "h" in x:
            return str(x["h"]), str(x["r"]), str(x["t"])
        return str(x["head"]), str(x["relation"]), str(x["tail"])
    return str(x[0]), str(x[1]), str(x[2])


def main() -> int:
    if not CAMPAIGN.exists():
        raise SystemExit(f"missing campaign {CAMPAIGN}")
    sci = json.loads((CAMPAIGN / "scientific_summary.json").read_text(encoding="utf-8"))
    protocol = json.loads((CAMPAIGN / "protocol.json").read_text(encoding="utf-8"))

    dest = ARCHIVE / SEQ_DIRNAME
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    # Copy campaign scientific tree (exclude huge logs if any under campaign root logs)
    for name in (
        "protocol.json",
        "scientific_summary.json",
        "cohort_inventory.json",
        "cohort_manifest.json",
    ):
        src = CAMPAIGN / name
        if src.exists():
            shutil.copy2(src, dest / name)

    index: Dict[str, Any] = {
        "campaign": CAMPAIGN_ID,
        "parent_archive_id": None,
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "default_tier": DEFAULT_TIER,
        "policy": {
            "keep_rule": protocol.get("keep_rule"),
            "score_norm": protocol.get("score_norm"),
            "thresholds": protocol.get("thresholds"),
            "model_semantic": protocol.get("model_semantic"),
            "source": "sequential gated RAG+Mistral on structurally retained candidates",
        },
        "datasets": {},
    }

    man_path = ARCHIVE / "archive_manifest.json"
    # backup before mutating
    bak = ARCHIVE / f"archive_manifest.json.bak_pre_sequential_{time.strftime('%Y%m%d_%H%M%S')}"
    shutil.copy2(man_path, bak)
    man = json.loads(man_path.read_text(encoding="utf-8"))
    parent_id = man.get("archive_id")
    index["parent_archive_id"] = parent_id

    total_in = total_ret = total_filt = 0
    total_pl = total_impl = 0

    for ds in DATASETS:
        ds_src = CAMPAIGN / ds
        ds_dst = dest / ds
        ds_dst.mkdir(parents=True)
        # copy structural/semantic/generation/integrity
        for sub in ("structural", "semantic", "generation"):
            shutil.copytree(ds_src / sub, ds_dst / sub)
        shutil.copy2(ds_src / "integrity.json", ds_dst / "integrity.json")
        if (ds_src / "review_ready.jsonl").exists():
            shutil.copy2(ds_src / "review_ready.jsonl", ds_dst / "review_ready.jsonl")

        by_key: Dict[str, Dict[str, Any]] = {}
        tier_meta: Dict[str, Any] = {}
        for tier in TIERS:
            filt = json.loads((ds_src / "structural" / f"{tier}_filter.json").read_text(encoding="utf-8"))
            retained = [row_hrt(x) for x in filt["retained"]]
            filtered = [row_hrt(x) for x in filt["filtered_out"]]
            sem_map: Dict[str, Dict[str, Any]] = {}
            with (ds_src / "semantic" / f"{tier}_records.jsonl").open(encoding="utf-8") as f:
                for line in f:
                    row = json.loads(line)
                    k = triple_key(row["h"], row["r"], row["t"])
                    sem_map[k] = {
                        "verdict": row.get("verdict"),
                        "parsed_score": row.get("parsed_score"),
                        "status": row.get("status"),
                        "model": row.get("model"),
                        "model_digest": row.get("model_digest"),
                        "latency_s": row.get("latency_s"),
                        "n_retrieved": len(row.get("retrieved_triples") or []),
                        "has_prompt": bool(row.get("prompt")),
                        "has_raw": bool(row.get("raw")),
                        "structural_decision": row.get("structural_decision"),
                        "transe_l2": row.get("transe_l2"),
                        "v1_rank": row.get("v1_rank"),
                    }
            # attach retained/filtered structural rows
            for h, r, t in retained:
                k = triple_key(h, r, t)
                dist = None
                rank = None
                # prefer semantic-attached distance if present
                if k in sem_map and sem_map[k].get("transe_l2") is not None:
                    dist = float(sem_map[k]["transe_l2"])
                    rank = sem_map[k].get("v1_rank")
                entry = by_key.setdefault(k, {"head": h, "relation": r, "tail": t, "tiers": {}})
                entry["tiers"][tier] = {
                    "decision": "retained",
                    "transe_l2": dist,
                    "v1_rank": rank,
                    "tau": filt.get("tau"),
                    "semantic": sem_map.get(k),
                }
                if tier == DEFAULT_TIER:
                    entry["decision"] = "retained"
                    entry["transe_l2"] = dist
                    entry["v1_rank"] = rank
                    entry["tau"] = filt.get("tau")
                    entry["semantic"] = sem_map.get(k)
            for h, r, t in filtered:
                k = triple_key(h, r, t)
                entry = by_key.setdefault(k, {"head": h, "relation": r, "tail": t, "tiers": {}})
                entry["tiers"][tier] = {
                    "decision": "filtered_out",
                    "transe_l2": None,
                    "v1_rank": None,
                    "tau": filt.get("tau"),
                    "semantic": None,
                }
                if tier == DEFAULT_TIER:
                    entry["decision"] = "filtered_out"
                    entry["transe_l2"] = None
                    entry["v1_rank"] = None
                    entry["tau"] = filt.get("tau")
                    entry["semantic"] = None

            # enrich distances from all_scores when available
            scores_path = ds_src / "structural" / f"{tier}_all_scores.jsonl"
            if scores_path.exists() and scores_path.stat().st_size:
                with scores_path.open(encoding="utf-8") as f:
                    for line in f:
                        row = json.loads(line)
                        h, r, t = row_hrt(row)
                        k = triple_key(h, r, t)
                        if k not in by_key:
                            continue
                        dist = row.get("transe_l2") or row.get("transe_distance") or row.get("distance")
                        rank = row.get("v1_rank") or row.get("candidate_rank")
                        if dist is not None:
                            by_key[k]["tiers"][tier]["transe_l2"] = float(dist)
                            if tier == DEFAULT_TIER:
                                by_key[k]["transe_l2"] = float(dist)
                        if rank is not None:
                            by_key[k]["tiers"][tier]["v1_rank"] = rank
                            if tier == DEFAULT_TIER:
                                by_key[k]["v1_rank"] = rank

            # copy full semantic records for default tier lookup (prompt/raw/context)
            if tier == DEFAULT_TIER:
                full_sem: Dict[str, Any] = {}
                with (ds_src / "semantic" / f"{tier}_records.jsonl").open(encoding="utf-8") as f:
                    for line in f:
                        row = json.loads(line)
                        full_sem[triple_key(row["h"], row["r"], row["t"])] = {
                            "verdict": row.get("verdict"),
                            "parsed_score": row.get("parsed_score"),
                            "status": row.get("status"),
                            "model": row.get("model"),
                            "model_digest": row.get("model_digest"),
                            "answer": row.get("raw") or row.get("answer"),
                            "prompt": row.get("prompt"),
                            "retrieved_triples": row.get("retrieved_triples") or [],
                            "transe_l2": row.get("transe_l2"),
                            "v1_rank": row.get("v1_rank"),
                        }
                (ds_dst / "semantic_by_key_T4.json").write_text(
                    json.dumps(full_sem, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
                )

            tier_meta[tier] = {
                "n_input": len(retained) + len(filtered) + len(filt.get("unscored") or []),
                "n_retained": len(retained),
                "n_filtered_out": len(filtered),
                "n_semantic": len(sem_map),
                "tau": filt.get("tau"),
                "filter_sha256": sha256_file(ds_src / "structural" / f"{tier}_filter.json"),
                "semantic_sha256": sha256_file(ds_src / "semantic" / f"{tier}_records.jsonl"),
            }

        # ordered T4 cohort for listing
        t4_rows: List[Dict[str, Any]] = []
        for k, v in by_key.items():
            if DEFAULT_TIER not in v.get("tiers", {}):
                continue
            t4_rows.append(
                {
                    "key": k,
                    "head": v["head"],
                    "relation": v["relation"],
                    "tail": v["tail"],
                    "decision": v.get("decision"),
                    "transe_l2": v.get("transe_l2"),
                    "v1_rank": v.get("v1_rank"),
                    "verdict": (v.get("semantic") or {}).get("verdict") if v.get("semantic") else None,
                }
            )
        t4_rows.sort(key=lambda r: (r["v1_rank"] is None, r["v1_rank"] if r["v1_rank"] is not None else 10**9, r["key"]))
        cohort_path = ds_dst / "T4_cohort.jsonl"
        with cohort_path.open("w", encoding="utf-8") as f:
            for row in t4_rows:
                f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")

        idx_path = ds_dst / "by_key.json"
        idx_path.write_text(json.dumps(by_key, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        t4 = tier_meta["T4"]
        total_in += t4["n_input"]
        total_ret += t4["n_retained"]
        total_filt += t4["n_filtered_out"]
        # verdict counts from default-tier semantics
        pl = sum(1 for r in t4_rows if r.get("verdict") == "plausible")
        impl = sum(1 for r in t4_rows if r.get("verdict") == "implausible")
        total_pl += pl
        total_impl += impl

        index["datasets"][ds] = {
            "tiers": tier_meta,
            "n_by_key": len(by_key),
            "n_t4_cohort": len(t4_rows),
            "t4_plausible": pl,
            "t4_implausible": impl,
            "by_key_sha256": sha256_file(idx_path),
            "cohort_sha256": sha256_file(cohort_path),
            "integrity_sha256": sha256_file(ds_dst / "integrity.json"),
        }

    index["totals"] = {
        "input": total_in,
        "retained": total_ret,
        "filtered_out": total_filt,
        "plausible": total_pl,
        "implausible": total_impl,
    }
    index["scientific_summary_sha256"] = sha256_file(dest / "scientific_summary.json") if (dest / "scientific_summary.json").exists() else None
    index_path = dest / "index.json"
    index_path.write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")

    blob = (parent_id or "").encode() + b"|sequential|" + index_path.read_bytes()
    new_id = hashlib.sha256(blob).hexdigest()[:16]

    man["archive_id"] = new_id
    man["parent_archive_id"] = parent_id
    man["sequential"] = {
        "campaign": CAMPAIGN_ID,
        "dirname": SEQ_DIRNAME,
        "index_sha256": sha256_file(index_path),
        "default_tier": DEFAULT_TIER,
        "datasets": list(DATASETS),
        "totals": index["totals"],
        "merged_at": index["built_at"],
        "policy": index["policy"],
        "scientific_summary": sci,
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
            sec = d.setdefault("sequential", {})
            sec["state"] = "recorded"
            sec["campaign"] = CAMPAIGN_ID
            sec["default_tier"] = DEFAULT_TIER
            sec["n_input"] = index["datasets"][d["id"]]["tiers"]["T4"]["n_input"]
            sec["n_retained"] = index["datasets"][d["id"]]["tiers"]["T4"]["n_retained"]

    man_path.write_text(json.dumps(man, indent=2) + "\n", encoding="utf-8")

    out = {
        "parent_archive_id": parent_id,
        "archive_id": new_id,
        "campaign": CAMPAIGN_ID,
        "totals": index["totals"],
        "manifest_backup": str(bak),
        "sequential_dir": str(dest),
    }
    out_path = ROOT / "docs" / "final-demo-redesign" / "final_conference_release" / "F02_merge_result.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
