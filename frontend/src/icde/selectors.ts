/**
 * Pure functions for the archive presentation. No React, no store, no network: they are unit-tested
 * with node (scripts/test-icde-selectors.mjs). Nothing here scores, ranks or predicts; it orders and
 * groups archived rows by their recorded ranks and builds a drawing model.
 */
import { tripleKey, type ArchivedRow, type Decision, type MatchedPair, type Membership, type NbEdge, type NbNode, type NodeCounts, type Session } from "./archiveTypes";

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
/** A signed change. A non-zero value keeps its sign even when it rounds to zero ("-0.00" is a small loss); only an exact zero reads "0.00". */
export function fmtSigned(x: number | null | undefined, digits = 2, unit = ""): string {
  if (!isNum(x)) return "—";
  const s = fmtNum(x, digits);
  if (Number(s) === 0 && x !== 0) return (x > 0 ? "+" : "-") + s + unit;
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
  both: "Proposed by both methods (in both top-ranked lists)",
  omnia: "Only in OMNIA's top-ranked results",
  omniaPlus: "Only in OMNIA+'s top-ranked results",
  outside_topB: "Stored candidate, outside both top-ranked lists",
  unknown: "Membership unknown (an arm's file is missing)",
};
/** Short plain labels for lists and legends (membership of a method's recorded list, never a truth claim). */
export const MEMBERSHIP_SHORT: Record<Membership, string> = {
  both: "Both methods",
  omnia: "Only OMNIA",
  omniaPlus: "Only OMNIA+",
  outside_topB: "Stored only",
  unknown: "Unknown",
};

/** The stated region predicate (same rule as the server): applied to archived rows and to session additions. */
export function inScope(policy: "head" | "either" | "both", ents: Set<string>, rels: Set<string>, t: readonly [string, string, string] | string[]): boolean {
  const [h, r, tl] = t;
  if (rels.size && !rels.has(r)) return false;
  if (policy === "head") return ents.has(h);
  if (policy === "both") return ents.has(h) && ents.has(tl);
  return ents.has(h) || ents.has(tl);
}

/** Exact method comparison on canonical triple keys (never a page or a drawn subset). */
export function compareSets(A: Iterable<string>, B: Iterable<string>) {
  const a = new Set(A);
  const b = new Set(B);
  const both = [...a].filter((k) => b.has(k));
  const omniaOnly = [...a].filter((k) => !b.has(k));
  const plusOnly = [...b].filter((k) => !a.has(k));
  const union = new Set([...a, ...b]);
  return { both, omniaOnly, plusOnly, union: [...union], sizes: { A: a.size, B: b.size, both: both.length, omniaOnly: omniaOnly.length, plusOnly: plusOnly.length, union: union.size } };
}

export type ReviewDecision = { triple: [string, string, string]; decision: Decision; corrected: [string, string, string] | null };
/**
 * Unique additions of a review session: final decision per triple (a changed decision replaces the earlier
 * one), accepted triples plus confirmed replacements that are not already observed, each counted once.
 * Rejecting never subtracts from the observed graph.
 */
export function sessionAdditions(history: ReviewDecision[], isObserved: (key: string) => boolean) {
  const last = new Map<string, ReviewDecision>();
  for (const d of history) {
    const k = tripleKey(...d.triple);
    last.delete(k);
    last.set(k, d);
  }
  const final = [...last.values()];
  const added = new Map<string, { via: "accept" | "correction"; replaces: string | null }>();
  let correctionsObserved = 0;
  let proposals = 0;
  for (const d of final) {
    if (d.decision === "accept") {
      proposals += 1;
      const k = tripleKey(...d.triple);
      if (!added.has(k)) added.set(k, { via: "accept", replaces: null });
    } else if (d.decision === "correct" && d.corrected) {
      const k = tripleKey(...d.corrected);
      if (isObserved(k)) {
        correctionsObserved += 1;
        continue;
      }
      proposals += 1;
      if (!added.has(k)) added.set(k, { via: "correction", replaces: tripleKey(...d.triple) });
    }
  }
  return {
    final,
    added: [...added.keys()],
    viaAccept: [...added.values()].filter((x) => x.via === "accept").length,
    viaCorrection: [...added.values()].filter((x) => x.via === "correction").length,
    duplicatesMerged: proposals - added.size,
    correctionsObserved,
    rejected: final.filter((d) => d.decision === "reject").length,
    uncertain: final.filter((d) => d.decision === "uncertain").length,
  };
}

/** A count that may be unavailable: null is shown as "not available", never as 0. */
export const countText = (x: number | null | undefined) => (isNum(x) ? fmtInt(x) : "not available");

/**
 * Each method's best archived global top-B ranks among the given rows, then the union. The canvas uses the
 * server's candidate-overlay answer (complete scope); this helper is only valid on a complete row set.
 */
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
  if (!a) return "not stored";
  if (a.in_topB && isNum(a.topB_rank)) return `#${a.topB_rank}`;
  if (isNum(a.pool_rank)) return `stored #${a.pool_rank} (not top-ranked)`;
  return "no recorded rank";
}

