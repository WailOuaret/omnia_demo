"""Semantic validation (LLM) for the ICDE demo.

RECORDED  the campaign traces (mistral:latest, temperature 0.1, top-40 V1 candidates), matched by
          canonical triple id. In the recorded campaign the LLM stage was NOT gated by the structural
          filter; this is shown as recorded, not corrected.
LIVE      the same research prompt and parser (baseline/llm_validation.generate) against a local Ollama
          daemon, only if it is running and the model is present. No fallback: if Ollama is not
          reachable the stage reports UNAVAILABLE.
"""
from __future__ import annotations

import json
import math
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Sequence

from . import config
from .research import research_import

VERDICT = {1: "plausible", 0: "implausible", -1: "insufficient_evidence"}
# Model of the recorded campaign traces. Another local model can be chosen explicitly with
# OMNIA_ICDE_OLLAMA_MODEL; its verdicts are then flagged as not comparable with the recorded ones.
RECORDED_MODEL = "mistral:latest"
CONTEXT_COLUMNS = ("sources", "rule_id", "witness", "rule_confidence", "rt_freq")


def ollama_status(timeout: float = 2.0) -> Dict[str, Any]:
    url = f"http://{config.OLLAMA_HOST}/api/tags"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            data = json.loads(r.read().decode())
        names = [m.get("name") for m in data.get("models", [])]
        return {
            "available": True,
            "host": config.OLLAMA_HOST,
            "model": config.OLLAMA_MODEL,
            "model_present": config.OLLAMA_MODEL in names,
            "models": names,
            "recorded_model": RECORDED_MODEL,
            "matches_recorded_model": config.OLLAMA_MODEL == RECORDED_MODEL,
        }
    except Exception as exc:
        return {
            "available": False,
            "host": config.OLLAMA_HOST,
            "model": config.OLLAMA_MODEL,
            "model_present": False,
            "recorded_model": RECORDED_MODEL,
            "matches_recorded_model": config.OLLAMA_MODEL == RECORDED_MODEL,
            "reason": f"{type(exc).__name__}: {exc}",
        }


def _fmt(v: Any) -> Optional[str]:
    if v is None:
        return None
    if isinstance(v, float) and math.isnan(v):
        return None
    s = str(v)
    return None if s in ("", "nan", "None") else s


def build_prompt(head: str, relation: str, tail: str, context: Dict[str, Any]) -> str:
    """Exact prompt of campaigns/demo_readiness_20261201/scripts/run_full_e2e_dataset.run_llm_stage."""
    llm = research_import("llm_validation")
    prompt = llm.plain_triple_prompt(str(head), str(relation), str(tail))
    bits = []
    for col in CONTEXT_COLUMNS:
        s = _fmt(context.get(col))
        if s is not None:
            bits.append(f"{col}={s}")
    if bits:
        prompt = "Graph-derived evidence (identifiers only):\n" + "\n".join(bits) + "\n\n" + prompt
    return prompt


def run_live(
    items: Sequence[Dict[str, Any]],
    budget: int,
    progress: Optional[Callable[[str, Dict[str, Any]], None]] = None,
    cancel: Optional[Callable[[], bool]] = None,
) -> Dict[str, Any]:
    st = ollama_status()
    if not st["available"] or not st["model_present"]:
        return {"status": "UNAVAILABLE", "ollama": st, "results": []}
    llm = research_import("llm_validation")
    budget = max(0, min(int(budget), config.MAX_LLM_CALLS_PER_JOB))
    results: List[Dict[str, Any]] = []
    for i, it in enumerate(items[:budget]):
        if cancel and cancel():
            break
        prompt = build_prompt(it["head"], it["relation"], it["tail"], it.get("context") or {})
        if progress:
            progress("semantic", {"status": "running", "done": i, "total": min(budget, len(items))})
        try:
            res = llm.generate(prompt, model=config.OLLAMA_MODEL, host=config.OLLAMA_HOST)
            parsed = res.get("parsed")
            results.append(
                {
                    "triple": [it["head"], it["relation"], it["tail"]],
                    "status": res.get("status"),
                    "parsed_score": parsed,
                    "verdict": VERDICT.get(parsed, "malformed_or_abstain"),
                    "raw": res.get("raw"),
                    "latency_s": res.get("latency_s"),
                    "model": config.OLLAMA_MODEL,
                    "matches_recorded_model": config.OLLAMA_MODEL == RECORDED_MODEL,
                    "prompt": prompt,
                    "structural_gate": it.get("structural_gate"),
                    "source": "LIVE",
                }
            )
        except Exception as exc:
            results.append(
                {
                    "triple": [it["head"], it["relation"], it["tail"]],
                    "status": "error",
                    "verdict": "error",
                    "error": f"{type(exc).__name__}: {exc}",
                    "prompt": prompt,
                    "source": "LIVE",
                }
            )
    return {"status": "SUCCEEDED", "ollama": st, "budget": budget, "results": results}
