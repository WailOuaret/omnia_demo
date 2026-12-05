"""Live semantic-validation smoke test against a local Ollama daemon (local only, no downloads).

Takes the first N archived V1_matched top-B candidates of a dataset that also have a recorded LLM verdict,
sends them through the exact research prompt/parser with the model given by OMNIA_ICDE_OLLAMA_MODEL,
and writes the verdicts next to the recorded ones. If the model is not the recorded mistral:latest,
every verdict is flagged matches_recorded_model=false.

Usage: OMNIA_ICDE_OLLAMA_MODEL=gemma3:4b python scripts/smoke_semantic_live.py --dataset WD-singer --n 5
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.icde import config, semantic  # noqa: E402
from backend.app.icde.dataset_store import get_store  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default="WD-singer")
    ap.add_argument("--n", type=int, default=5)
    ap.add_argument("--out", default=str(ROOT / "icde_evidence" / "semantic_live_smoke.json"))
    a = ap.parse_args()

    st = semantic.ollama_status()
    store = get_store(a.dataset)
    recs = sorted(store.llm_records.values(), key=lambda x: x.get("v1_rank") or 10**9)[: a.n]
    items = []
    prompt_matches = 0
    for row in recs:
        h, r, t = str(row["head"]), str(row["relation"]), str(row["tail"])
        # Context is rebuilt from the archived V1_matched candidate row (same columns as the campaign script),
        # then the rebuilt prompt is compared with the recorded one.
        cand = store.candidates
        m = cand[(cand["head"] == h) & (cand["relation"] == r) & (cand["tail"] == t) & (cand["arm"] == "V1_matched")]
        ctx = {}
        if len(m):
            c0 = m.iloc[0]
            ctx = {"sources": c0["sources"], "rule_id": c0["rule_id"], "rule_confidence": c0["rule_confidence"], "rt_freq": c0["rt_freq"]}
        prompt_matches += int(semantic.build_prompt(h, r, t, ctx) == row.get("prompt"))
        items.append({"head": h, "relation": r, "tail": t, "context": ctx, "recorded_verdict": row.get("verdict")})
    t0 = time.time()
    out = semantic.run_live(items, budget=a.n)
    secs = time.time() - t0
    for it, res in zip(items, out.get("results", [])):
        res["recorded_verdict"] = it["recorded_verdict"]
    report = {
        "dataset": a.dataset,
        "ollama": st,
        "model_used": config.OLLAMA_MODEL,
        "status": out.get("status"),
        "seconds": round(secs, 2),
        "rebuilt_prompt_equals_recorded_prompt": f"{prompt_matches}/{len(items)}",
        "n": len(out.get("results", [])),
        "agreement_with_recorded": (
            sum(1 for r in out.get("results", []) if r.get("verdict") == r.get("recorded_verdict")) / max(1, len(out.get("results", [])))
        ),
        "results": out.get("results", []),
        "note": "Smoke test of the live path only; a model other than mistral:latest is not comparable with the recorded campaign.",
    }
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("dataset", "model_used", "status", "seconds", "n", "rebuilt_prompt_equals_recorded_prompt", "agreement_with_recorded")}, indent=2))
    for r in report["results"]:
        print(r.get("triple"), "live:", r.get("verdict"), "| recorded:", r.get("recorded_verdict"), "|", r.get("latency_s"))
    return 0 if out.get("status") == "SUCCEEDED" else 1


if __name__ == "__main__":
    raise SystemExit(main())