// ------------------------------------------------------------------ exploration state (observed graph only)
/** One accepted page of an expansion: which exact triples and nodes it contributed (provenance). */
export type PageRecord = { queryKey: string; offset: number; edgeKeys: string[]; nodeIds: string[] };
/** Accumulated, de-duplicated expansions of one owner node. Several group selections and pages coexist. */
export type ExpansionBranch = {
  owner: string;
  pages: PageRecord[];
  nodesById: Record<string, NbNode>;
  edgesByKey: Record<string, NbEdge>;
  cursorByQuery: Record<string, string | null>;
  totalByQuery: Record<string, number>;
};
export type PageInput = {
  query_fingerprint: string;
  offset: number;
  next_cursor: string | null;
  total_matching_triples: number;
  edges: { source: string; target: string; relation: string; relation_label: string | null }[];
  nodes: { id: string; label: string | null; degree: number }[];
};

const nbNode = (n: { id: string; label: string | null; degree: number }): NbNode => ({ id: n.id, label: n.label, degree: n.degree, hop: 1, is_seed: false, omitted_neighbors: 0, boundary: false });
const nbEdge = (e: { source: string; target: string; relation: string; relation_label: string | null }): NbEdge => ({
  id: tripleKey(e.source, e.relation, e.target), source: e.source, target: e.target, relation: e.relation, relation_label: e.relation_label, kind: "observed",
});

/**
 * Merge an accepted page into the owner's branch. Idempotent (same page and edges again = no change);
 * never replaces earlier pages or other group selections of the same owner. `accept` limits the page to
 * the triples the user confirmed (for example when only part of it fits the canvas).
 */
export function mergeExpansionPage(branches: ExpansionBranch[], owner: string, page: PageInput, accept?: Set<string>): ExpansionBranch[] {
  const prev = branches.find((b) => b.owner === owner);
  const b: ExpansionBranch = prev
    ? { ...prev, pages: [...prev.pages], nodesById: { ...prev.nodesById }, edgesByKey: { ...prev.edgesByKey }, cursorByQuery: { ...prev.cursorByQuery }, totalByQuery: { ...prev.totalByQuery } }
    : { owner, pages: [], nodesById: {}, edgesByKey: {}, cursorByQuery: {}, totalByQuery: {} };
  const meta = new Map(page.nodes.map((n) => [n.id, n]));
  const edges = page.edges.filter((e) => !accept || accept.has(tripleKey(e.source, e.relation, e.target)));
  const edgeKeys: string[] = [];
  const nodeIds: string[] = [];
  for (const e of edges) {
    const k = tripleKey(e.source, e.relation, e.target);
    edgeKeys.push(k);
    if (!b.edgesByKey[k]) b.edgesByKey[k] = nbEdge(e);
    for (const id of [e.source, e.target]) {
      if (!nodeIds.includes(id)) nodeIds.push(id);
      if (!b.nodesById[id]) b.nodesById[id] = nbNode(meta.get(id) ?? { id, label: null, degree: 0 });
    }
  }
  const pk = `${page.query_fingerprint}@${page.offset}`;
  const i = b.pages.findIndex((x) => `${x.queryKey}@${x.offset}` === pk);
  if (i >= 0) {
    const cur = b.pages[i];
    b.pages[i] = { ...cur, edgeKeys: [...new Set([...cur.edgeKeys, ...edgeKeys])], nodeIds: [...new Set([...cur.nodeIds, ...nodeIds])] };
  } else {
    b.pages.push({ queryKey: page.query_fingerprint, offset: page.offset, edgeKeys, nodeIds });
  }
  // continue after the furthest page added for this query
  const furthest = Math.max(...b.pages.filter((x) => x.queryKey === page.query_fingerprint).map((x) => x.offset));
  if (page.offset >= furthest) b.cursorByQuery[page.query_fingerprint] = page.next_cursor;
  b.totalByQuery[page.query_fingerprint] = page.total_matching_triples;
  return prev ? branches.map((x) => (x.owner === owner ? b : x)) : [...branches, b];
}

/**
 * Remove one owner's contributed pages. A branch stays only while its owner is reachable from the roots
 * (the base neighbourhood and pinned/seed nodes) through other surviving branches — computed as a
 * fixpoint, so a branch cannot keep itself (or a cycle of orphaned branches) alive. Nodes another
 * surviving owner reaches stay. Protected nodes (seeds, pins) that were only reachable through removed
 * branches are returned as `retained`: they stay drawn as isolated nodes, labelled as such.
 */
