/**
 * Pure functions for the archive presentation. No React, no store, no network: they are unit-tested
 * with node (scripts/test-icde-selectors.mjs). Nothing here scores, ranks or predicts; it orders and
 * groups archived rows by their recorded ranks and builds a drawing model.
 */
import { tripleKey, type ArchivedRow, type MatchedPair, type Membership, type NbEdge, type NbNode, type Session } from "./archiveTypes";

// ------------------------------------------------------------------ formatting
export const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function fmtNum(x: number | null | undefined, digits = 3): string {
  if (!isNum(x)) return "—";
  const v = Number(x.toFixed(digits));
  return (Object.is(v, -0) ? 0 : v).toFixed(digits);
}
export function fmtInt(x: number | null | undefined): string {
  return isNum(x) ? Math.round(x).toLocaleString("en-US") : "—";
}
export function fmtSigned(x: number | null | undefined, digits = 2, unit = ""): string {
  if (!isNum(x)) return "—";
  const s = fmtNum(x, digits);
  return (Number(s) > 0 ? "+" : "") + s + unit;
}
export function display(id: string, label: string | null | undefined): string {
  const l = (label ?? "").trim();
  return l && l !== id ? l : id;
}
export function delta(a: number | null | undefined, b: number | null | undefined): number | null {
  return isNum(a) && isNum(b) ? b - a : null;
}

// ------------------------------------------------------------------ membership and overlay
export const MEMBERSHIP_TEXT: Record<Membership, string> = {
  both: "In both archived top-200 lists",
  omnia: "Only in OMNIA's archived top-200",
  omniaPlus: "Only in OMNIA+'s archived top-200",
  outside_topB: "Outside both archived top-200 lists (stored pool only)",
  unknown: "Membership unknown (an arm's file is missing)",
};

/** Rows to draw on the canvas: each method's best archived global top-B ranks inside the scope, then the union. */
export function overlayRows(rows: ArchivedRow[], method: "A0" | "V1" | "compare", k: number): ArchivedRow[] {
  const byArm = (arm: "A0" | "V1") =>
    rows
      .filter((r) => r.arms[arm]?.in_topB && isNum(r.arms[arm]?.topB_rank))
      .sort((a, b) => (a.arms[arm]!.topB_rank! - b.arms[arm]!.topB_rank!) || a.key.localeCompare(b.key))
      .slice(0, k);
  const chosen = method === "compare" ? [...byArm("A0"), ...byArm("V1")] : byArm(method);
  const seen = new Set<string>();
  return chosen.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
}

export function rankText(r: ArchivedRow, arm: "A0" | "V1"): string {
  const a = r.arms[arm];
  if (!a) return "not in stored pool";
  if (a.in_topB && isNum(a.topB_rank)) return `global #${a.topB_rank}`;
  if (isNum(a.pool_rank)) return `pool #${a.pool_rank} (outside top-200)`;
  return "no recorded rank";
}

// ------------------------------------------------------------------ graph model
export type GraphMode = "before" | "candidates" | "review" | "refined";
export type EdgeKind = "observed" | "both" | "omnia" | "omniaPlus" | "outside" | "added" | "rejected" | "uncertain" | "evidence";
export type GNode = {
  id: string;
  label: string | null;
  degree: number | null;
  hop: number | null;
  seed: boolean;
  role: "observed" | "candidate-endpoint" | "evidence" | "session-endpoint";
  omitted: number;
  pinned: boolean;
};
export type GEdge = {
  id: string; // exact triple key
  source: string;
  target: string;
  relation: string;
  relationLabel: string | null;
  kind: EdgeKind;
  observed: boolean;
  candidateKey: string | null;
  membership: Membership | null;
  review: "accepted" | "rejected" | "uncertain" | "correction" | null;
  evidence: boolean;
  selected: boolean;
  parallelIndex: number;
  parallelCount: number;
  selfLoop: boolean;
};
export type GraphCounts = {
  observedNodes: number;
  candidateEndpointNodes: number;
  evidenceNodes: number;
  sessionNodes: number;
  totalNodes: number;
  observedEdges: number;
  candidateEdges: number;
  sessionEdges: number;
  evidenceEdges: number;
  totalEdges: number;
};

export type GraphInput = {
  nodes: NbNode[];
  edges: NbEdge[];
  extraNodes?: NbNode[];
  extraEdges?: { source: string; target: string; relation: string; relation_label: string | null }[];
  hidden?: Set<string>;
  pinned?: Set<string>;
  overlay: ArchivedRow[];
  selected: ArchivedRow | null;
  mode: GraphMode;
  session: Session | null;
  focus: { edges: [string, string, string][]; nodes: string[] } | null;
  labels: Record<string, string | null>;
  relationLabels: Record<string, string | null>;
  totalCap: { nodes: number; edges: number };
};

