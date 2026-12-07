#!/usr/bin/env python3
"""Write per-dataset integrity.json and campaign scientific summary."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

CAMP = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local\campaigns\icde_sequential_demo_20261208_000448")


def sha_file(p: Path) -> str | None:
    if not p.exists():
        return None
    h = hashlib.sha256()
    h.update(p.read_bytes())
    return h.hexdigest()


def main() -> None:
    summary = {"campaign_id": CAMP.name, "parent_archive_id": "5bf6dd828646c1f5", "datasets": {}}
    for ds in ("WD-singer", "NELL23K"):
        integ = {"dataset": ds, "tiers": {}, "checks": []}
        for tier in ("T1", "T2", "T3", "T4"):
            fp = CAMP / ds / "structural" / f"{tier}_filter.json"
            filt = json.loads(fp.read_text(encoding="utf-8"))
            c = filt["counts"]
            ok = c["input"] == c["retained"] + c["filtered_out"] + c["unscored_or_ineligible"]
            sem_p = CAMP / ds / "semantic" / f"{tier}_summary.json"
            sem = json.loads(sem_p.read_text(encoding="utf-8")) if sem_p.exists() else None
            integ["tiers"][tier] = {
                "structural": c,
                "structural_conservation": ok,
                "semantic": sem,
                "filter_sha256": sha_file(fp),
                "semantic_summary_sha256": sha_file(sem_p),
            }
            if sem:
                integ["checks"].append(
                    {
                        "tier": tier,
                        "semantic_matches_retained": sem.get("n_retained") == c["retained"],
                        "conservation_ok": sem.get("conservation_ok"),
                    }
                )
        (CAMP / ds / "integrity.json").write_text(json.dumps(integ, indent=2), encoding="utf-8")
        summary["datasets"][ds] = {t: integ["tiers"][t]["structural"] for t in integ["tiers"]}
        if any((CAMP / ds / "semantic" / f"{t}_summary.json").exists() for t in ("T1", "T2", "T3", "T4")):
            summary["datasets"][ds]["semantic_tiers"] = {
                t: json.loads((CAMP / ds / "semantic" / f"{t}_summary.json").read_text(encoding="utf-8"))
                for t in ("T1", "T2", "T3", "T4")
                if (CAMP / ds / "semantic" / f"{t}_summary.json").exists()
            }
    (CAMP / "scientific_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
