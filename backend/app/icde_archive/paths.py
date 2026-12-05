"""Locations used by the archive-only ICDE presentation service (all overridable by environment).

Standard library only: importing this module never loads research code, torch or an LLM client.
"""
from __future__ import annotations

import os
from pathlib import Path

# .../omnia folders/omnia-demo-icde-local/backend/app/icde_archive/paths.py -> parents[4] = "omnia folders"
REPO_ROOT = Path(__file__).resolve().parents[3]
FOLDERS = Path(os.environ.get("OMNIA_FOLDERS", str(Path(__file__).resolve().parents[4])))
# Prefer in-repo runtime_data (Render/Vercel-adjacent deploy) when present; else local sibling data root.
_RUNTIME = REPO_ROOT / "runtime_data"
_LOCAL_DATA = FOLDERS / "omnia-icde-local-data"
DATA_ROOT = Path(os.environ.get("OMNIA_ICDE_DATA", str(_RUNTIME if (_RUNTIME / "icde_archive_v3" / "archive_manifest.json").exists() else _LOCAL_DATA)))
IMPORT_DIR = Path(os.environ.get("OMNIA_ICDE_IMPORT_DIR", str(DATA_ROOT / "icde_import_v1")))
ARCHIVE_DIR = Path(os.environ.get("OMNIA_ICDE_ARCHIVE_DIR", str(DATA_ROOT / "icde_archive_v3")))
SESSIONS_DIR = Path(os.environ.get("OMNIA_ICDE_ARCHIVE_SESSIONS", str(DATA_ROOT / "archive_sessions")))

# Preparation-only sources (read by scripts/build_icde_archive.py, never by the running service).
RESEARCH_ROOT = Path(os.environ.get("OMNIA_RESEARCH_ROOT", str(FOLDERS / "omnia-research" / "omnia-plus-feedback-next")))
CAMPAIGN = Path(os.environ.get("OMNIA_ICDE_CAMPAIGN", str(RESEARCH_ROOT / "campaigns" / "demo_readiness_20261201")))
ICDE_EVIDENCE = Path(os.environ.get("OMNIA_ICDE_HPC_EVIDENCE", str(FOLDERS / "omnia demo" / "OMNIA_PLUS_ICDE2027_PARTIAL_EVIDENCE")))
V5_LOCK = Path(os.environ.get("OMNIA_ICDE_V5_LOCK", str(FOLDERS / "omnia demo" / "OMNIA_PLUS_FEEDBACK_V5_LOCAL_SUMMARY" / "pull" / "DEV_SELECTION_LOCK.json")))
V5B_TGZ = Path(os.environ.get("OMNIA_ICDE_V5B_TGZ", str(FOLDERS / "omnia demo" / "OMNIA_PLUS_V5B_EVIDENCE_20261128_2250.tgz")))
CODEX_M_LABELED = Path(os.environ.get("OMNIA_ICDE_CODEX_M_LABELED", str(RESEARCH_ROOT / "datasets" / "_sources" / "codex" / "codex-m")))

FRONTEND_DIST = Path(os.environ.get("OMNIA_ICDE_FRONTEND_DIST", str(Path(__file__).resolve().parents[3] / "frontend" / "dist")))
