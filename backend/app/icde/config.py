"""Paths and limits for the local OMNIA+ICDE demo layer.

Everything is configurable through environment variables so that the demo never writes into
research folders. Defaults point at the user's local layout (C:/Users/.../omnia folders).
"""
from __future__ import annotations

import os
from pathlib import Path

FOLDERS = Path(os.environ.get("OMNIA_FOLDERS", r"C:\Users\wailo\Desktop\omnia folders"))
RESEARCH_ROOT = Path(os.environ.get("OMNIA_RESEARCH_ROOT", str(FOLDERS / "omnia-research" / "omnia-plus-feedback-next")))
CAMPAIGN = Path(os.environ.get("OMNIA_ICDE_CAMPAIGN", str(RESEARCH_ROOT / "campaigns" / "demo_readiness_20261201")))
DATA_ROOT = Path(os.environ.get("OMNIA_ICDE_DATA", str(FOLDERS / "omnia-icde-local-data")))
IMPORT_VERSION = os.environ.get("OMNIA_ICDE_IMPORT_VERSION", "icde_import_v1")

# CoDEx-M kge_torch checkpoint used by the validated signed-feedback update (icde-demo-2027 export).
CODEX_M_KGE_CKPT = Path(
    os.environ.get(
        "OMNIA_ICDE_KGE_CKPT",
        str(FOLDERS / "omnia-research" / "icde-demo-2027" / "assets" / "checkpoints" / "newest_bern_seed43_best.pt"),
    )
)
CODEX_M_KGE_CKPT_SHA_FILE = CODEX_M_KGE_CKPT.with_name(CODEX_M_KGE_CKPT.name + ".sha256")
if not CODEX_M_KGE_CKPT_SHA_FILE.exists():
    CODEX_M_KGE_CKPT_SHA_FILE = CODEX_M_KGE_CKPT.parent.parent / (CODEX_M_KGE_CKPT.name + ".sha256")
FEEDBACK_LOCK = Path(
    os.environ.get(
        "OMNIA_ICDE_FEEDBACK_LOCK",
        str(FOLDERS / "omnia demo" / "OMNIA_PLUS_FEEDBACK_V5_LOCAL_SUMMARY" / "pull" / "DEV_SELECTION_LOCK.json"),
    )
)
CODEX_M_LABELED_DIR = RESEARCH_ROOT / "datasets" / "_sources" / "codex" / "codex-m"

OLLAMA_HOST = os.environ.get("OMNIA_ICDE_OLLAMA_HOST", "127.0.0.1:11434")
OLLAMA_MODEL = os.environ.get("OMNIA_ICDE_OLLAMA_MODEL", "mistral:latest")

# Device for the small TransE models (local WD-singer reproduction, CoDEx-M adaptation): cpu | cuda | auto.
# Default cpu: on a laptop the GPU is needed by the local LLM (mistral ~4.3 GB VRAM), and these models are small.
TORCH_DEVICE = os.environ.get("OMNIA_ICDE_TORCH_DEVICE", "cpu").strip().lower()


def torch_device() -> str:
    if TORCH_DEVICE not in {"cuda", "auto"}:
        return "cpu"
    try:
        import torch

        if torch.cuda.is_available():
            return "cuda"
    except Exception:
        pass
    return "cpu"

# UI graph limits (display only; never change archived budgets).
DEFAULT_NODE_CAP = 60
DEFAULT_EDGE_CAP = 120
HARD_NODE_CAP = 200
HARD_EDGE_CAP = 400
PER_NODE_NEIGHBOR_PAGE = 12
MAX_HOPS = 3

# Live job bounds.
MAX_SCOPE_ENTITIES = 200
MAX_LIVE_CANDIDATES = 200_000
LIVE_JOB_TIMEOUT_S = 900
MAX_LLM_CALLS_PER_JOB = 40
MAX_CONCURRENT_JOBS = 1


def import_dir() -> Path:
    return DATA_ROOT / IMPORT_VERSION


def dataset_dir(ds: str) -> Path:
    return import_dir() / "datasets" / ds


def checkpoint_dir(ds: str) -> Path:
    return DATA_ROOT / "checkpoints" / ds


def sessions_dir() -> Path:
    p = DATA_ROOT / "sessions"
    p.mkdir(parents=True, exist_ok=True)
    return p


def enabled() -> bool:
    return os.environ.get("OMNIA_ICDE_ENABLE", "0").lower() in {"1", "true", "yes"}