export function collapseOwner(baseIds: Set<string>, branches: ExpansionBranch[], owner: string, protectedIds: Set<string>): { branches: ExpansionBranch[]; removedOwners: string[]; retained: NbNode[] } {
  const candidates = branches.filter((b) => b.owner !== owner);
  const loaded = new Set(baseIds);
  for (const b of branches) for (const id of Object.keys(b.nodesById)) loaded.add(id);
  const present = new Set(baseIds);
  for (const id of protectedIds) if (loaded.has(id)) present.add(id);
  const alive = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of candidates) {
      if (alive.has(b.owner) || !present.has(b.owner)) continue;
      alive.add(b.owner);
      for (const id of Object.keys(b.nodesById)) present.add(id);
      changed = true;
    }
  }
  const keep = candidates.filter((b) => alive.has(b.owner));
  const removed = branches.filter((b) => !alive.has(b.owner));
  const drawn = new Set(baseIds);
  for (const b of keep) for (const id of Object.keys(b.nodesById)) drawn.add(id);
  const retained: NbNode[] = [];
  const seen = new Set<string>();
  for (const b of removed) {
    for (const n of Object.values(b.nodesById)) {
      if (protectedIds.has(n.id) && !drawn.has(n.id) && !seen.has(n.id)) {
        seen.add(n.id);
        retained.push(n);
      }
    }
  }
  return { branches: keep, removedOwners: removed.map((b) => b.owner), retained };
}

/** Loaded observed graph: base neighbourhood ∪ expansion pages ∪ retained nodes, de-duplicated, in a stable order. */
export function loadedObserved(base: { nodes: NbNode[]; edges: NbEdge[] } | null, branches: ExpansionBranch[], retained: NbNode[] = []): { nodes: NbNode[]; edges: NbEdge[] } {
  const nodes = new Map<string, NbNode>();
  const edges = new Map<string, NbEdge>();
  for (const n of base?.nodes ?? []) nodes.set(n.id, n);
  for (const e of base?.edges ?? []) edges.set(tripleKey(e.source, e.relation, e.target), e);
  for (const b of branches) {
    for (const pg of b.pages) {
      for (const k of pg.edgeKeys) {
        const e = b.edgesByKey[k];
        if (e && !edges.has(k)) edges.set(k, e);
      }
      for (const id of pg.nodeIds) if (!nodes.has(id) && b.nodesById[id]) nodes.set(id, b.nodesById[id]);
    }
  }
  for (const n of retained) if (!nodes.has(n.id)) nodes.set(n.id, n);
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Room kept free for protected overlay items (selected candidate endpoints, one evidence path). */
export const PROTECTED_RESERVE = { nodes: 8, edges: 16 };
export const OBSERVED_LAYER_CAP = { nodes: 200 - PROTECTED_RESERVE.nodes, edges: 400 - PROTECTED_RESERVE.edges };

export type ObservedSelection = {
  nodes: NbNode[];
  edges: NbEdge[];
  loaded: { nodes: number; edges: number };
  capped: { nodes: number; edges: number; edgesByEndpoint: number };
  hidden: { nodes: number; edges: number };
  orphaned: string[];
  protectedOverflow: string[];
};

/**
 * The canonical cap-selected observed subgraph, shared by the canvas, the counts line and the
 * "Displayed" scope: protected nodes (seeds, pins) first, then the base neighbourhood, then expansions in
 * the order they were added. Every kept edge has both endpoints kept; hidden nodes are excluded.
 */
export function selectObserved(loaded: { nodes: NbNode[]; edges: NbEdge[] }, opts: { hidden?: Set<string>; protectedIds?: Set<string>; cap?: { nodes: number; edges: number } } = {}): ObservedSelection {
  const hidden = opts.hidden ?? new Set<string>();
  const prot = opts.protectedIds ?? new Set<string>();
  const cap = opts.cap ?? OBSERVED_LAYER_CAP;
  const visible = loaded.nodes.filter((n) => !hidden.has(n.id));
  const ordered = [...visible.filter((n) => prot.has(n.id) || n.is_seed), ...visible.filter((n) => !(prot.has(n.id) || n.is_seed))];
  const nodes = ordered.slice(0, cap.nodes);
  const overflow = ordered.slice(cap.nodes).filter((n) => prot.has(n.id) || n.is_seed).map((n) => n.id);
  const keep = new Set(nodes.map((n) => n.id));
  const hiddenEdges = loaded.edges.filter((e) => hidden.has(e.source) || hidden.has(e.target)).length;
  const candidates = loaded.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target));
  const withEnds = candidates.filter((e) => keep.has(e.source) && keep.has(e.target));
  const edges = withEnds.slice(0, cap.edges);
  const touched = new Set<string>();
  for (const e of edges) {
    touched.add(e.source);
    touched.add(e.target);
  }
  const hadEdges = new Set<string>();
  for (const e of candidates) {
    hadEdges.add(e.source);
    hadEdges.add(e.target);
  }
  return {
    nodes,
    edges,
    loaded: { nodes: loaded.nodes.length, edges: loaded.edges.length },
    capped: { nodes: visible.length - nodes.length, edges: withEnds.length - edges.length, edgesByEndpoint: candidates.length - withEnds.length },
    hidden: { nodes: loaded.nodes.length - visible.length, edges: hiddenEdges },
    orphaned: nodes.filter((n) => hadEdges.has(n.id) && !touched.has(n.id)).map((n) => n.id),
    protectedOverflow: overflow,
  };
}

