"""Validated limits for the archive graph explorer (engineering decisions, not reported results).

Mirrored by frontend/src/icde/graphConfig.ts. Standard library only.
"""
from __future__ import annotations

# observed neighbourhood (first view and presets)
DEFAULT_NODE_CAP = 60
DEFAULT_EDGE_CAP = 120
NODE_PRESETS = (24, 40, 60, 80, 120, 200)
EDGE_PRESETS = (50, 80, 120, 200, 400)
HARD_NODE_CAP = 200  # whole canvas, all layers
HARD_EDGE_CAP = 400
MAX_HOPS = 3
HOP_FANOUT = 24  # new neighbours per intermediate node when hops >= 2
MAX_SEEDS = 20

# paged neighbour browsing (a page is a page of incident triples)
PAGE_SIZES = (12, 24, 48)
DEFAULT_PAGE = 24
MAX_PAGE = 48

# request bounds
MAX_ID_LEN = 512
MAX_GROUPS = 512
MAX_CURSOR_LEN = 512
MAX_VISIBLE_NODES = HARD_NODE_CAP
MAX_VISIBLE_EDGES = HARD_EDGE_CAP
MAX_COUNT_NODES = HARD_NODE_CAP
MAX_SCOPE_ENTITIES = 200
MAX_OVERLAY_K = 15
OVERLAY_K_OPTIONS = (0, 5, 10, 15)
MAX_BODY_BYTES = 256 * 1024

# per-node reachability enumeration bound (beyond it counts are lower bounds)
REACH_LIMIT = 1_000_000
