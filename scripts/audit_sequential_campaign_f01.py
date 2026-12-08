"""F01: verify sequential campaign partitions against expected T4 totals and semantic conservation."""
from __future__ import annotations

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CAMPAIGN = ROOT / "campaigns" / "icde_sequential_demo_20261208_000448"
OUT = ROOT / "docs" / "final-demo-redesign" / "final_conference_release" / "F01_campaign_audit.json"

EXPECTED = {
    "WD-singer": {"input": 1000, "retained": 673, "filtered_out": 327, "plausible": 650, "implausible": 23},
    "NELL23K": {"input": 1000, "retained": 230, "filtered_out": 770, "plausible": 57, "implausible": 173},
}
THRESHOLDS = {
    "WD-singer": 5.843656301498413,
    "NELL23K": 5.336637496948242,
}


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def triple_key(h: str, r: str, t: str) -> str:
    return json.dumps([h, r, t], ensure_ascii=False, separators=(",", ":"))


def main() -> int:
    problems: list[str] = []
    report: dict = {"campaign": CAMPAIGN.name, "datasets": {}, "problems": problems}

    if not CAMPAIGN.exists():
        problems.append(f"missing campaign root {CAMPAIGN}")
        OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 1

    sci = json.loads((CAMPAIGN / "scientific_summary.json").read_text(encoding="utf-8"))
    protocol = json.loads((CAMPAIGN / "protocol.json").read_text(encoding="utf-8"))
    report["protocol_thresholds"] = protocol.get("thresholds")
    report["parent_archive_id"] = sci.get("parent_archive_id") or protocol.get("parent_archive_id")

    totals = {"input": 0, "retained": 0, "filtered_out": 0, "plausible": 0, "implausible": 0}

    for ds, exp in EXPECTED.items():
        ds_rep: dict = {"expected": exp, "tiers": {}}
        integrity = json.loads((CAMPAIGN / ds / "integrity.json").read_text(encoding="utf-8"))
        for tier in ("T1", "T2", "T3", "T4"):
            fj = CAMPAIGN / ds / "structural" / f"{tier}_filter.json"
            filt = json.loads(fj.read_text(encoding="utf-8"))
            retained = filt["retained"]
            filtered = filt["filtered_out"]
            counts = filt.get("counts") or {}
            tau = filt.get("tau")
            sem_path = CAMPAIGN / ds / "semantic" / f"{tier}_records.jsonl"
            verdicts: Counter[str] = Counter()
            sem_keys: set[str] = set()
            missing_context = 0
            missing_raw = 0
            orphan = 0
            with sem_path.open(encoding="utf-8") as f:
                for line in f:
                    row = json.loads(line)
                    key = triple_key(row["h"], row["r"], row["t"])
                    sem_keys.add(key)
                    verdicts[str(row.get("verdict") or "")] += 1
                    if not row.get("retrieved_triples"):
                        missing_context += 1
                    if not (row.get("raw") or row.get("raw_response") or row.get("response")):
                        missing_raw += 1
            ret_keys = {triple_key(x["h"], x["r"], x["t"]) if isinstance(x, dict) and "h" in x else triple_key(*x[:3]) for x in retained}
            # retained entries may be dicts or lists
            ret_keys = set()
            for x in retained:
                if isinstance(x, dict) and "h" in x:
                    ret_keys.add(triple_key(x["h"], x["r"], x["t"]))
                elif isinstance(x, (list, tuple)) and len(x) >= 3:
                    ret_keys.add(triple_key(x[0], x[1], x[2]))
                elif isinstance(x, dict) and "head" in x:
                    ret_keys.add(triple_key(x["head"], x["relation"], x["tail"]))
            for k in sem_keys - ret_keys:
                orphan += 1
            missing_sem = len(ret_keys - sem_keys)
            tier_rep = {
                "tau": tau,
                "n_input": counts.get("input") or (len(retained) + len(filtered) + len(filt.get("unscored") or [])),
                "n_retained": len(retained),
                "n_filtered_out": len(filtered),
                "n_semantic": len(sem_keys),
                "verdicts": dict(verdicts),
                "missing_semantic_for_retained": missing_sem,
                "orphan_semantic": orphan,
                "missing_retrieved_context": missing_context,
                "missing_raw_response": missing_raw,
                "filter_sha256": sha256_file(fj),
                "semantic_sha256": sha256_file(sem_path),
                "integrity_conservation": (integrity.get("tiers") or {}).get(tier, {}).get("structural_conservation"),
                "semantic_conservation_ok": (integrity.get("tiers") or {}).get(tier, {}).get("semantic", {}).get("conservation_ok"),
            }
            ds_rep["tiers"][tier] = tier_rep
            if missing_sem or orphan:
                problems.append(f"{ds}/{tier}: semantic/retained mismatch missing={missing_sem} orphan={orphan}")
            if tau is not None and abs(float(tau) - THRESHOLDS[ds]) > 1e-9:
                problems.append(f"{ds}/{tier}: tau {tau} != expected {THRESHOLDS[ds]}")

        t4 = ds_rep["tiers"]["T4"]
        got = {
            "input": t4["n_input"],
            "retained": t4["n_retained"],
            "filtered_out": t4["n_filtered_out"],
            "plausible": t4["verdicts"].get("plausible", 0),
            "implausible": t4["verdicts"].get("implausible", 0),
        }
        ds_rep["t4_got"] = got
        ds_rep["t4_match"] = got == exp
        if got != exp:
            problems.append(f"{ds}/T4 mismatch got={got} expected={exp}")
        for k in totals:
            totals[k] += got[k]
        report["datasets"][ds] = ds_rep

    report["totals"] = totals
    report["totals_expected"] = {"input": 2000, "retained": 903, "filtered_out": 1097, "plausible": 707, "implausible": 196}
    report["totals_match"] = totals == report["totals_expected"]
    if not report["totals_match"]:
        problems.append(f"totals mismatch {totals}")

    # generation evidence presence
    for ds in EXPECTED:
        gen = CAMPAIGN / ds / "generation"
        ds_rep = report["datasets"][ds]
        ds_rep["generation"] = {
            "summary": (gen / "summary.json").exists(),
            "T4_provenance": (gen / "T4_provenance.jsonl").exists(),
            "T4_overlap": (gen / "T4_overlap.json").exists(),
            "cluster_memberships": (gen / "cluster_memberships_relevant.json").exists(),
        }
        if not all(ds_rep["generation"].values()):
            problems.append(f"{ds}: incomplete generation evidence {ds_rep['generation']}")

    report["status"] = "PASS" if not problems else "FAIL"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": report["status"], "totals": totals, "problems": problems, "out": str(OUT)}, indent=2))
    return 0 if not problems else 2


if __name__ == "__main__":
    raise SystemExit(main())