const memKind = (m: Membership): EdgeKind => (m === "both" ? "both" : m === "omnia" ? "omnia" : m === "omniaPlus" ? "omniaPlus" : "outside");

export function buildGraphModel(g: GraphInput): { nodes: GNode[]; edges: GEdge[]; counts: GraphCounts; capped: { nodes: number; edges: number } } {
  const hidden = g.hidden ?? new Set<string>();
  const pinned = g.pinned ?? new Set<string>();
  const nodes = new Map<string, GNode>();
  const addNode = (id: string, role: GNode["role"], base?: Partial<GNode>) => {
    if (hidden.has(id)) return false;
    const cur = nodes.get(id);
    if (cur) return true;
    nodes.set(id, { id, label: base?.label ?? g.labels[id] ?? null, degree: base?.degree ?? null, hop: base?.hop ?? null, seed: Boolean(base?.seed), role, omitted: base?.omitted ?? 0, pinned: pinned.has(id) });
    return true;
  };
  for (const n of [...g.nodes, ...(g.extraNodes ?? [])]) addNode(n.id, "observed", { label: n.label, degree: n.degree, hop: n.hop, seed: n.is_seed, omitted: n.omitted_neighbors });

  const edges = new Map<string, GEdge>();
  const put = (h: string, r: string, t: string, patch: Partial<GEdge>) => {
    const k = tripleKey(h, r, t);
    const cur = edges.get(k);
    if (cur) {
      edges.set(k, { ...cur, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null && v !== false)) } as GEdge);
      return;
    }
    edges.set(k, {
      id: k, source: h, target: t, relation: r, relationLabel: g.relationLabels[r] ?? null, kind: "observed", observed: false, candidateKey: null, membership: null,
      review: null, evidence: false, selected: false, parallelIndex: 0, parallelCount: 1, selfLoop: h === t, ...patch,
    });
  };
  for (const e of [...g.edges, ...(g.extraEdges ?? [])]) {
    if (nodes.has(e.source) && nodes.has(e.target)) put(e.source, e.relation, e.target, { observed: true, kind: "observed", relationLabel: e.relation_label ?? g.relationLabels[e.relation] ?? null });
  }

  // candidate overlay (archived rows only)
  const drawCandidates = g.mode !== "before";
  const rows = drawCandidates ? [...g.overlay] : [];
  if (drawCandidates && g.selected && !rows.some((r) => r.key === g.selected!.key)) rows.push(g.selected);
  const reviewOf = new Map<string, GEdge["review"]>();
  if (g.session) {
    for (const a of g.session.overlay.added) reviewOf.set(tripleKey(...a.triple), a.via === "correction" ? "correction" : "accepted");
    for (const a of g.session.overlay.rejected) reviewOf.set(tripleKey(...a.triple), "rejected");
    for (const a of g.session.overlay.uncertain) reviewOf.set(tripleKey(...a.triple), "uncertain");
  }
  for (const r of rows) {
    const rev = reviewOf.get(r.key) ?? null;
    if (g.mode === "refined" && rev !== "accepted") continue; // refined graph: observed ∪ accepted additions only
    if (!addNode(r.head, "candidate-endpoint", { label: r.labels.head }) || !addNode(r.tail, "candidate-endpoint", { label: r.labels.tail })) continue;
    const showReview = g.mode === "review" || g.mode === "refined" || g.mode === "candidates";
    put(r.head, r.relation, r.tail, {
      candidateKey: r.key, membership: r.membership, relationLabel: r.labels.relation ?? g.relationLabels[r.relation] ?? null,
      kind: showReview && rev === "accepted" ? "added" : showReview && rev === "rejected" && g.mode !== "candidates" ? "rejected" : showReview && rev === "uncertain" && g.mode === "review" ? "uncertain" : memKind(r.membership),
      review: rev, selected: g.selected?.key === r.key,
    });
  }
  // session additions not in the current candidate overlay (accepted corrections etc.)
  if (g.session && (g.mode === "review" || g.mode === "refined")) {
    for (const a of g.session.overlay.added) {
      const [h, r, t] = a.triple;
      if (!nodes.has(h) && !nodes.has(t)) continue; // outside the current view: counted, not drawn
      addNode(h, "session-endpoint");
      addNode(t, "session-endpoint");
      put(h, r, t, { kind: "added", review: a.via === "correction" ? "correction" : "accepted" });
    }
    if (g.mode === "review") {
      for (const a of [...g.session.overlay.rejected, ...g.session.overlay.uncertain]) {
        const [h, r, t] = a.triple;
        if (!nodes.has(h) || !nodes.has(t)) continue;
        const k = tripleKey(h, r, t);
        if (edges.get(k)?.observed) continue;
        put(h, r, t, { kind: reviewOf.get(k) === "uncertain" ? "uncertain" : "rejected", review: reviewOf.get(k) ?? "rejected" });
      }
    }
  }
  // evidence focus: verified observed edges only
  if (g.focus) {
    for (const id of g.focus.nodes) addNode(id, "evidence");
    for (const [h, r, t] of g.focus.edges) {
      if (!nodes.has(h)) addNode(h, "evidence");
      if (!nodes.has(t)) addNode(t, "evidence");
      put(h, r, t, { evidence: true, observed: true });
    }
  }

  // hard total caps (display only): keep seeds, selected, evidence and pinned first
  let nodeList = [...nodes.values()];
  const keepFirst = (n: GNode) =>
    n.seed || n.pinned || n.role === "evidence" || (g.selected && (n.id === g.selected.head || n.id === g.selected.tail)) ? 0 : n.role === "observed" ? 1 : 2;
  const capped = { nodes: 0, edges: 0 };
  if (nodeList.length > g.totalCap.nodes) {
    nodeList = nodeList.sort((a, b) => keepFirst(a) - keepFirst(b)).slice(0, g.totalCap.nodes);
    capped.nodes = nodes.size - nodeList.length;
  }
  const keepIds = new Set(nodeList.map((n) => n.id));
  let edgeList = [...edges.values()].filter((e) => keepIds.has(e.source) && keepIds.has(e.target));
  if (edgeList.length > g.totalCap.edges) {
    const pri = (e: GEdge) => (e.selected || e.evidence ? 0 : e.candidateKey || e.review ? 1 : 2);
    const before = edgeList.length;
    edgeList = edgeList.sort((a, b) => pri(a) - pri(b)).slice(0, g.totalCap.edges);
    capped.edges = before - edgeList.length;
  }
  // parallel edges between the same unordered pair get distinct offsets (direction-aware in the renderer)
  const groups = new Map<string, GEdge[]>();
  for (const e of edgeList) {
    const pk = [e.source, e.target].sort().join("\u0000");
    groups.set(pk, [...(groups.get(pk) ?? []), e]);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.id.localeCompare(b.id));
    list.forEach((e, i) => {
      e.parallelIndex = i;
      e.parallelCount = list.length;
    });
  }
  const counts: GraphCounts = {
    observedNodes: nodeList.filter((n) => n.role === "observed").length,
    candidateEndpointNodes: nodeList.filter((n) => n.role === "candidate-endpoint").length,
    evidenceNodes: nodeList.filter((n) => n.role === "evidence").length,
    sessionNodes: nodeList.filter((n) => n.role === "session-endpoint").length,
    totalNodes: nodeList.length,
    observedEdges: edgeList.filter((e) => e.observed && !e.candidateKey).length,
    candidateEdges: edgeList.filter((e) => e.candidateKey && e.kind !== "added").length,
    sessionEdges: edgeList.filter((e) => e.review && (e.kind === "added" || e.kind === "rejected" || e.kind === "uncertain")).length,
    evidenceEdges: edgeList.filter((e) => e.evidence).length,
    totalEdges: edgeList.length,
  };
  return { nodes: nodeList, edges: edgeList, counts, capped };
}