/** Exact ids for the "Displayed" scope: the selected observed nodes (never candidate or evidence nodes). */
export function displayedScopeIds(sel: ObservedSelection): string[] {
  return [...new Set(sel.nodes.map((n) => n.id))].sort();
}

/** What adding (part of) a browse page would do, in the page's deterministic order. */
export type PagePlan = { addEdgeKeys: string[]; skippedEdgeKeys: string[]; alreadyShown: number; newNodes: number; newEdges: number; roomNodes: number; roomEdges: number };
export function planPageAdd(sel: ObservedSelection, page: PageInput, chosen: Set<string> | null, cap = OBSERVED_LAYER_CAP): PagePlan {
  const ids = new Set(sel.nodes.map((n) => n.id));
  const keys = new Set(sel.edges.map((e) => tripleKey(e.source, e.relation, e.target)));
  let roomNodes = Math.max(0, cap.nodes - sel.nodes.length);
  let roomEdges = Math.max(0, cap.edges - sel.edges.length);
  const out: PagePlan = { addEdgeKeys: [], skippedEdgeKeys: [], alreadyShown: 0, newNodes: 0, newEdges: 0, roomNodes, roomEdges };
  for (const e of page.edges) {
    const k = tripleKey(e.source, e.relation, e.target);
    if (chosen && !chosen.has(k)) continue;
    if (keys.has(k)) {
      out.alreadyShown += 1;
      continue;
    }
    const fresh = [e.source, e.target].filter((x, i, a) => !ids.has(x) && a.indexOf(x) === i);
    if (fresh.length > roomNodes || roomEdges < 1) {
      out.skippedEdgeKeys.push(k);
      continue;
    }
    fresh.forEach((x) => ids.add(x));
    keys.add(k);
    roomNodes -= fresh.length;
    roomEdges -= 1;
    out.newNodes += fresh.length;
    out.newEdges += 1;
    out.addEdgeKeys.push(k);
  }
  return out;
}

/** Exact union of the chosen (relation, direction) groups: a self-loop belongs to both groups of its relation. */
export function unionTriples(groups: { relation: string; direction: string; total_triples: number; self_loops: number }[], chosen: Set<string>): number {
  let tot = 0;
  const dirs = new Map<string, number>();
  for (const g of groups) {
    if (!chosen.has(`${g.direction}|${g.relation}`)) continue;
    tot += g.total_triples;
    dirs.set(g.relation, (dirs.get(g.relation) ?? 0) + 1);
  }
  for (const g of groups) if (g.direction === "out" && dirs.get(g.relation) === 2) tot -= g.self_loops;
  return tot;
}

// ------------------------------------------------------------------ graph model
export type GraphMode = "before" | "candidates" | "review" | "refined";
export type EdgeKind =
  | "observed"
  | "candidate"
  | "both"
  | "omnia"
  | "omniaPlus"
  | "outside"
  | "retained"
  | "filteredOut"
  | "plausible"
  | "implausible"
  | "added"
  | "rejected"
  | "uncertain"
  | "evidence"
  | "ruleEvidence";

/** Structural keep/remove partition from a recorded row (presentation only). */
export function structPartition(r: Pick<ArchivedRow, "structural">): "retained" | "filtered_out" | "unknown" {
  const st = r.structural as { filtering_decision?: string; keep_decision?: string; state?: string; distance_below_threshold?: boolean } | undefined;
  if (st?.filtering_decision === "retained" || st?.keep_decision === "keep") return "retained";
  if (st?.filtering_decision === "filtered_out" || st?.keep_decision === "remove") return "filtered_out";
  if (st?.state === "recorded" && typeof st.distance_below_threshold === "boolean") {
    return st.distance_below_threshold ? "retained" : "filtered_out";
  }
  return "unknown";
}

/** Semantic verdict partition from a recorded row (presentation only). */
export function semanticPartition(r: Pick<ArchivedRow, "structural" | "semantic">): string {
  const se = r.semantic as { state?: string; verdict?: string | null } | undefined;
  if (se?.state === "recorded" && se.verdict) return String(se.verdict);
  if (structPartition(r) === "filtered_out") return "not_evaluated";
  return "pending";
}

