#!/usr/bin/env python3
"""Verify labeled sample: identity preservation, no continent hallucinations, Argentina OK."""
from __future__ import annotations

import json
import re
from pathlib import Path

CAMP = Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-demo-icde-local\campaigns\icde_labeled_semantic_v1_20261208_045550")
BAD = re.compile(r"Antarctica|has primary continent|primary continent", re.I)


def main() -> None:
    issues = []
    for ds in ("WD-singer", "NELL23K"):
        p = CAMP / ds / "semantic" / "records.jsonl"
        if not p.exists():
            issues.append(f"missing {ds}")
            continue
        for line in p.open(encoding="utf-8"):
            o = json.loads(line)
            h, r, t = o["h"], o["r"], o["t"]
            prompt = o.get("prompt") or ""
            raw = o.get("raw") or ""
            # identity: prompt must not be opaque-only for WD
            if ds == "WD-singer" and f"({h}, {r}, {t})" in prompt and "Head:" not in prompt:
                issues.append(f"opaque prompt persisted {h},{r},{t}")
            if "Head:" not in prompt:
                issues.append(f"missing Head: format {ds} {h},{r},{t}")
            if BAD.search(raw):
                issues.append(f"hallucination {h},{r},{t}: {raw[:160]}")
            if o.get("embedding_similarity_rag") is not False:
                issues.append(f"embedding flag wrong {h}")
            if o.get("rag_protocol") != "structured_relation_entity_overlap":
                issues.append(f"rag protocol wrong {h}")
            labs = o.get("labels") or {}
            if ds == "WD-singer" and (h, r, t) == ("Q414", "P530", "Q31"):
                print("ARGENTINA", o.get("verdict"), labs, raw[:240])
                if labs.get("head") != "Argentina" or labs.get("tail") != "Belgium" or labs.get("relation") != "diplomatic relation":
                    issues.append("Argentina labels wrong")
                if "diplomatic" not in raw.lower() and "belgium" not in raw.lower() and "argentina" not in raw.lower():
                    issues.append("Argentina explanation lacks readable entities")
    print("ISSUES", len(issues))
    for i in issues[:20]:
        print(" -", i)
    if issues:
        raise SystemExit(1)
    print("VERIFY_OK")


if __name__ == "__main__":
    main()
