/**
 * Graph-exploration limits (engineering decisions, not reported results). Mirrors
 * backend/app/icde_archive/limits.py; the server validates every value again.
 */
export const DEFAULT_NODE_CAP = 60;
export const DEFAULT_EDGE_CAP = 120;
export const NODE_PRESETS = [24, 40, 60, 80, 120, 200] as const;
export const EDGE_PRESETS = [50, 80, 120, 200, 400] as const;
/** Whole canvas, all layers (observed, candidate, evidence, session). */
export const HARD_NODE_CAP = 200;
export const HARD_EDGE_CAP = 400;
export const MAX_HOPS = 3;
export const HOP_FANOUT = 24;
export const SEED_CAP = 20;
export const SCOPE_CAP = 200;

export const OVERLAY_K_OPTIONS = [0, 5, 10, 15] as const;
export const DEFAULT_OVERLAY_K = 10;

/** A browse page is a page of incident triples (several can lead to one neighbour). */
export const PAGE_SIZES = [12, 24, 48] as const;
export const DEFAULT_PAGE = 24;

/** Bounded browser memory for the view history (Back) and cached previews. */
export const VIEW_HISTORY_CAP = 20;
export const PREVIEW_CACHE_CAP = 24;

export const VIEW_DEFAULTS = {
  hops: 1 as 1 | 2 | 3,
  direction: "both" as "in" | "out" | "both",
  nodeCap: DEFAULT_NODE_CAP,
  edgeCap: DEFAULT_EDGE_CAP,
  observedRelations: [] as string[],
};

export const COUNT_TEXT = {
  capNote: `Observed caps choose the base neighbourhood; the whole canvas never exceeds ${HARD_NODE_CAP} nodes / ${HARD_EDGE_CAP} edges including candidates, evidence and session edges.`,
  displayedScope: "Displayed = observed exploration nodes currently drawn (seeds, pins, base and expanded nodes); not candidate-only endpoints, not temporary evidence nodes, not pixels on screen.",
  globalTopB: "Archived top-B: each method's recorded global top-B list, restricted to the scope.",
  storedPool: "Stored pool: rows the campaign actually saved for this archive (bounded pools), not every generated candidate.",
} as const;
