#!/usr/bin/env python3
"""Audit stored semantic explanations for Wikidata ID-misread patterns."""
from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

DEMO = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local")
LABELS = DEMO / "runtime_data" / "icde_import_v1" / "datasets"
CAMPS = [
    DEMO / "campaigns" / "icde_diverse_regions_v1_20261208_014047",
    DEMO / "campaigns" / "icde_sequential_demo_20261208_000448",
]

# Patterns that indicate the model invented Wikidata meanings from opaque IDs
SUSPECT = re.compile(
    r"Antarctica|continent|has primary continent|primary continent|"
    r"South Pole|Arctic|Q\d+\s*\([^)]*(?:continent|Antarctica|country code)|"
    r"property P\d+ \([^)]*continent|"
    r"P530\s*\([^)]*continent",
    re.I,
)

# Prompt uses only opaque ids if candidate line looks like (Q…, P…, Q…) without labels
OPAQUE_TRIPLE = re.compile(r"Triple:\s*\(Q\d+,\s*P\d+,\s*Q\d+\)")


def load_labels(ds: str) -> tuple[dict, dict]:
    p = LABELS / ds / "labels.json"
    if not p.exists():
        return {}, {}
    lab = json.loads(p.read_text(encoding="utf-8"))
    return lab.get("entities") or {}, lab.get("relations") or {}


def iter_records(camp: Path, ds: str):
    paths = []
    sem = camp / ds / "semantic"
    if (sem / "records.jsonl").exists():
        paths.append(sem / "records.jsonl")
    for tier in ("T1", "T2", "T3", "T4"):
        p = sem / f"{tier}_records.jsonl"
        if p.exists():
            paths.append(p)
    for p in paths:
        for line in p.open(encoding="utf-8"):
            if not line.strip():
                continue
            yield p, json.loads(line)


def main() -> None:
    summary = []
    for camp in CAMPS:
        if not camp.exists():
            continue
        for ds in ("WD-singer", "NELL23K"):
            ents, rels = load_labels(ds)
            hits = []
            opaque = 0
            total = 0
            by_verdict = Counter()
            for path, o in iter_records(camp, ds):
                total += 1
                by_verdict[o.get("verdict")] += 1
                prompt = o.get("prompt") or ""
                raw = o.get("raw") or o.get("answer") or ""
                if OPAQUE_TRIPLE.search(prompt) or ("Triple: Head:Q" in prompt):
                    opaque += 1
                if SUSPECT.search(raw):
                    h, r, t = o.get("h"), o.get("r"), o.get("t")
                    hits.append(
                        {
                            "file": str(path.relative_to(DEMO)),
                            "triple": [h, r, t],
                            "labels": [ents.get(h), rels.get(r), ents.get(t)],
                            "verdict": o.get("verdict"),
                            "raw_excerpt": re.sub(r"\s+", " ", raw).strip()[:280],
                        }
                    )
            summary.append(
                {
                    "campaign": camp.name,
                    "dataset": ds,
                    "total": total,
                    "opaque_prompt_count": opaque,
                    "suspect_explanations": len(hits),
                    "verdicts": dict(by_verdict),
                    "examples": hits[:25],
                }
            )
            print(f"{camp.name} {ds}: total={total} opaque={opaque} suspect={len(hits)}")
            for h in hits[:8]:
                print(" ", h["triple"], h["labels"], "->", h["raw_excerpt"][:160])

    out = DEMO / "docs" / "final-demo-redesign" / "d_series_provenance" / "SEMANTIC_ID_HALLUCINATION_AUDIT.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print("wrote", out)


if __name__ == "__main__":
    main()
