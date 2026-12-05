"""OMNIA+ICDE local interactive demonstration layer (feature-flagged, opt-in).

Mounted under /api/icde/v1 only when OMNIA_ICDE_ENABLE=1. Default backend behaviour is unchanged.
"""
# Import order matters on Windows: importing pyarrow (via pandas parquet) for the first time after
# torch has been loaded aborts the process with heap corruption (0xc0000374, observed 2026-12-05 with
# torch 2.11 / Python 3.14). Loading pandas + pyarrow first avoids it.
import pandas  # noqa: F401
import pyarrow  # noqa: F401
