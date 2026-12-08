#!/usr/bin/env python3
"""Recover English Wikidata labels for every WD-singer entity/relation identifier.

Purpose: decode opaque Q/P identifiers for display and for LLM prompts. Labels are identifier metadata,
never KG evidence. Existing CoDEx-derived labels are kept; Wikidata labels fill the gaps and are
cross-checked against the CoDEx labels where both exist. Output never overwrites labels.json.

Output: runtime_data/icde_import_v1/datasets/WD-singer/labels_v2.json
  entities/relations: id -> label (null if Wikidata has no English label)
  provenance: id -> {"source": "codex"|"wikidata", "lastrevid": int|None}
"""
from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DEMO = Path(__file__).resolve().parents[1]
CANON = DEMO.parent / "omnia-research" / "omnia-plus-feedback-next" / "campaigns" / "demo_readiness_20261201" / "manifests" / "canonical" / "WD-singer"
LAB_DIR = DEMO / "runtime_data" / "icde_import_v1" / "datasets" / "WD-singer"
CACHE = LAB_DIR / "_wikidata_label_cache.json"
UA = "omnia-plus-label-recovery/1.0 (research dataset identifier decoding)"
API = "https://www.wikidata.org/w/api.php"


def ids_in_splits() -> tuple[set[str], set[str]]:
    ents, rels = set(), set()
    for split in ("train", "valid", "test"):
        for line in (CANON / f"{split}.tsv").read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if len(parts) != 3:
                continue
            h, r, t = parts
            ents.update((h, t))
            rels.add(r)
    return ents, rels


def fetch(batch: list[str]) -> dict:
    q = urllib.parse.urlencode({"action": "wbgetentities", "ids": "|".join(batch), "props": "labels|info", "languages": "en", "format": "json"})
    req = urllib.request.Request(f"{API}?{q}", headers={"User-Agent": UA})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode())
        except Exception as exc:  # bounded retry with backoff, honouring Retry-After
            ra = getattr(exc, "headers", None) and exc.headers.get("Retry-After")
            wait = int(ra) if ra and str(ra).isdigit() else min(120, 10 * 2 ** attempt)
            print("retry", attempt, exc, "wait", wait, flush=True)
            time.sleep(wait)
    raise RuntimeError(f"failed batch starting {batch[0]}")


def main() -> None:
    old = json.loads((LAB_DIR / "labels.json").read_text(encoding="utf-8"))
    old_e, old_r = old.get("entities") or {}, old.get("relations") or {}
    ents, rels = ids_in_splits()
    cache: dict = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    want = sorted(x for x in ents | rels if x not in cache)  # also fetch ids already labeled, for cross-checking
    print("entities", len(ents), "relations", len(rels), "to fetch", len(want), flush=True)
    for i in range(0, len(want), 50):
        batch = want[i : i + 50]
        data = fetch(batch)
        for k in batch:
            v = (data.get("entities") or {}).get(k) or {}
            redirect_to = v.get("id") if v.get("id") and v.get("id") != k else None
            cache[k] = {
                "label": ((v.get("labels") or {}).get("en") or {}).get("value"),
                "lastrevid": v.get("lastrevid"),
                "missing": "missing" in v,
                "redirect_to": redirect_to,
            }
        CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        if (i // 50) % 20 == 0:
            print("fetched", i + len(batch), "/", len(want), flush=True)
        time.sleep(3.0)

    def merged(ids: set[str], codex: dict) -> tuple[dict, dict]:
        lab, prov = {}, {}
        for x in sorted(ids):
            if codex.get(x):
                lab[x] = codex[x]
                prov[x] = {"source": "codex", "lastrevid": None}
            else:
                c = cache.get(x) or {}
                lab[x] = c.get("label")
                prov[x] = {"source": "wikidata" if c.get("label") else "unresolved", "lastrevid": c.get("lastrevid")}
        return lab, prov

    e_lab, e_prov = merged(ents, old_e)
    r_lab, r_prov = merged(rels, old_r)
    # cross-check: CoDEx label vs current Wikidata label where both exist
    agree = disagree = 0
    examples = []
    for x, v in list(old_e.items()) + list(old_r.items()):
        w = (cache.get(x) or {}).get("label")
        if not v or not w:
            continue
        if v.strip().casefold() == w.strip().casefold():
            agree += 1
        else:
            disagree += 1
            if len(examples) < 25:
                examples.append({"id": x, "codex": v, "wikidata_now": w})
    out = {
        "source": "CoDEx entities_en/relations_en where available; otherwise English Wikidata labels (wbgetentities). Identifier decoding only, never KG evidence.",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "coverage": {
            "entities": round(sum(1 for v in e_lab.values() if v) / max(1, len(e_lab)), 4),
            "relations": round(sum(1 for v in r_lab.values() if v) / max(1, len(r_lab)), 4),
            "entity_count": len(e_lab),
            "relation_count": len(r_lab),
            "unresolved_entities": sorted(k for k, v in e_lab.items() if not v),
            "unresolved_relations": sorted(k for k, v in r_lab.items() if not v),
        },
        "codex_vs_wikidata_crosscheck": {"agree_casefold": agree, "differ": disagree, "examples": examples},
        "entities": e_lab,
        "relations": r_lab,
        "provenance": {"entities": e_prov, "relations": r_prov},
    }
    (LAB_DIR / "labels_v2.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in out["coverage"].items() if not k.startswith("unresolved")}, indent=1))
    print("unresolved", len(out["coverage"]["unresolved_entities"]), len(out["coverage"]["unresolved_relations"]))
    print("crosscheck", agree, disagree, json.dumps(examples[:8]))


if __name__ == "__main__":
    main()
