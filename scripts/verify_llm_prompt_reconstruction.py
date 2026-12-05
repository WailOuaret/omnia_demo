"""Offline check: the prompt the demo builds for live LLM validation equals the recorded campaign prompt.

For every recorded LLM trace (all datasets), rebuild the prompt from the archived V1_matched candidate row with
semantic.build_prompt and compare byte-for-byte. No LLM call. Writes icde_evidence/llm_prompt_reconstruction.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.icde import semantic  # noqa: E402
from backend.app.icde.dataset_store import catalog, get_store  # noqa: E402


def main() -> int:
    out = {}
    for d in catalog()["datasets"]:
        ds = d["id"]
        store = get_store(ds)
        recs = list(store.llm_records.values())
        if not recs:
            out[ds] = {"status": "NO_RECORDED_TRACES"}
            continue
        cand = store.candidates
        v1 = cand[cand["arm"] == "V1_matched"].set_index(["head", "relation", "tail"])
        same, diff, examples = 0, 0, []
        for r in recs:
            k = (r["head"], r["relation"], r["tail"])
            ctx = {}
            if k in v1.index:
                c0 = v1.loc[k]
                c0 = c0.iloc[0] if hasattr(c0, "iloc") and getattr(c0, "ndim", 1) > 1 else c0
                ctx = {"sources": c0["sources"], "rule_id": c0["rule_id"], "rule_confidence": c0["rule_confidence"], "rt_freq": c0["rt_freq"]}
            p = semantic.build_prompt(*k, ctx)
            if p == r.get("prompt"):
                same += 1
            else:
                diff += 1
                if len(examples) < 2:
                    examples.append({"triple": list(k), "rebuilt": p, "recorded": r.get("prompt")})
        out[ds] = {"traces": len(recs), "identical": same, "different": diff, "examples": examples}
    p = ROOT / "icde_evidence" / "llm_prompt_reconstruction.json"
    p.write_text(json.dumps(out, indent=2), encoding="utf-8")
    for ds, v in out.items():
        print(ds, {k: v[k] for k in v if k != "examples"})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
