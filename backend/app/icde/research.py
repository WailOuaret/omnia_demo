"""Read-only bridge to the validated research implementation (omnia-plus-feedback-next).

The research repository is imported in place; nothing is copied, patched or monkey-patched.
Only modules whose top-level package names do not collide with this demo repo are imported.
"""
from __future__ import annotations

import importlib
import sys
import threading
from typing import Any, Dict

from . import config

_LOCK = threading.Lock()
_CACHE: Dict[str, Any] = {}

MODULES = {
    "rule_generator": "sparse_generation.rule_generator",
    "fast_l0": "baseline.fast_omnia_l0",
    "corrected_transe": "baseline.corrected_transe",
    "llm_validation": "baseline.llm_validation",
    "data_roles": "data_adapters.data_roles",
    "feedback_update_v4": "feedback_next.feedback_update_v4",
    "kge_torch": "feedback_next.kge_torch",
    "icde_roles": "feedback_next.icde_roles",
    "runner": "feedback_next.runner",
}


def _ensure_path() -> None:
    root = str(config.RESEARCH_ROOT)
    if root not in sys.path:
        sys.path.append(root)


def research_import(key: str) -> Any:
    with _LOCK:
        if key in _CACHE:
            return _CACHE[key]
        _ensure_path()
        mod = importlib.import_module(MODULES[key])
        _CACHE[key] = mod
        return mod


def research_imports() -> Dict[str, Any]:
    return {k: research_import(k) for k in MODULES}


def probe() -> Dict[str, Any]:
    """Which research modules import on this machine (cheap modules only)."""
    out: Dict[str, Any] = {"research_root": str(config.RESEARCH_ROOT), "exists": config.RESEARCH_ROOT.exists(), "modules": {}}
    for key in ("rule_generator", "fast_l0", "llm_validation", "data_roles"):
        try:
            research_import(key)
            out["modules"][key] = "ok"
        except Exception as exc:  # pragma: no cover - environment dependent
            out["modules"][key] = f"unavailable: {type(exc).__name__}: {exc}"
    return out