// ------------------------------------------------------------------ stable layout
export type XY = { x: number; y: number };

/** Positions for nodes without one: hop rings for a fresh graph, otherwise a free slot next to a placed neighbour. */
export function placeNodes(nodes: GNode[], edges: GEdge[], existing: Record<string, XY>): Record<string, XY> {
  const out: Record<string, XY> = {};
  const placed = (id: string) => out[id] ?? existing[id];
  const all = () => [...Object.values(existing), ...Object.values(out)];
  const free = (p: XY) => all().every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 150);
  const missing = nodes.filter((n) => !existing[n.id]);
  if (!missing.length) return out;
  const anyPlaced = nodes.some((n) => existing[n.id]);
  if (!anyPlaced) {
    const seeds = missing.filter((n) => n.seed);
    seeds.forEach((s, i) => (out[s.id] = { x: i * 320, y: 0 }));
    if (!seeds.length) out[missing[0].id] = { x: 0, y: 0 };
  }
  const nbr = new Map<string, string[]>();
  for (const e of edges) {
    nbr.set(e.source, [...(nbr.get(e.source) ?? []), e.target]);
    nbr.set(e.target, [...(nbr.get(e.target) ?? []), e.source]);
  }
  const queue = [...missing].sort((a, b) => (a.hop ?? 9) - (b.hop ?? 9) || a.id.localeCompare(b.id));
  for (let round = 0; round < 3; round++) {
    for (const n of queue) {
      if (placed(n.id)) continue;
      const anchorId = (nbr.get(n.id) ?? []).find((m) => placed(m));
      if (!anchorId && round < 2) continue;
      const anchor = anchorId ? placed(anchorId)! : { x: 0, y: 0 };
      const base = anchorId ? 210 : 420;
      let slot: XY | null = null;
      for (let ring = 0; ring < 6 && !slot; ring++) {
        const r = base + ring * 130;
        const steps = 10 + ring * 4;
        const start = (hashCode(n.id) % steps) / steps;
        for (let s = 0; s < steps; s++) {
          const ang = 2 * Math.PI * (start + s / steps);
          const p = { x: Math.round(anchor.x + r * Math.cos(ang)), y: Math.round(anchor.y + r * 0.72 * Math.sin(ang)) };
          if (free(p)) {
            slot = p;
            break;
          }
        }
      }
      out[n.id] = slot ?? { x: anchor.x + 900, y: anchor.y };
    }
  }
  return out;
}

