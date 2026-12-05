"""Start the archive-only ICDE presentation service.

Local:
  python scripts/run_archive_server.py --port 8011

Production (Render):
  When $PORT is set, binds 0.0.0.0:$PORT (required for public HTTP).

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
    # Render / cloud: always expose on all interfaces when PORT is injected.
    if os.environ.get("PORT"):
        default_host = "0.0.0.0"
        default_port = int(os.environ["PORT"])
    else:
        default_host = os.environ.get("OMNIA_ICDE_BIND", "127.0.0.1")
        default_port = 8011

    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default=default_host)
    ap.add_argument("--port", type=int, default=default_port)
    a = ap.parse_args()
    import uvicorn

    print(f"omnia-icde-archive starting host={a.host} port={a.port}", flush=True)
    from backend.app.icde_archive.app import app

    uvicorn.run(app, host=a.host, port=a.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