/** Edge style for a proposal under the active scientific stage (before session acceptance). */
export function stageProposalKind(stage: "generation" | "structural" | "semantic" | "refinement", r: ArchivedRow, uniform: boolean): EdgeKind {
  if (stage === "structural") {
    const p = structPartition(r);
    if (p === "retained") return "retained";
    if (p === "filtered_out") return "filteredOut";
    return uniform ? "candidate" : memKindOf(r.membership);
  }
  if (stage === "semantic" || stage === "refinement") {
    const v = semanticPartition(r);
    if (v === "plausible") return "plausible";
    if (v === "implausible") return "implausible";
    if (v === "insufficient") return "uncertain";
    const p = structPartition(r);
    if (p === "retained") return "retained";
    // a selected filtered-out candidate stays red: it was never sent to the LLM
    if (p === "filtered_out") return "filteredOut";
    return uniform ? "candidate" : memKindOf(r.membership);
  }
  return uniform ? "candidate" : memKindOf(r.membership);
}
export type GNode = {
  id: string;
  label: string | null;
  degree: number | null;
  hop: number | null;
  seed: boolean;
  role: "observed" | "candidate-endpoint" | "evidence" | "session-endpoint" | "context";
  /** Unshown incident triples in the current filter against the drawn graph; null = not yet counted. */
  omitted: number | null;
  unshownEntities: number | null;
  pinned: boolean;
  retained: boolean;
  temporarilyShown: boolean;
  /** For evidence nodes: which generation evidence they belong to (cluster = blue, two-hop rule = orange). */
  evidenceSource?: "rule" | "cluster";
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
  evidenceSource?: "rule" | "cluster";
  selected: boolean;
  parallelIndex: number;
  parallelCount: number;
  selfLoop: boolean;
  /** Short stage annotation on the selected candidate (an assessment is an annotation, never an addition). */
  note: string | null;
};
export type GraphCounts = {
  contextNodes: number;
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
export type GraphConflict = { kind: "protected-overflow"; message: string; missing: string[] };

export type GraphInput = {
  /** Output of selectObserved (already capped and hidden-filtered). */
  observed: ObservedSelection;
  hidden?: Set<string>;
  pinned?: Set<string>;
  retained?: Set<string>;
  overlay: ArchivedRow[];
  selected: ArchivedRow | null;
  mode: GraphMode;
  session: Session | null;
  focus: { edges: [string, string, string][]; nodes: string[]; source?: "rule" | "cluster" } | null;
  labels: Record<string, string | null>;
  relationLabels: Record<string, string | null>;
  totalCap: { nodes: number; edges: number };
  nodeCounts?: Record<string, NodeCounts> | null;
  /** A triple revealed from a list (protected, whatever the overlay budget). */
  reveal?: { h: string; r: string; t: string; kind: EdgeKind; labels?: { head: string | null; relation: string | null; tail: string | null } } | null;
  /** Faint context nodes (e.g. endpoints of a triple drawn only in the other comparison pane): not observed entities. */
  context?: { id: string; label: string | null }[];
  /** Draw every proposal as one "candidate triple" style (OMNIA+ view); false keeps the per-method membership styles. */
  uniform?: boolean;
  /** Review mode: also draw this session's rejected and uncertain triples (default true). */
  showDiscarded?: boolean;
  /** Annotation drawn on the selected candidate edge. */
  annotation?: string | null;
  /** Active workflow stage — colours proposals by recorded structural/semantic status. */
  stage?: "generation" | "structural" | "semantic" | "refinement";
};

const memKindOf = (m: Membership): EdgeKind => (m === "both" ? "both" : m === "omnia" ? "omnia" : m === "omniaPlus" ? "omniaPlus" : "outside");

export function buildGraphModel(g: GraphInput): {
  nodes: GNode[];
  edges: GEdge[];
  counts: GraphCounts;
  capped: { nodes: number; edges: number; overlayRowsSkipped: number };
  conflict: GraphConflict | null;
} {
  const memKind = (m: Membership): EdgeKind => (g.uniform ? "candidate" : memKindOf(m));
  const showDiscarded = g.showDiscarded !== false;
  const hidden = g.hidden ?? new Set<string>();
  const pinned = g.pinned ?? new Set<string>();
  const retained = g.retained ?? new Set<string>();
  const nodes = new Map<string, GNode>();
  const edges = new Map<string, GEdge>();
  const cap = g.totalCap;
  const mk = (id: string, role: GNode["role"], base?: Partial<GNode>): GNode => ({
    id, label: base?.label ?? g.labels[id] ?? null, degree: base?.degree ?? null, hop: base?.hop ?? null, seed: Boolean(base?.seed), role,
    omitted: g.nodeCounts?.[id]?.unshown_incident_triples ?? base?.omitted ?? null, unshownEntities: g.nodeCounts?.[id]?.unshown_neighbor_entities ?? null,
    pinned: pinned.has(id), retained: retained.has(id), temporarilyShown: false,
  });
  const put = (h: string, r: string, t: string, patch: Partial<GEdge>) => {
    const k = tripleKey(h, r, t);
    const cur = edges.get(k);
    if (cur) {
      const p = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null && v !== false)) as Partial<GEdge>;
      // a verified observed triple stays observed whatever overlay refers to it (provenance is never overwritten)
      if (cur.observed) {
        delete p.kind;
        delete p.membership;
      }
      edges.set(k, { ...cur, ...p });
      return;
    }
    edges.set(k, {
      id: k, source: h, target: t, relation: r, relationLabel: g.relationLabels[r] ?? null, kind: "observed", observed: false, candidateKey: null, membership: null,
      review: null, evidence: false, selected: false, parallelIndex: 0, parallelCount: 1, selfLoop: h === t, note: null, ...patch,
    });
  };
  // 1) observed layer (already canonical and capped)
  for (const n of g.observed.nodes) {
    const exact = g.nodeCounts?.[n.id];
    nodes.set(n.id, mk(n.id, "observed", { label: n.label, degree: n.degree, hop: n.hop, seed: n.is_seed, omitted: exact ? exact.unshown_incident_triples : null }));
  }
  for (const e of g.observed.edges) put(e.source, e.relation, e.target, { observed: true, kind: "observed", relationLabel: e.relation_label ?? g.relationLabels[e.relation] ?? null });

  // 2) protected overlay: selected candidate and focused evidence. Shown even if hidden (temporarily); never partial.
  let conflict: GraphConflict | null = null;
  const reviewOf = new Map<string, GEdge["review"]>();
  if (g.session) {
    for (const a of g.session.overlay.added) reviewOf.set(tripleKey(...a.triple), a.via === "correction" ? "correction" : "accepted");
    for (const a of g.session.overlay.rejected) reviewOf.set(tripleKey(...a.triple), "rejected");
    for (const a of g.session.overlay.uncertain) reviewOf.set(tripleKey(...a.triple), "uncertain");
  }
  const showReview = g.mode === "review" || g.mode === "refined" || g.mode === "candidates";
  const stage = g.stage ?? "generation";
  const candPatch = (r: ArchivedRow): Partial<GEdge> => {
    const rev = reviewOf.get(r.key) ?? null;
    // Solid green only after explicit acceptance in this session; otherwise stage-coloured dashed proposals.
    let kind: EdgeKind = stageProposalKind(stage, r, Boolean(g.uniform));
    if (showReview && (rev === "accepted" || rev === "correction")) kind = "added";
    else if (showReview && rev === "rejected" && g.mode !== "candidates") kind = "rejected";
    else if (showReview && rev === "uncertain" && g.mode === "review") kind = "uncertain";
    return {
      candidateKey: r.key,
      membership: r.membership,
      relationLabel: r.labels.relation ?? g.relationLabels[r.relation] ?? null,
      kind,
      review: rev,
      selected: g.selected?.key === r.key,
      note: g.selected?.key === r.key ? g.annotation ?? null : null,
    };
  };
  const drawCandidates = g.mode !== "before";
  const protNodes: { id: string; role: GNode["role"]; label?: string | null }[] = [];
  const protEdges: { h: string; r: string; t: string; patch: Partial<GEdge> }[] = [];
  if (drawCandidates && g.selected && !(g.mode === "refined" && reviewOf.get(g.selected.key) !== "accepted")) {
    // once accepted or corrected in this session, the endpoints belong to the refined graph (no longer a proposal)
    const selRev = reviewOf.get(g.selected.key);
    const selRole: GNode["role"] = (g.mode === "review" || g.mode === "refined") && (selRev === "accepted" || selRev === "correction") ? "session-endpoint" : "candidate-endpoint";
    protNodes.push({ id: g.selected.head, role: selRole, label: g.selected.labels.head }, { id: g.selected.tail, role: selRole, label: g.selected.labels.tail });
    protEdges.push({ h: g.selected.head, r: g.selected.relation, t: g.selected.tail, patch: candPatch(g.selected) });
  }
  if (g.reveal) {
    const v = g.reveal;
    protNodes.push({ id: v.h, role: v.kind === "added" ? "session-endpoint" : "candidate-endpoint", label: v.labels?.head }, { id: v.t, role: v.kind === "added" ? "session-endpoint" : "candidate-endpoint", label: v.labels?.tail });
    protEdges.push({ h: v.h, r: v.r, t: v.t, patch: { kind: v.kind, selected: true, relationLabel: v.labels?.relation ?? g.relationLabels[v.r] ?? null, review: v.kind === "added" ? "accepted" : null, candidateKey: v.kind === "added" ? null : tripleKey(v.h, v.r, v.t) } });
  }
  for (const c of g.context ?? []) if (!protNodes.some((x) => x.id === c.id)) protNodes.push({ id: c.id, role: "context", label: c.label });
  if (g.focus) {
    for (const id of g.focus.nodes) protNodes.push({ id, role: "evidence" });
    for (const [h, r, t] of g.focus.edges) {
      protNodes.push({ id: h, role: "evidence" }, { id: t, role: "evidence" });
      protEdges.push({ h, r, t, patch: { evidence: true, observed: true, evidenceSource: g.focus.source ?? "cluster" } });
    }
  }
  const newProt = [...new Set(protNodes.map((x) => x.id))].filter((id) => !nodes.has(id));
  const newProtEdges = protEdges.filter((x) => !edges.has(tripleKey(x.h, x.r, x.t)));
  if (nodes.size + newProt.length > cap.nodes || edges.size + newProtEdges.length > cap.edges) {
    conflict = {
      kind: "protected-overflow",
      missing: newProt,
      message: `The selected candidate or evidence needs ${newProt.length} more node(s) than the canvas can hold (${cap.nodes} nodes / ${cap.edges} edges). Open the focused evidence view, collapse an expansion or lower the observed cap. Nothing was drawn partially.`,
    };
  } else {
    for (const x of protNodes) {
      if (!nodes.has(x.id)) {
        const n = mk(x.id, x.role, { label: x.label ?? undefined });
        n.temporarilyShown = hidden.has(x.id);
        nodes.set(x.id, n);
      } else if (hidden.has(x.id)) nodes.get(x.id)!.temporarilyShown = true;
    }
    for (const x of protEdges) put(x.h, x.r, x.t, x.patch);
    if (g.focus) {
      // evidence highlight applies to observed nodes too (cluster members, path bridge)
      const src = g.focus.source ?? "cluster";
      for (const id of new Set([...g.focus.nodes, ...g.focus.edges.flatMap((e) => [e[0], e[2]])])) {
        const n = nodes.get(id);
        if (n) n.evidenceSource = src;
      }
    }
  }

  // 3) optional layers: candidate overlay (archived top-K), then session decisions. Skipped whole when they do not fit.
  let skipped = 0;
  const tryAdd = (ends: { id: string; role: GNode["role"]; label?: string | null }[], h: string, r: string, t: string, patch: Partial<GEdge>) => {
    if (ends.some((x) => hidden.has(x.id) && !nodes.has(x.id))) return false;
    const fresh = [...new Set(ends.map((x) => x.id))].filter((id) => !nodes.has(id));
    const k = tripleKey(h, r, t);
    if (nodes.size + fresh.length > cap.nodes || (!edges.has(k) && edges.size + 1 > cap.edges)) {
      skipped += 1;
      return false;
    }
    for (const x of ends) if (!nodes.has(x.id)) nodes.set(x.id, mk(x.id, x.role, { label: x.label ?? undefined }));
    put(h, r, t, patch);
    return true;
  };
  if (drawCandidates) {
    for (const r of g.overlay) {
      if (g.selected?.key === r.key) continue;
      if (g.mode === "refined" && reviewOf.get(r.key) !== "accepted") continue; // refined graph: observed ∪ accepted additions only
      tryAdd([{ id: r.head, role: "candidate-endpoint", label: r.labels.head }, { id: r.tail, role: "candidate-endpoint", label: r.labels.tail }], r.head, r.relation, r.tail, candPatch(r));
    }
  }
  if (g.session && (g.mode === "review" || g.mode === "refined")) {
    for (const a of g.session.overlay.added) {
      const [h, r, t] = a.triple;
      if (!nodes.has(h) && !nodes.has(t)) continue; // outside the current view: counted, not drawn
      tryAdd([{ id: h, role: "session-endpoint" }, { id: t, role: "session-endpoint" }], h, r, t, { kind: "added", review: a.via === "correction" ? "correction" : "accepted" });
    }
    if (g.mode === "review" && showDiscarded) {
      for (const a of [...g.session.overlay.rejected, ...g.session.overlay.uncertain]) {
        const [h, r, t] = a.triple;
        if (!nodes.has(h) || !nodes.has(t)) continue;
        const k = tripleKey(h, r, t);
        if (edges.get(k)?.observed) continue;
        put(h, r, t, { kind: reviewOf.get(k) === "uncertain" ? "uncertain" : "rejected", review: reviewOf.get(k) ?? "rejected" });
      }
    }
  }

  const nodeList = [...nodes.values()];
  const edgeList = [...edges.values()].filter((e) => nodes.has(e.source) && nodes.has(e.target));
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
    contextNodes: nodeList.filter((n) => n.role === "context").length,
    observedNodes: nodeList.filter((n) => n.role === "observed").length,
    candidateEndpointNodes: nodeList.filter((n) => n.role === "candidate-endpoint").length,
    evidenceNodes: nodeList.filter((n) => n.role === "evidence").length,
    sessionNodes: nodeList.filter((n) => n.role === "session-endpoint").length,
    totalNodes: nodeList.length,
    observedEdges: edgeList.filter((e) => e.observed && !e.candidateKey).length,
    candidateEdges: edgeList.filter((e) => e.candidateKey && e.kind !== "added" && e.kind !== "rejected" && !(e.kind === "uncertain" && e.review === "uncertain")).length,
    sessionEdges: edgeList.filter((e) => e.review && (e.kind === "added" || e.kind === "rejected" || e.kind === "uncertain")).length,
    evidenceEdges: edgeList.filter((e) => e.evidence).length,
    totalEdges: edgeList.length,
  };
  return {
    nodes: nodeList,
    edges: edgeList,
    counts,
    capped: { nodes: g.observed.capped.nodes, edges: g.observed.capped.edges + g.observed.capped.edgesByEndpoint, overlayRowsSkipped: skipped },
    conflict,
  };
}