export function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// ------------------------------------------------------------------ stage availability (not execution)
export type StageState = "not_selected" | "loading" | "recorded" | "partially_recorded" | "not_recorded" | "missing" | "error" | "session_review";
export type StageSummary = { key: string; title: string; state: StageState; detail: string };

export function deriveStageSummary(a: {
  hasScope: boolean;
  loading: boolean;
  error: boolean;
  total: number | null;
  counts: { both: number; omnia_only: number; omnia_plus_only: number; outside_topB: number } | null;
  structuralState: string | null;
  semanticState: string | null;
  rowsLoaded: ArchivedRow[];
  selected: ArchivedRow | null;
  session: Session | null;
  adaptationRecords: number;
}): StageSummary[] {
  const gen: StageSummary = !a.hasScope
    ? { key: "generation", title: "Candidates (archived)", state: "not_selected", detail: "choose a region, then load archived candidates" }
    : a.loading
      ? { key: "generation", title: "Candidates (archived)", state: "loading", detail: "reading archived rows…" }
      : a.error
        ? { key: "generation", title: "Candidates (archived)", state: "error", detail: "could not read archived rows" }
        : { key: "generation", title: "Candidates (archived)", state: "recorded", detail: a.total === null ? "—" : `${a.total} in scope` };
  const per = (state: string | null, title: string, key: string, field: "structural" | "semantic"): StageSummary => {
    if (state !== "recorded") return { key, title, state: "missing", detail: "not recorded for this dataset" };
    if (!a.selected) return { key, title, state: "not_selected", detail: "select a candidate" };
    const s = a.selected[field].state;
    return { key, title, state: s === "recorded" ? "recorded" : "not_recorded", detail: s === "recorded" ? "recorded for the selected candidate" : "not recorded for the selected candidate" };
  };
  const review: StageSummary = a.session
    ? { key: "review", title: "Your review (session)", state: "session_review", detail: `${a.session.overlay.counts.decisions} decision(s)` }
    : { key: "review", title: "Your review (session)", state: "not_selected", detail: "no session" };
  const adapt: StageSummary = a.adaptationRecords
    ? { key: "adaptation", title: "Recorded adaptation runs", state: "recorded", detail: `${a.adaptationRecords} archived run(s)` }
    : { key: "adaptation", title: "Recorded adaptation runs", state: "missing", detail: "none for this dataset (CoDEx-M only)" };
  return [gen, per(a.structuralState, "TransE (recorded)", "structural", "structural"), per(a.semanticState, "LLM (recorded)", "semantic", "semantic"), review, adapt];
}

// ------------------------------------------------------------------ evaluation
export type PairView = MatchedPair & { deltaHits: number | null; direction: "improved" | "tied" | "declined" | "unavailable" };
export function pairViews(pairs: MatchedPair[]): PairView[] {
  return pairs.map((p) => {
    const ok = p.status === "matched";
    const d = ok ? delta(p.A0_hits, p.V1_hits) : null;
    return { ...p, deltaHits: d, direction: d === null ? "unavailable" : d > 0 ? "improved" : d < 0 ? "declined" : "tied" };
  });
}
export function outcomeCounts(v: PairView[]) {
  return {
    matched: v.filter((x) => x.direction !== "unavailable").length,
    improved: v.filter((x) => x.direction === "improved").length,
    tied: v.filter((x) => x.direction === "tied").length,
    declined: v.filter((x) => x.direction === "declined").length,
    unavailable: v.filter((x) => x.direction === "unavailable").length,
  };
}

/** Spreadsheet-safe CSV cell (prevents formula injection when an export is opened in a spreadsheet). */
export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
