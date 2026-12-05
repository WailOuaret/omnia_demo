"""Start the archive-only ICDE presentation service.

Local:
  python scripts/run_archive_server.py --port 8011

Production (Render / any host):
  binds 0.0.0.0 and uses $PORT when --host/--port omitted appropriately.

Serves recorded HPC results only (mode=archive). No GPU, Ollama, or model weights.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main() -> int:
    default_host = os.environ.get("OMNIA_ICDE_BIND", "127.0.0.1")
    # Render and similar platforms require 0.0.0.0:$PORT
    if os.environ.get("PORT") and default_host == "127.0.0.1" and os.environ.get("RENDER"):
        default_host = "0.0.0.0"
    if os.environ.get("OMNIA_ICDE_PUBLIC_BIND", "").lower() in ("1", "true", "yes"):
        default_host = "0.0.0.0"

    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default=default_host)
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8011")))
    a = ap.parse_args()
    import uvicorn

    from backend.app.icde_archive.app import app

    uvicorn.run(app, host=a.host, port=a.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
