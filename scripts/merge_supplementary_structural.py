"""Merge verified V1 top-200 TransE scores into the ICDE archive as a supplementary layer.

Preserves historical archive bytes and S7 pool. Historical exact-triple distances win on conflict.
Produces a new archive_id that references the parent historical archive.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[1]
CAMPAIGN = ROOT / "campaigns" / "icde_struct_top200_20261207_v1"
ARCHIVE = ROOT / "runtime_data" / "icde_archive_v3"
SUP_DIRNAME = "supplementary_structural"
CAMPAIGN_ID = "icde_struct_top200_20261207_v1"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def triple_key(h: str, r: str, t: str) -> str:
    return json.dumps([h, r, t], ensure_ascii=False, separators=(",", ":"))


def main() -> int:
    summary = json.loads((CAMPAIGN / "campaign_summary.json").read_text(encoding="utf-8"))
    passed = [d for d, v in summary["datasets"].items() if v.get("status") == "pass"]
    if not passed:
        raise SystemExit("no passing datasets in campaign summary")

    dest = ARCHIVE / SUP_DIRNAME
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    index: Dict[str, Any] = {
        "campaign": CAMPAIGN_ID,
        "parent_archive_id": None,
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "policy": {
            "historical_s7_wins": True,
            "historical_filtering_decision": None,
            "distance_norm": "L2",
            "candidate_method": "OMNIA+/V1 top-200",
        },
        "datasets": {},
    }

    man_path = ARCHIVE / "archive_manifest.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))
    parent_id = man.get("archive_id")
    index["parent_archive_id"] = parent_id

    total_finite = 0
    total_overlap = 0
    for ds in passed:
        src = CAMPAIGN / ds / "v1_top200_scores.jsonl"
        if not src.exists():
            raise SystemExit(f"missing scores for {ds}: {src}")
        ds_dir = dest / ds
        ds_dir.mkdir(parents=True)
        out_scores = ds_dir / "v1_top200_scores.jsonl"
        shutil.copy2(src, out_scores)
        shutil.copy2(CAMPAIGN / ds / "manifest.json", ds_dir / "manifest.json")
        # compact key->record index for O(1) lookups at serve time
        by_key: Dict[str, Dict[str, Any]] = {}
        with src.open(encoding="utf-8") as f:
            for line in f:
                row = json.loads(line)
                if row.get("transe_distance") is None:
                    continue
                key = triple_key(row["head"], row["relation"], row["tail"])
                by_key[key] = {
                    "transe_l2": float(row["transe_distance"]),
                    "candidate_rank": row.get("candidate_rank"),
                    "source": row.get("source"),
                    "checkpoint_sha256": row.get("checkpoint_sha256"),
                    "scoring_campaign": row.get("scoring_campaign"),
                    "threshold_reference": row.get("threshold_reference"),
                    "historical_s7_distance": row.get("historical_s7_distance"),
                    "historical_filtering_decision": row.get("historical_filtering_decision"),
                    "distance_norm": row.get("distance_norm", "L2"),
                }
        idx_path = ds_dir / "by_key.json"
        idx_path.write_text(json.dumps(by_key, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        ds_man = json.loads((CAMPAIGN / ds / "manifest.json").read_text(encoding="utf-8"))
        index["datasets"][ds] = {
            "n_rows": ds_man["n_rows"],
            "n_finite": ds_man["n_finite"],
            "n_historical_overlap": ds_man["n_historical_overlap"],
            "scores_sha256": sha256_file(out_scores),
            "index_sha256": sha256_file(idx_path),
            "checkpoint_sha256": ds_man["checkpoint_sha256"],
            "gate_pass": bool(ds_man.get("gate", {}).get("pass")),
            "full_s7_pass": bool(ds_man.get("full_s7", {}).get("pass")),
        }
        total_finite += int(ds_man["n_finite"])
        total_overlap += int(ds_man["n_historical_overlap"])

    shutil.copy2(CAMPAIGN / "campaign_summary.json", dest / "campaign_summary.json")
    shutil.copy2(CAMPAIGN / "gate_preregistered.json", dest / "gate_preregistered.json")
    index["totals"] = {
        "datasets_passed": len(passed),
        "n_finite": total_finite,
        "n_historical_overlap": total_overlap,
        "n_incremental": total_finite - total_overlap,
        "denominator_v1_all_datasets": 2000,
        "denominator_eligible_nine": 1800,
    }
    index_path = dest / "index.json"
    index_path.write_text(json.dumps(index, indent=2), encoding="utf-8")

    # New archive identity: hash of parent id + supplementary index content
    blob = (parent_id or "").encode() + b"|" + index_path.read_bytes()
    new_id = hashlib.sha256(blob).hexdigest()[:16]

    # Update manifest: keep historical files table; add supplementary layer metadata
    man["archive_id"] = new_id
    man["parent_archive_id"] = parent_id
    man["supplementary"] = {
        "structural_campaign": CAMPAIGN_ID,
        "dirname": SUP_DIRNAME,
        "index_sha256": sha256_file(index_path),
        "datasets_passed": passed,
        "totals": index["totals"],
        "merged_at": index["built_at"],
        "policy": index["policy"],
    }
    # register supplementary files for startup hash verify
    files = man.setdefault("files", {})
    for p in sorted(dest.rglob("*")):
        if not p.is_file():
            continue
        rel = str(p.relative_to(ARCHIVE)).replace("\\", "/")
        files[rel] = {"sha256": sha256_file(p), "bytes": p.stat().st_size}

    # Mark structural section as recorded for all passed datasets (CoDEx-L unchanged)
    for d in man.get("datasets", []):
        if d.get("id") in passed:
            sec = d.setdefault("structural", {})
            # Keep existing S7 track metadata; annotate supplementary availability
            sec["state"] = "recorded"
            sec["supplementary_campaign"] = CAMPAIGN_ID
            sec["supplementary_n_finite"] = index["datasets"][d["id"]]["n_finite"]

    # Do not register archive_manifest.json in files (self-hash loop); only supplementary + historical artifacts.
    man["files"] = files
    man_path.write_text(json.dumps(man, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({
        "parent_archive_id": parent_id,
        "archive_id": new_id,
        "passed": passed,
        "totals": index["totals"],
        "supplementary_dir": str(dest),
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