/**
 * "Show only differences": which drawn elements differ between the two comparison panes. Original vs
 * refined: the session additions. OMNIA vs OMNIA+: method-only proposals (shared proposals and observed
 * context are dimmed). Visibility is never a scientific difference: counts come from the exact sets.
 */
export function diffHighlight(model: { nodes: GNode[]; edges: GEdge[] }, compare: "original-vs-refined" | "omnia-vs-plus"): { edges: Set<string>; nodes: Set<string> } {
  const edges = new Set<string>();
  for (const e of model.edges) {
    // a revealed (selected) list row is always highlighted, whatever its group
    if (e.selected || (compare === "original-vs-refined" ? e.kind === "added" : e.kind === "omnia" || e.kind === "omniaPlus")) edges.add(e.id);
  }
  const nodes = new Set<string>();
  for (const e of model.edges) if (edges.has(e.id)) nodes.add(e.source).add(e.target);
  return { edges, nodes };
}

// ------------------------------------------------------------------ stable layout
export type XY = { x: number; y: number };
const CELL = 200;
const COLLIDE = { x: 178, y: 58 }; // card width/height budget at zoom 1 (labels up to ~170 px)

/** Spatial grid over placed rectangles: collision checks touch 9 cells, not every node. */
class Grid {
  private cells = new Map<string, XY[]>();
  add(p: XY) {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
    const c = this.cells.get(k);
    if (c) c.push(p);
    else this.cells.set(k, [p]);
  }
  free(p: XY): boolean {
    const cx = Math.floor(p.x / CELL);
    const cy = Math.floor(p.y / CELL);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const q of this.cells.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.abs(q.x - p.x) < COLLIDE.x && Math.abs(q.y - p.y) < COLLIDE.y) return false;
    return true;
  }
}

