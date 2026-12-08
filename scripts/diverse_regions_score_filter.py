#!/usr/bin/env python3
"""Score prepared diverse_regions_v1 cohort with frozen TransE; apply d < tau filter.

Reuses verified checkpoints and Option C / supplementary scores when present.
No retrain. Structured assessment only — no LLM here.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pandas as pd
import torch

ROOT = Path(r"C:\Users\wailo\Desktop\omnia folders")
DEMO = ROOT / "omnia-demo-icde-local"
CKPT_DIR = DEMO / "runtime_data" / "omnia_panther_ckpts_verified"
SUPP = DEMO / "runtime_data" / "icde_archive_v3" / "supplementary_structural"
BASELINE = ROOT / "omnia-research" / "omnia-plus-feedback-next" / "baseline"
sys.path.insert(0, str(BASELINE))
from corrected_transe import TransEArtifacts, score_candidates  # noqa: E402

THRESHOLDS = {
    "WD-singer": 5.843656301498413,
    "NELL23K": 5.336637496948242,
}


def find_campaign() -> Path:
    marker = DEMO / "campaigns"
    camps = sorted(marker.glob("icde_diverse_regions_v1_*"), key=lambda p: p.name, reverse=True)
    if not camps:
        raise SystemExit("no diverse_regions_v1 campaign found")
    return camps[0]


def load_ckpt(ds: str) -> TransEArtifacts:
    path = CKPT_DIR / f"{ds}.pt"
    blob = torch.load(path, map_location="cpu", weights_only=False)
    arts = TransEArtifacts(
        model=blob["model"],
        entity_to_id=blob["entity_to_id"],
        relation_to_id=blob["relation_to_id"],
        device="cpu",
        train_seconds=float(blob.get("train_seconds", 0.0)),
        peak_vram_mb=float(blob.get("peak_vram_mb", 0.0)),
        config_fingerprint=str(blob.get("config_fingerprint", "")),
    )
    if torch.cuda.is_available():
        arts.model = arts.model.to("cuda")
        arts.device = "cuda"
    return arts


def load_known(ds: str) -> dict[tuple[str, str, str], float]:
    out: dict[tuple[str, str, str], float] = {}
    supp = SUPP / ds / "v1_top200_scores.jsonl"
    if supp.exists():
        for line in supp.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            o = json.loads(line)
            out[(o["head"], o["relation"], o["tail"])] = float(o["transe_distance"])
    # also reuse sequential T4 scores if present
    seq = DEMO / "campaigns" / "icde_sequential_demo_20261208_000448" / ds / "structural" / "T4_all_scores.jsonl"
    if seq.exists():
        for line in seq.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            o = json.loads(line)
            if o.get("transe_l2") is not None:
                out[(o["h"], o["r"], o["t"])] = float(o["transe_l2"])
    return out


def main() -> None:
    camp = find_campaign()
    print("campaign", camp)
    man = json.loads((camp / "cohort_manifest.json").read_text(encoding="utf-8"))
    summary = {"campaign_id": camp.name, "datasets": {}}

    for ds in ("WD-singer", "NELL23K"):
        print("scoring", ds)
        arts = load_ckpt(ds)
        known = load_known(ds)
        ids = man["datasets"][ds]["ids"]
        need = [x for x in ids if (x["h"], x["r"], x["t"]) not in known]
        print("  known", len(known), "need", len(need), "device", arts.device)

        new_scores: dict[tuple[str, str, str], float] = {}
        batch = 256
        for i in range(0, len(need), batch):
            chunk = need[i : i + batch]
            df = pd.DataFrame([{"Head": x["h"], "Relation": x["r"], "Tail": x["t"]} for x in chunk])
            scored = score_candidates(arts, df)
            for _, row in scored.iterrows():
                k = (str(row.Head), str(row.Relation), str(row.Tail))
                if bool(row.eligible) and pd.notna(row.transe_l2):
                    new_scores[k] = float(row.transe_l2)
            print(f"  scored {min(i+batch, len(need))}/{len(need)}")

        all_scores = dict(known)
        all_scores.update(new_scores)
        out_dir = camp / ds / "structural"
        out_dir.mkdir(parents=True, exist_ok=True)
        lines = []
        for x in ids:
            k = (x["h"], x["r"], x["t"])
            d = all_scores.get(k)
            lines.append(
                json.dumps(
                    {
                        "h": x["h"],
                        "r": x["r"],
                        "t": x["t"],
                        "prep_rank": x.get("prep_rank"),
                        "provenance_class": x.get("provenance_class"),
                        "transe_l2": d,
                        "source": "reuse" if k in known else ("new_checkpoint" if d is not None else None),
                    }
                )
            )
        (out_dir / "all_scores.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8")

        tau = THRESHOLDS[ds]
        before, retained, filtered_out, unscored = [], [], [], []
        for item in ids:
            k = (item["h"], item["r"], item["t"])
            row = {
                "h": item["h"],
                "r": item["r"],
                "t": item["t"],
                "prep_rank": item.get("prep_rank"),
                "provenance_class": item.get("provenance_class"),
                "tau": tau,
            }
            before.append(row)
            d = all_scores.get(k)
            if d is None:
                unscored.append({**row, "decision": "unscored", "reason": "missing_distance"})
                continue
            row = {**row, "transe_l2": d, "eligible": True}
            if d < tau:
                retained.append({**row, "decision": "retained"})
            else:
                filtered_out.append({**row, "decision": "filtered_out", "reason": "d_ge_tau"})

        filt = {
            "dataset": ds,
            "population": "diverse_regions_v1",
            "tau": tau,
            "policy": "paper_grid",
            "keep_rule": "eligible AND finite AND d < tau",
            "counts": {
                "input": len(before),
                "retained": len(retained),
                "filtered_out": len(filtered_out),
                "unscored_or_ineligible": len(unscored),
            },
            "before": before,
            "retained": retained,
            "filtered_out": filtered_out,
            "unscored": unscored,
        }
        (out_dir / "filter.json").write_text(json.dumps(filt, indent=2), encoding="utf-8")
        by_prov = {}
        for label, rows in (("retained", retained), ("filtered_out", filtered_out), ("unscored", unscored)):
            by_prov[label] = dict(
                pd.Series([r.get("provenance_class") for r in rows]).value_counts().to_dict()
            ) if rows else {}
        summary["datasets"][ds] = {"counts": filt["counts"], "by_provenance": by_prov, "new_scores": len(new_scores)}
        print(" ", filt["counts"], "by_prov", by_prov)

    (camp / "structural_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("WROTE", camp / "structural_summary.json")


if __name__ == "__main__":
    main()
