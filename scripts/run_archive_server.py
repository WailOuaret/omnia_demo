"""Start the archive-only ICDE presentation service on the loopback interface.

  python scripts/run_archive_server.py [--port 8011]

Serves recorded HPC results only (mode=archive). It needs no internet, GPU, Ollama or model weights,
binds to 127.0.0.1 only, and also serves the built frontend at http://127.0.0.1:<port>/icde?icde=1.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8011)
    a = ap.parse_args()
    import uvicorn

    from backend.app.icde_archive.app import app

    uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