/**
 * Positions for nodes without one. Existing (stored or dragged) positions never move. A fresh graph gets
 * seeds on a row; each new node goes to the first free slot on rings around a placed neighbour (its
 * expansion parent when known), starting from an angle derived from the connecting relation so that
 * neighbours reached through the same relation sit together. Attempts are bounded; the fallback is open
 * space to the right of the anchor.
 */
export function placeNodes(nodes: GNode[], edges: GEdge[], existing: Record<string, XY>, parentOf: Record<string, string> = {}): Record<string, XY> {
  const out: Record<string, XY> = {};
  const placed = (id: string) => out[id] ?? existing[id];
  const missing = nodes.filter((n) => !existing[n.id]);
  if (!missing.length) return out;
  const grid = new Grid();
  for (const n of nodes) if (existing[n.id]) grid.add(existing[n.id]);
  const set = (id: string, p: XY) => {
    out[id] = p;
    grid.add(p);
  };
  const anyPlaced = nodes.some((n) => existing[n.id]);
  if (!anyPlaced) {
    const seeds = missing.filter((n) => n.seed);
    seeds.forEach((s, i) => set(s.id, { x: i * 340, y: 0 }));
    if (!seeds.length) set(missing[0].id, { x: 0, y: 0 });
  }
  const nbr = new Map<string, { id: string; rel: string }[]>();
  for (const e of edges) {
    nbr.set(e.source, [...(nbr.get(e.source) ?? []), { id: e.target, rel: e.relation + ">" }]);
    nbr.set(e.target, [...(nbr.get(e.target) ?? []), { id: e.source, rel: e.relation + "<" }]);
  }
  const queue = [...missing].sort((a, b) => (a.hop ?? 9) - (b.hop ?? 9) || a.id.localeCompare(b.id));
  for (let round = 0; round < 3; round++) {
    for (const n of queue) {
      if (placed(n.id)) continue;
      const links = nbr.get(n.id) ?? [];
      const parent = parentOf[n.id] && placed(parentOf[n.id]) ? links.find((l) => l.id === parentOf[n.id]) ?? { id: parentOf[n.id], rel: "" } : links.find((l) => placed(l.id));
      if (!parent && round < 2) continue;
      const anchor = parent ? placed(parent.id)! : { x: 0, y: 0 };
      const base = parent ? 220 : 440;
      let slot: XY | null = null;
      for (let ring = 0; ring < 12 && !slot; ring++) {
        const r = base + ring * 110;
        const steps = 12 + ring * 8;
        const start = (hashCode(parent?.rel ?? n.id) % 360) / 360;
        for (let s = 0; s < steps; s++) {
          // alternate around the relation's sector: start, +1, -1, +2, -2, ...
          const j = s % 2 ? (s + 1) / 2 : -s / 2;
          const ang = 2 * Math.PI * (start + j / steps);
          const p = { x: Math.round(anchor.x + r * Math.cos(ang)), y: Math.round(anchor.y + r * 0.7 * Math.sin(ang)) };
          if (grid.free(p)) {
            slot = p;
            break;
          }
        }
      }
      // bounded fallback: scan open columns to the right of the anchor, still collision-checked
      for (let k = 0; k < 600 && !slot; k++) {
        const p = { x: anchor.x + 1500 + (k % 8) * 190, y: anchor.y + Math.floor(k / 8) * 64 };
        if (grid.free(p)) slot = p;
      }
      set(n.id, slot ?? { x: anchor.x + 3200, y: anchor.y + (hashCode(n.id) % 997) * 64 });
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
  counts: Record<string, number> | null;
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
