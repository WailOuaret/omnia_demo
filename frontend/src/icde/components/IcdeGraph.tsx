import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  applyNodeChanges,
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getViewportForBounds,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useInternalNode,
  useNodesInitialized,
  useReactFlow,
  useStore,
  type Edge,
  type EdgeProps,
  type InternalNode,
  type Node,
  type NodeChange,
  type NodeProps,
  type ReactFlowState,
} from "@xyflow/react";
import { create } from "zustand";
import { ApiError, archiveApi, isAbort } from "../archiveApi";
import { tripleKey, type ExpansionPage, type ExpansionPreview, type OverlayResponse } from "../archiveTypes";
import { COUNT_TEXT, DEFAULT_PAGE, HARD_EDGE_CAP, HARD_NODE_CAP, PAGE_SIZES } from "../graphConfig";

/** Lowest zoom an automatic fit may use: labels stay legible; the rest is reported as outside the view. */
const FIT_MIN_ZOOM = 0.35;
/** Margin of an automatic fit, as a share of the canvas size. */
const FIT_PADDING = 0.08;
/** A canvas resize within this time after a fit is part of the same layout change: the fit is redone. */
const FIT_SETTLE_MS = 700;
import {
  buildGraphModel,
  diffHighlight,
  display,
  fmtInt,
  loadedObserved,
  OBSERVED_LAYER_CAP,
  placeNodes,
  planPageAdd,
  selectObserved,
  unionTriples,
  type EdgeKind,
  type GEdge,
  type GNode,
  type GraphInput,
  type GraphMode,
  type XY,
} from "../selectors";
import { scopeKey, stageVisibleRows, useIcde } from "../store";
import { semanticView, structuralView } from "../visibility";
import { UI, VERDICT_LABEL } from "../copy";
import { useLayout } from "../layout";
import { Btn, Spinner } from "./ui";

// ------------------------------------------------------------------ visual tokens (colour is never the only cue: line style and text too)
export const EDGE_STYLE: Record<EdgeKind, { color: string; dash?: string; width: number; label: string; pattern: string }> = {
  observed: { color: "#94a3b8", width: 1.4, label: "Observed triple (original knowledge graph)", pattern: "solid grey" },
  candidate: { color: "#7c3aed", dash: "7 5", width: 2.2, label: "Candidate triple (recorded proposal, not a confirmed fact)", pattern: "dashed purple" },
  both: { color: "#2563eb", dash: "7 5", width: 2.1, label: "Candidate triple in the top-ranked results of OMNIA and OMNIA+", pattern: "dashed blue" },
  omniaPlus: { color: "#7c3aed", dash: "7 5", width: 2.1, label: "Candidate triple only in OMNIA+'s top-ranked results", pattern: "dashed purple" },
  omnia: { color: "#0d9488", dash: "7 5", width: 2.1, label: "Candidate triple only in OMNIA's top-ranked results", pattern: "dashed teal" },
  outside: { color: "#64748b", dash: "2 4", width: 1.6, label: "Stored candidate outside both top-ranked lists", pattern: "dotted grey" },
  retained: { color: "#22c55e", dash: "7 5", width: 2.1, label: "Structurally retained (d < τ)", pattern: "dashed green" },
  filteredOut: { color: "#ef4444", dash: "6 4", width: 2.0, label: "Structurally filtered out (d ≥ τ)", pattern: "dashed red" },
  plausible: { color: "#16a34a", dash: "7 5", width: 2.1, label: "Semantically plausible (recorded)", pattern: "dashed green" },
  implausible: { color: "#dc2626", dash: "6 4", width: 2.0, label: "Semantically implausible (recorded)", pattern: "dashed red" },
  added: { color: "#059669", width: 2.8, label: "Accepted: added to the refined knowledge graph", pattern: "solid green" },
  rejected: { color: "#c2546a", dash: "6 4", width: 2, label: "Rejected: not added", pattern: "dashed muted red" },
  uncertain: { color: "#d97706", dash: "6 4", width: 2, label: "Uncertain / insufficient evidence", pattern: "dashed orange" },
  evidence: { color: "#2563eb", width: 3, label: "Shared pattern: observed triples of the cluster", pattern: "solid blue" },
  ruleEvidence: { color: "#ea580c", width: 3, label: "Two-hop rule path: observed triples", pattern: "solid orange" },
};
/** Selected retained proposal: thicker dark-green dash (still a proposal until accepted). */
const SELECTED_RETAINED = { color: "#047857", width: 3.4, dash: "7 5" as const };
/** Selected filtered-out proposal: thicker dark-red dash. */
const SELECTED_FILTERED = { color: "#b91c1c", width: 3.4, dash: "6 4" as const };

/** Stroke of an edge as drawn (emphasis = selected, evidence, hovered or compared). */
function edgeStroke(kind: EdgeKind, emphasis: boolean): { color: string; width: number; dash?: string } {
  const st =
    kind === "retained" && emphasis
      ? { ...EDGE_STYLE.retained, ...SELECTED_RETAINED }
      : kind === "filteredOut" && emphasis
        ? { ...EDGE_STYLE.filteredOut, ...SELECTED_FILTERED }
        : kind === "plausible" && emphasis
          ? { ...EDGE_STYLE.plausible, color: "#047857", width: EDGE_STYLE.plausible.width + 1.2 }
          : kind === "implausible" && emphasis
            ? { ...EDGE_STYLE.implausible, color: "#991b1b", width: EDGE_STYLE.implausible.width + 1.2 }
            : EDGE_STYLE[kind];
  const dash = "dash" in st ? (st as { dash?: string }).dash : undefined;
  return { color: st.color, width: kind === "retained" && emphasis ? st.width : emphasis ? st.width + 1.4 : st.width, dash };
}

/** Arrowhead size: markers scale with the stroke width, so a thick emphasised edge would get an oversized head.
 * Emphasised heads are kept at most 1.5x the head of the same edge kind when not emphasised. */
function markerSize(kind: EdgeKind, emphasis: boolean): number {
  if (!emphasis) return 16;
  const base = EDGE_STYLE[kind].width;
  return Math.min(16, (16 * 1.5 * base) / edgeStroke(kind, true).width);
}
type LegendGroup = EdgeKind;

// ------------------------------------------------------------------ ui-only state shared by graph and inspector
export const useGraphUi = create<{ previewNode: string | null; menu: { node: string; x: number; y: number } | null; hiddenGroups: LegendGroup[]; hoverEdge: string | null }>(() => ({
  previewNode: null,
  menu: null,
  hiddenGroups: [],
  hoverEdge: null,
}));

/** endpoint: the node ends the selected candidate triple — still a proposal, or accepted/corrected in this session. */
type NodeData = {
  g: GNode;
  selectedNode: boolean;
  inSelection: boolean;
  dim: boolean;
  endpoint: false | "candidate" | "retained" | "filteredOut" | "plausible" | "implausible" | "accepted" | "rejected" | "uncertain";
};

const KgNode = memo(function KgNode({ data }: NodeProps) {
  const { g, selectedNode, inSelection, dim, endpoint } = data as NodeData;
  // Steps 2–4 assess the candidates already drawn: the +n expansion badges are offered in Candidate Generation
  // and in Graph Explorer only, so the assessment views stay uncluttered.
  const outsideAssessment = useIcde((s) => s.page !== "workspace" || s.stage === "generation");
  const explorer = useLayout((l) => l.expanded);
  const expandable = outsideAssessment || explorer;
  const name = display(g.id, g.label);
  const role = g.role;
  const context = role === "context";
  const style: CSSProperties = {
    background: g.seed
      ? "#0f172a"
      : g.evidenceSource === "rule"
        ? "#fff7ed"
        : g.evidenceSource === "cluster"
          ? "#eff6ff"
          : role === "observed"
            ? "#ffffff"
            : role === "evidence"
              ? "#eff6ff"
              : context
                ? "#f8fafc"
                : role === "session-endpoint"
                  ? "#ecfdf5"
                  : "#f5f3ff",
    color: g.seed ? "#ffffff" : context ? "#64748b" : "#0f172a",
    border: `${selectedNode || endpoint ? 2.5 : g.evidenceSource ? 2.2 : 1.4}px ${role === "observed" || role === "session-endpoint" || g.evidenceSource ? "solid" : "dashed"} ${
      selectedNode
        ? "#2563eb"
        : endpoint === "accepted" || role === "session-endpoint" || endpoint === "retained" || endpoint === "plausible"
          ? endpoint === "retained"
            ? SELECTED_RETAINED.color
            : "#059669"
          : endpoint === "rejected" || endpoint === "filteredOut" || endpoint === "implausible"
            ? EDGE_STYLE.filteredOut.color
            : endpoint === "uncertain"
              ? EDGE_STYLE.uncertain.color
              : endpoint
                ? "#7c3aed"
                : g.evidenceSource === "rule"
                  ? "#ea580c"
                  : g.evidenceSource === "cluster" || role === "evidence"
                    ? "#2563eb"
                    : g.seed
                    ? "#0f172a"
                    : "#94a3b8"
    }`,
    boxShadow:
      inSelection || endpoint === "retained" || endpoint === "plausible"
        ? "0 0 0 3px rgba(4,120,87,.35)"
        : selectedNode
          ? "0 0 0 3px rgba(37,99,235,.25)"
          : undefined,
    borderRadius: 10,
    padding: "5px 9px",
    fontSize: 13,
    fontWeight: 600,
    lineHeight: 1.2,
    maxWidth: 176,
    minWidth: 44,
    textAlign: "center",
    opacity: dim ? 0.2 : context ? 0.55 : 1,
    position: "relative",
    cursor: "pointer",
  };
  const kind = g.seed ? "selected entity" : role === "observed" ? "" : role === "candidate-endpoint" ? "endpoint of a candidate triple (outside the drawn neighbourhood)" : role === "session-endpoint" ? "endpoint of an accepted triple" : role === "evidence" ? "entity on the supporting path" : "context only";
  return (
    <div
      style={{ ...style, ...(g.retained ? { borderStyle: "dotted" } : {}), ...(g.temporarilyShown ? { outline: "2px dashed #0284c7", outlineOffset: 2 } : {}) }}
      title={`${name !== g.id ? `${name} — ${g.id}` : `${g.id} (label unavailable)`}${kind ? ` · ${kind}` : ""}${g.retained ? " · pinned, kept after its expansion was collapsed" : ""}${g.temporarilyShown ? " · hidden node shown temporarily for evidence" : ""}`}
      aria-label={`${name}${name === g.id ? " (label unavailable)" : `, id ${g.id}`}${kind ? `, ${kind}` : ""}${g.pinned ? ", pinned" : ""}${g.omitted ? `, ${g.omitted} incident triples not drawn` : ""}`}
    >
      <Handle type="target" position={Position.Top} style={{ opacity: 0, pointerEvents: "none" }} />
      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
      {g.pinned ? <span aria-hidden style={{ position: "absolute", top: -9, left: -7, fontSize: 11 }}>📌</span> : null}
      {(g.omitted ?? 0) > 0 && !context && expandable ? (
        <button
          type="button"
          className="nodrag"
          onClick={(e) => {
            e.stopPropagation();
            useGraphUi.setState({ previewNode: g.id });
          }}
          aria-label={`${g.omitted} connections of ${name} not drawn; expand neighbours`}
          title={`${g.omitted} connection(s) not drawn${g.unshownEntities !== null ? ` · ${g.unshownEntities} neighbour(s) not drawn` : ""} — click to choose which to add`}
          style={{ position: "absolute", top: -10, right: -10, background: "#f59e0b", color: "#451a03", borderRadius: 999, fontSize: 10, padding: "1px 6px", fontWeight: 700, border: "none", cursor: "pointer" }}
        >
          +{g.omitted}
        </button>
      ) : null}
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0, pointerEvents: "none" }} />
    </div>
  );
});

function center(n: ReturnType<typeof useInternalNode>) {
  if (!n) return null;
  const w = n.measured?.width ?? 90;
  const h = n.measured?.height ?? 30;
  return { x: n.internals.positionAbsolute.x + w / 2, y: n.internals.positionAbsolute.y + h / 2, w, h };
}
function border(self: { x: number; y: number; w: number; h: number }, o: { x: number; y: number }) {
  const dx = o.x - self.x;
  const dy = o.y - self.y;
  if (!dx && !dy) return { x: self.x, y: self.y };
  const s = Math.min(dx ? (self.w / 2 + 4) / Math.abs(dx) : Infinity, dy ? (self.h / 2 + 4) / Math.abs(dy) : Infinity);
  return { x: self.x + dx * s, y: self.y + dy * s };
}

/** avoid: a highlighted edge (selected candidate, supporting path, comparison difference) routed around nodes. */
type EdgeData = { g: GEdge; kind: EdgeKind; showLabel: boolean; dim: boolean; emphasis: boolean; avoid: boolean };

/** bow: signed offset of the curve's control point (0 = straight); at: position of the label along the edge (0..1). */
type EdgeRoute = { bow: number; at: number };
const STRAIGHT: EdgeRoute = { bow: 0, at: 0.5 };
const sameRoute = (x: EdgeRoute, y: EdgeRoute) => x.bow === y.bow && x.at === y.at;
/** Label positions tried along an edge, nearest to the middle first. */
const LABEL_STOPS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];

const edgeLabel = (g: GEdge) => `${g.review === "correction" ? "✎ corrected · " : ""}${display(g.relation, g.relationLabel)}`;
/** Approximate size of a rendered edge label (11.5 px semibold, optional 10.5 px note, at most 260 px wide). */
function labelSize(text: string, note: string | null): { w: number; h: number } {
  const w = Math.min(260, 14 + Math.max(text.length * 6.1, (note ?? "").length * 5.4));
  return { w, h: note ? 34 : 19 };
}
function quadAt(a: { x: number; y: number }, c: { x: number; y: number }, b: { x: number; y: number }, t: number) {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * t * u * c.x + t * t * b.x, y: u * u * a.y + 2 * t * u * c.y + t * t * b.y };
}

/**
 * Route of a highlighted edge: it bows around the drawn nodes its straight line would cross, and its label
 * slides along it to the first spot that covers no node. Without this, a supporting path whose second hop
 * passes behind the focus node reads as a direct edge from that node, with its label hidden. Faded context
 * nodes are background and are ignored. Node positions never change; only the curve and the label do.
 */
function routeEdge(lookup: Map<string, InternalNode>, source: string, target: string, lw: number, lh: number): EdgeRoute {
  const s = center(lookup.get(source));
  const t = center(lookup.get(target));
  if (!s || !t || source === target) return STRAIGHT;
  const a = border(s, t);
  const b = border(t, s);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 40) return STRAIGHT;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const nx = -uy;
  const ny = ux;
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  let plus = 0; // control offset needed when bowing towards +normal
  let minus = 0; // ... towards -normal
  let blocked = false;
  for (const [id, n] of lookup) {
    if (n.hidden || (n.data as NodeData | undefined)?.dim) continue;
    const c = center(n)!;
    boxes.push(c);
    if (id === source || id === target) continue;
    const along = (c.x - a.x) * ux + (c.y - a.y) * uy;
    if (along <= 0 || along >= len) continue;
    const d = (c.x - a.x) * nx + (c.y - a.y) * ny; // signed distance of the node centre from the line
    const extent = Math.abs(nx) * (c.w / 2 + 12) + Math.abs(ny) * (c.h / 2 + 12); // half-size across the line, with a margin
    if (Math.abs(d) >= extent) continue;
    blocked = true;
    const u = Math.min(0.85, Math.max(0.15, along / len));
    const k = 2 * u * (1 - u); // deviation of a quadratic curve at u, per unit of control offset
    plus = Math.max(plus, (extent + d) / k);
    minus = Math.max(minus, (extent - d) / k);
  }
  const cap = 0.9 * len;
  const bow = !blocked ? 0 : plus <= minus ? Math.min(plus, cap) : -Math.min(minus, cap);
  if (!lw) return bow ? { bow, at: 0.5 } : STRAIGHT;
  // the first stop whose label covers no node; if every stop covers one, the stop that covers the least
  const ctrl = { x: (a.x + b.x) / 2 + nx * bow, y: (a.y + b.y) / 2 + ny * bow };
  let best = { at: 0.5, covered: Infinity };
  for (const at of LABEL_STOPS) {
    const p = quadAt(a, ctrl, b, at);
    let covered = 0;
    for (const r of boxes) {
      const ox = lw / 2 + r.w / 2 + 2 - Math.abs(p.x - r.x);
      const oy = lh / 2 + r.h / 2 + 2 - Math.abs(p.y - r.y);
      if (ox > 0 && oy > 0) covered += ox * oy;
    }
    if (!covered) return { bow, at };
    if (covered < best.covered) best = { at, covered };
  }
  return { bow, at: best.at };
}

const KgEdge = memo(function KgEdge({ id, source, target, markerEnd, data }: EdgeProps) {
  const ed = data as EdgeData | undefined;
  const avoid = Boolean(ed?.avoid);
  const box = ed && avoid && ed.showLabel && !ed.dim ? labelSize(edgeLabel(ed.g), ed.emphasis ? ed.g.note ?? null : null) : null;
  const lw = box?.w ?? 0;
  const lh = box?.h ?? 0;
  const route = useStore(useCallback((st: ReactFlowState) => (avoid ? routeEdge(st.nodeLookup, source, target, lw, lh) : STRAIGHT), [avoid, source, target, lw, lh]), sameRoute);
  const s = center(useInternalNode(source));
  const t = center(useInternalNode(target));
  if (!s || !t) return null;
  const { g, kind, showLabel, dim, emphasis } = data as EdgeData;
  const st = edgeStroke(kind, Boolean(emphasis));
  let path: string;
  let lx: number;
  let ly: number;
  if (g.selfLoop) {
    const k = 1 + g.parallelIndex * 0.45;
    const x = s.x;
    const y = s.y - s.h / 2;
    path = `M ${x - 10},${y} C ${x - 55 * k},${y - 75 * k} ${x + 55 * k},${y - 75 * k} ${x + 10},${y}`;
    lx = x;
    ly = y - 58 * k;
  } else {
    const a = border(s, t);
    const b = border(t, s);
    // offsets are relative to the sorted pair, so reverse-direction edges land on opposite sides
    const flip = source > target ? -1 : 1;
    const off = (g.parallelIndex - (g.parallelCount - 1) / 2) * flip;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / len) * flip;
    const ny = ((b.x - a.x) / len) * flip;
    if (off) {
      // parallel edges keep their fixed spacing and a middle label
      const cx = mx + nx * off * 34;
      const cy = my + ny * off * 34;
      path = `M ${a.x},${a.y} Q ${cx},${cy} ${b.x},${b.y}`;
      lx = (mx + cx) / 2;
      ly = (my + cy) / 2;
    } else {
      // a single edge follows its route (straight unless highlighted and blocked); routeEdge measures along the
      // unflipped normal of the source→target line
      const ctrl = { x: mx + (-(b.y - a.y) / len) * route.bow, y: my + ((b.x - a.x) / len) * route.bow };
      path = route.bow ? `M ${a.x},${a.y} Q ${ctrl.x},${ctrl.y} ${b.x},${b.y}` : `M ${a.x},${a.y} L ${b.x},${b.y}`;
      const p = quadAt(a, ctrl, b, route.at);
      lx = p.x;
      ly = p.y;
    }
  }
  const label = edgeLabel(g);
  const note = emphasis ? g.note : null;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{
          stroke: st.color,
          strokeWidth: st.width,
          strokeDasharray: st.dash,
          opacity: dim ? 0.1 : kind === "observed" ? 0.75 : 1,
        }}
      />
      {showLabel && !dim ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute", transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, background: "#fff", border: `1px solid ${st.color}`, color: "#0f172a",
              borderRadius: 5, padding: "1px 6px", fontSize: 11.5, fontWeight: 600, pointerEvents: "none", maxWidth: 260, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textAlign: "center",
            }}
          >
            {label}
            {note ? <div style={{ fontSize: 10.5, fontWeight: 500, color: "#475569", overflow: "hidden", textOverflow: "ellipsis" }}>{note}</div> : null}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});

const nodeTypes = { kg: KgNode };
const edgeTypes = { kg: KgEdge };

/** Canonical cap-selected observed subgraph (same selector as the "Visible neighbourhood" region). */
export function useObservedSelection() {
  const nb = useIcde((s) => s.nb.value);
  const branches = useIcde((s) => s.branches);
  const retained = useIcde((s) => s.retained);
  const hidden = useIcde((s) => s.hidden);
  const pinned = useIcde((s) => s.pinned);
  const seeds = useIcde((s) => s.seeds);
  return useMemo(
    () => selectObserved(loadedObserved(nb, branches, retained), { hidden: new Set(hidden), protectedIds: new Set([...pinned, ...seeds.map((x) => x.id)]) }),
    [nb, branches, retained, hidden, pinned, seeds],
  );
}

export type PaneSpec = {
  /** Which method's archived overlay rows to draw ("all" = the union chosen by the method switch). */
  variant: "all" | "A0" | "V1";
  mode?: GraphMode;
  includeSelected?: boolean;
  includeFocus?: boolean;
  reveal?: GraphInput["reveal"];
  context?: GraphInput["context"];
  /** Overlay to draw instead of the workspace overlay (the summary loads its own compare overlay). */
  overlay?: OverlayResponse | null;
  /** Draw the recorded proposals only, without this session's review layer (OMNIA vs OMNIA+ comparison). */
  noSession?: boolean;
  /** Draw the region's proposals (false: only the selected candidate, e.g. while it is assessed). */
  proposals?: boolean;
  /** Prefer the stage/list partition over the archived top-K overlay (workspace stages). */
  syncList?: boolean;
  uniform?: boolean;
  showDiscarded?: boolean;
  annotation?: string | null;
  stage?: GraphInput["stage"];
};
export type GraphModel = ReturnType<typeof buildGraphModel>;

/** The graph model for one pane, shared by the canvas, the counts line, the legend and the inspector. */
export function useGraphModel(spec: PaneSpec | "all" | "A0" | "V1" = "all"): GraphModel {
  const p: PaneSpec = typeof spec === "string" ? { variant: spec } : spec;
  const s = useIcde();
  const sel = useObservedSelection();
  const ov = p.overlay !== undefined ? p.overlay : s.overlay.value;
  const withProposals = p.proposals !== false;
  const listRows = useMemo(() => (p.syncList ? stageVisibleRows(s) : []), [p.syncList, s.cand.value, s.filters, s.session, s.stage, s.listPartition]);
  // Workspace stages: draw every listed candidate (within canvas caps). Summary panes keep the archived top-K overlay.
  const overlay = useMemo(() => {
    if (!withProposals) return [];
    if (p.syncList && (listRows.length > 0 || s.cand.state === "ready" || s.cand.state === "empty")) {
      return listRows;
    }
    const rows = ov?.rows ?? [];
    if (p.variant === "all") return rows;
    const ranks = new Set(ov?.per_arm[p.variant]?.ranks ?? []);
    return rows.filter((r) => r.arms[p.variant as "A0" | "V1"]?.in_topB && ranks.has(r.arms[p.variant as "A0" | "V1"]!.topB_rank ?? -1));
  }, [ov, p.variant, withProposals, p.syncList, listRows, s.cand.state]);
  const selected = s.selectedKey && p.includeSelected !== false ? s.rowsByKey[s.selectedKey] ?? null : null;
  const labels = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const n of sel.nodes) m[n.id] = n.label;
    for (const r of overlay) {
      m[r.head] = m[r.head] ?? r.labels.head;
      m[r.tail] = m[r.tail] ?? r.labels.tail;
    }
    if (selected) {
      m[selected.head] = m[selected.head] ?? selected.labels.head;
      m[selected.tail] = m[selected.tail] ?? selected.labels.tail;
    }
    Object.entries(s.detail.value?.entity_labels ?? {}).forEach(([k, v]) => (m[k] = m[k] ?? v));
    for (const c of p.context ?? []) m[c.id] = m[c.id] ?? c.label;
    return m;
  }, [sel, overlay, selected, s.detail.value, p.context]);
  const relLabels = useMemo(() => ({ ...(s.detail.value?.relation_labels ?? {}) }), [s.detail.value]);
  const selForVariant = selected && (p.variant === "all" || selected.arms[p.variant]?.in_topB) ? selected : null;
  const counts = s.nodeCounts.value?.counts ?? null;
  const focus = p.includeFocus === false ? null : s.focus;
  const mode = p.mode ?? s.graphMode;
  const session = p.noSession ? null : s.session;
  const stage = p.stage ?? s.stage;
  return useMemo(
    () =>
      buildGraphModel({
        observed: sel,
        hidden: new Set(s.hidden),
        pinned: new Set(s.pinned),
        retained: new Set(s.retained.map((n) => n.id)),
        overlay,
        selected: selForVariant,
        mode,
        session,
        focus: focus ? { edges: focus.edges, nodes: focus.nodes, source: focus.source } : null,
        labels,
        relationLabels: relLabels,
        totalCap: { nodes: HARD_NODE_CAP, edges: HARD_EDGE_CAP },
        nodeCounts: counts,
        reveal: p.reveal ?? null,
        context: p.context,
        uniform: p.uniform,
        showDiscarded: p.showDiscarded,
        annotation: p.annotation ?? null,
        stage,
      }),
    [sel, s.hidden, s.pinned, s.retained, overlay, selForVariant, mode, session, focus, labels, relLabels, counts, p.reveal, p.context, p.uniform, p.showDiscarded, p.annotation, stage],
  );
}

/**
 * What the workspace canvas draws is the result of the current stage (no global layer buttons):
 * Candidate Generation — observed graph + dashed proposals for the active list filter;
 * Structural / Semantic — all filtered proposals with stage colours; selection highlights without hiding others;
 * Interactive Validation — proposals until accepted (solid green only after an explicit accept).
 */
export function useWorkspaceSpec(): PaneSpec {
  const stage = useIcde((s) => s.stage);
  const fresh = useIcde((s) => s.committed !== null && !s.scopeDirty() && s.cand.state === "ready");
  const method = useIcde((s) => s.method);
  const reviewOverlay = useIcde((s) => s.reviewOverlay);
  const assess = useIcde((s) => s.assess);
  const listPartition = useIcde((s) => s.listPartition);
  const detail = useIcde((s) => (s.selectedKey && s.detail.key === s.selectedKey ? s.detail.value : null));
  const annotation = useMemo(() => {
    if (!detail) return null;
    if (stage === "structural" && assess.structural === "available") {
      const v = structuralView(detail.structural);
      return v.kind === "available" ? `TransE distance ${v.distance.toFixed(3)}${v.threshold !== null ? ` · threshold ${v.threshold.toFixed(3)}` : ""}` : null;
    }
    if (stage === "semantic" && assess.semantic === "available") {
      const v = semanticView(detail.semantic);
      return v.kind === "available" && v.verdict ? `Recorded verdict: ${VERDICT_LABEL[v.verdict as keyof typeof VERDICT_LABEL] ?? v.verdict}` : null;
    }
    return null;
  }, [detail, stage, assess]);
  return useMemo<PaneSpec>(() => {
    const uniform = method !== "compare";
    if (stage === "generation") {
      return fresh
        ? { variant: "all", mode: "candidates", uniform, syncList: true, proposals: true, stage: "generation" }
        : { variant: "all", mode: "before", uniform, stage: "generation" };
    }
    if (stage === "refinement") {
      return {
        variant: "all",
        mode: "review",
        proposals: true,
        syncList: true,
        uniform: true,
        showDiscarded: reviewOverlay,
        includeFocus: false,
        stage: "refinement",
      };
    }
    return {
      variant: "all",
      mode: "candidates",
      proposals: true,
      syncList: true,
      uniform: true,
      includeFocus: false,
      annotation,
      stage,
    };
  }, [stage, fresh, method, reviewOverlay, annotation, listPartition]);
}

function kindOf(e: GEdge): EdgeKind {
  if (e.evidence && !e.candidateKey) return e.evidenceSource === "rule" ? "ruleEvidence" : "evidence";
  return e.kind;
}

/**
 * One placement for every pane that shows the same graph: new nodes get a free slot next to their
 * expansion parent; existing (stored or dragged) positions never move. Both comparison panes read the same
 * registry, so an entity sits at the same coordinates in each.
 */
function usePlacement(models: GraphModel[], save: boolean) {
  const positions = useIcde((s) => s.positions);
  const branches = useIcde((s) => s.branches);
  const parentOf = useMemo(() => {
    const m: Record<string, string> = {};
    for (const b of branches) for (const id of Object.keys(b.nodesById)) if (id !== b.owner && !(id in m)) m[id] = b.owner;
    return m;
  }, [branches]);
  const union = useMemo(() => {
    const nodes = new Map<string, GNode>();
    const edges = new Map<string, GEdge>();
    for (const m of models) {
      for (const n of m.nodes) if (!nodes.has(n.id)) nodes.set(n.id, n);
      for (const e of m.edges) if (!edges.has(e.id)) edges.set(e.id, e);
    }
    return { nodes: [...nodes.values()], edges: [...edges.values()] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, models);
  const placed = useMemo(() => placeNodes(union.nodes, union.edges, positions, parentOf), [union, positions, parentOf]);
  useEffect(() => {
    if (save && Object.keys(placed).length) useIcde.getState().savePositions(placed);
  }, [placed, save]);
  return placed;
}

type Camera = { x: number; y: number; zoom: number };
type CanvasProps = {
  model: GraphModel;
  placed: Record<string, XY>;
  /** The workspace canvas: menus, keyboard actions, exact counts, expansion. Comparison panes are read-only views. */
  primary: boolean;
  title?: string;
  testId: string;
  viewport: Camera | null;
  setViewport: (v: Camera) => void;
  /**
   * all: an explicit request to see every node (lower zoom bound than the automatic fit of a new region).
   * initial: the nodes a canvas without a stored camera frames first (default: every node).
   */
  fit: { request: number; target: string[] | null; all?: boolean; initial?: string[] | null };
  ownsCamera: boolean;
  diff?: { edges: Set<string>; nodes: Set<string> } | null;
  onEdgePick?: (e: GEdge) => void;
};

function Canvas({ model, placed, primary, title, testId, viewport, setViewport, fit, ownsCamera, diff, onEdgePick }: CanvasProps) {
  const s = useIcde();
  const ui = useGraphUi();
  const rf = useReactFlow();
  const initialized = useNodesInitialized();
  const wrap = useRef<HTMLDivElement>(null);
  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  const lastFit = useRef<string>("");
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // exact unshown counts for every drawn observed node, fetched once per graph revision (never per drag)
  const obs = useObservedSelection();
  const revision = useMemo(
    () => JSON.stringify([s.datasetVersion, s.direction, s.observedRelations, obs.nodes.map((n) => n.id).sort(), obs.edges.map((e) => tripleKey(e.source, e.relation, e.target)).sort()]),
    [obs, s.datasetVersion, s.direction, s.observedRelations],
  );
  useEffect(() => {
    if (!primary || !obs.nodes.length) return;
    const t = window.setTimeout(() => void useIcde.getState().loadNodeCounts(revision, obs.nodes.map((n) => n.id), obs.edges.map((e) => [e.source, e.relation, e.target] as [string, string, string])), 250);
    return () => window.clearTimeout(t);
  }, [primary, revision, obs]);

  const focusIds = useMemo(() => new Set(s.focus?.nodes ?? []), [s.focus]);
  const sel = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const selKind = sel ? model.edges.find((e) => e.id === sel.key)?.kind : undefined;
  useEffect(() => {
    setRfNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]));
      return model.nodes.map((g) => {
        const p = byId.get(g.id);
        const pos = p?.dragging ? p.position : s.positions[g.id] ?? placed[g.id] ?? p?.position ?? { x: 0, y: 0 };
        const endpoint: NodeData["endpoint"] =
          primary && sel && (sel.head === g.id || sel.tail === g.id)
            ? selKind === "added"
              ? "accepted"
              : selKind === "rejected"
                ? "rejected"
                : selKind === "uncertain"
                  ? "uncertain"
                  : selKind === "retained" || selKind === "filteredOut" || selKind === "plausible" || selKind === "implausible"
                    ? selKind
                    : "candidate"
            : false;
        const dim = (primary && Boolean(s.focus) && !focusIds.has(g.id) && !endpoint) || Boolean(diff && !diff.nodes.has(g.id));
        return {
          id: g.id, type: "kg", position: pos, measured: p?.measured, selected: primary && s.selection.includes(g.id), draggable: true, connectable: false, deletable: false,
          data: { g, selectedNode: primary && s.selectedNode === g.id, inSelection: primary && s.selection.includes(g.id), dim, endpoint } satisfies NodeData,
        } as Node;
      });
    });
  }, [model.nodes, s.positions, placed, s.selection, s.selectedNode, s.focus, focusIds, sel, selKind, primary, diff]);

  const edges: Edge[] = useMemo(
    () =>
      model.edges
        .filter((e) => !ui.hiddenGroups.includes(kindOf(e)) || e.selected || e.evidence)
        .map((e) => {
          const kind = kindOf(e);
          const emphasis = e.selected || e.evidence || ui.hoverEdge === e.id || Boolean(diff?.edges.has(e.id));
          const dim = (primary && Boolean(s.focus) && !e.evidence && !e.selected) || Boolean(diff && !diff.edges.has(e.id));
          return {
            id: e.id, source: e.source, target: e.target, type: "kg", selectable: true, deletable: false, className: `icde-edge-${kind}`,
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: edgeStroke(kind, emphasis).color,
              width: markerSize(kind, emphasis),
              height: markerSize(kind, emphasis),
            },
            // proposals, decisions, evidence and compared edges bend around the nodes they would cross (observed edges stay straight)
            data: { g: e, kind, showLabel: s.labelsOn || emphasis, dim, emphasis, avoid: !dim && (kind !== "observed" || e.selected || e.evidence || Boolean(diff?.edges.has(e.id))) } satisfies EdgeData,
          } as Edge;
        }),
    [model.edges, ui.hiddenGroups, ui.hoverEdge, s.labelsOn, s.focus, diff, primary],
  );

  // Fit only on the first graph of a view, a replaced region or the Fit graph button — never on selection,
  // stage, method, review or Graph Explorer changes. A requested fit waits until the canvas holds exactly the
  // new model's nodes and every node is measured (fitting earlier frames the previous graph).
  const pending = useRef<{ target: string[] | null; all: boolean } | null>(null);
  const served = useRef<number | null>(null);
  // the explored region whose candidate triples are drawn and listed (both archive answers in), and the last one framed
  const regionKey = primary && ownsCamera && s.committed && s.overlay.state === "ready" && s.cand.state !== "loading" && s.cand.state !== "idle" ? scopeKey(s.committed) : null;
  const regionFramed = useRef<string | null>(null);
  useEffect(() => {
    if (!ownsCamera) return;
    if (served.current === null) {
      served.current = fit.request;
      if (viewport === null) {
        pending.current = { target: fit.initial ?? null, all: false }; // a remounted canvas keeps its stored camera
        wrap.current?.setAttribute("data-camera", "fitting");
      }
      return;
    }
    if (fit.request !== served.current) {
      served.current = fit.request;
      pending.current = { target: fit.target, all: Boolean(fit.all) };
      wrap.current?.setAttribute("data-camera", "fitting");
    }
  }, [ownsCamera, fit.request, fit.target, fit.all, viewport]);
  // Frame the graph (or the requested nodes): one node is centred at 100 %, several are fitted.
  const nodesRef = useRef(rfNodes);
  nodesRef.current = rfNodes;
  const fitRun = useRef<{ at: number; p: { target: string[] | null; all: boolean } } | null>(null);
  // Who placed the camera last: viewport changes outside an automatic framing are the user's (drag, wheel, zoom
  // buttons, minimap); framing chosen nodes (Center on entity, supporting path) is the user's choice as well.
  const autoUntil = useRef(0);
  const userMoved = useRef(false);
  // data-camera on the canvas: "fitting" from a fit request until the framing has settled, then "settled"
  const settleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);
  const frameNow = useCallback(
    (p: { target: string[] | null; all: boolean }, duration: number) => {
      const nodes = nodesRef.current;
      const ids = new Set(nodes.map((n) => n.id));
      const wanted = p.target?.filter((id) => ids.has(id)) ?? [];
      const frame = wanted.length ? nodes.filter((n) => wanted.includes(n.id)) : nodes;
      if (!frame.length) return;
      fitRun.current = { at: performance.now(), p };
      autoUntil.current = performance.now() + duration + 300;
      userMoved.current = wanted.length > 0;
      wrap.current?.setAttribute("data-camera", "fitting");
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => wrap.current?.setAttribute("data-camera", "settled"), FIT_SETTLE_MS);
      if (frame.length === 1) {
        const n = frame[0];
        void rf.setCenter(n.position.x + (n.measured?.width ?? 0) / 2, n.position.y + (n.measured?.height ?? 0) / 2, { zoom: 1, duration });
      } else {
        // a narrow margin (room for the +n badges and bent edges): on a projector, label size beats empty space
        void rf.fitView({ padding: FIT_PADDING, minZoom: p.all ? 0.15 : FIT_MIN_ZOOM, maxZoom: 1.1, duration, ...(wanted.length ? { nodes: wanted.map((id) => ({ id })) } : {}) });
      }
    },
    [rf],
  );
  // An automatic camera correction to a computed viewport (same bookkeeping as a framing; not a user move).
  const panNow = useCallback(
    (vp: Camera, duration: number) => {
      fitRun.current = null; // a resize right after keeps this camera instead of repeating an earlier fit
      autoUntil.current = performance.now() + duration + 300;
      wrap.current?.setAttribute("data-camera", "fitting");
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => wrap.current?.setAttribute("data-camera", "settled"), FIT_SETTLE_MS);
      void rf.setViewport(vp, { duration });
    },
    [rf],
  );
  useEffect(() => {
    const p = pending.current;
    const el = wrap.current;
    if (!ownsCamera || !p || !rfNodes.length || !el || !el.clientWidth || !el.clientHeight) return;
    const ids = new Set(model.nodes.map((n) => n.id));
    if (rfNodes.length !== ids.size || rfNodes.some((n) => !ids.has(n.id))) return; // still the previous graph
    if (rfNodes.some((n) => !n.measured?.width || !n.measured?.height)) return; // sizes not measured yet
    const off = (n: Node) => {
      const w = s.positions[n.id] ?? placed[n.id];
      return Boolean(w && !n.dragging && (Math.abs(w.x - n.position.x) > 0.5 || Math.abs(w.y - n.position.y) > 0.5));
    };
    if (rfNodes.some(off)) return; // positions of a relayout not applied yet
    pending.current = null;
    if (regionKey) regionFramed.current = regionKey; // the candidate triples already drawn are part of this framing
    frameNow(p, reduced ? 0 : 200);
  }, [ownsCamera, rfNodes, model.nodes, fit.request, reduced, s.positions, placed, frameNow, regionKey]);

  // Keep the same graph point at the centre when the canvas is resized (Graph Explorer, panels, window); zoom is
  // unchanged. A resize that lands right after a fit (the layout around a new graph settling) re-frames instead,
  // because moving the camera there would interrupt the fit and leave the new graph off-centre.
  const vpRef = useRef(viewport);
  vpRef.current = viewport;
  useEffect(() => {
    const el = wrap.current;
    if (!el || !ownsCamera || typeof ResizeObserver === "undefined") return;
    let prev: { w: number; h: number } | null = null;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r || !r.width || !r.height) return;
      const last = prev;
      prev = { w: r.width, h: r.height };
      if (!last || (last.w === r.width && last.h === r.height) || !vpRef.current) return; // before the first fit there is no camera to keep
      const recent = fitRun.current;
      if (recent && performance.now() - recent.at < FIT_SETTLE_MS) {
        window.requestAnimationFrame(() => frameNow(recent.p, 0)); // after React Flow has read the new size
        return;
      }
      const vp = rf.getViewport();
      setViewport({ x: vp.x + (r.width - last.w) / 2, y: vp.y + (r.height - last.h) / 2, zoom: vp.zoom });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ownsCamera, rf, setViewport, frameNow]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((nds) => applyNodeChanges(changes.filter((c) => c.type === "position" || c.type === "dimensions" || c.type === "select"), nds));
  }, []);

  const outside = useMemo(() => {
    const vp = viewport;
    const el = wrap.current;
    if (!vp || !el) return 0;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return 0;
    // a node counts as outside when its centre is not on the canvas (measured size, not its top-left corner)
    return rfNodes.filter((n) => {
      const x = (n.position.x + (n.measured?.width ?? 0) / 2) * vp.zoom + vp.x;
      const y = (n.position.y + (n.measured?.height ?? 0) / 2) * vp.zoom + vp.y;
      return x < 0 || y < 0 || x > w || y > h;
    }).length;
  }, [rfNodes, viewport]);

  // The first framing of a region includes its candidate triples. They arrive after the observed graph was framed
  // (and the candidate list below the graph makes the canvas shorter). When nodes of a newly explored region are cut
  // off by the canvas edge and nobody has moved the camera since that framing, the camera is corrected once: the
  // whole region is framed again if its labels keep about the same size (85 %); otherwise, if a selected entity or an
  // endpoint of a drawn candidate triple is cut off, the zoom is kept and the view moves just enough to show those
  // nodes. Observed context alone keeps the resize rule (same centre, same zoom). Never on selection, stage, filter,
  // expansion or review changes.
  const keyNodes = useMemo(
    () => new Set([...s.seeds.map((x) => x.id), ...(s.overlay.value?.rows ?? []).flatMap((r) => [r.head, r.tail])]),
    [s.seeds, s.overlay.value],
  );
  const [recheck, setRecheck] = useState(0);
  const regionSeen = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!regionKey || regionFramed.current === regionKey || pending.current || !el || !viewport) return;
    const ids = new Set(model.nodes.map((n) => n.id));
    if (rfNodes.length !== ids.size || rfNodes.some((n) => !ids.has(n.id) || !n.measured?.width || !n.measured?.height)) return; // not drawn yet
    if (regionSeen.current?.key !== regionKey) regionSeen.current = { key: regionKey, at: performance.now() };
    // judge the view once a running framing has ended and the canvas has taken its new size
    const wait = Math.max(autoUntil.current, regionSeen.current.at + 80) - performance.now();
    if (wait > 0) {
      const t = window.setTimeout(() => setRecheck((n) => n + 1), wait + 20);
      return () => window.clearTimeout(t);
    }
    regionFramed.current = regionKey;
    const key = rfNodes.filter((n) => keyNodes.has(n.id));
    if (userMoved.current || !key.length) return;
    const { x, y, zoom } = viewport;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const box = (ns: Node[]) => ({
      x0: Math.min(...ns.map((n) => n.position.x)),
      y0: Math.min(...ns.map((n) => n.position.y - 10)), // the +n badge sits above the node
      x1: Math.max(...ns.map((n) => n.position.x + (n.measured?.width ?? 0))),
      y1: Math.max(...ns.map((n) => n.position.y + (n.measured?.height ?? 0))),
    });
    const inView = (b: ReturnType<typeof box>) => b.x0 * zoom + x >= 0 && b.y0 * zoom + y >= 0 && b.x1 * zoom + x <= w && b.y1 * zoom + y <= h;
    const a = box(rfNodes);
    if (inView(a)) return; // every node is in view
    const duration = reduced ? 0 : 200;
    const all = Boolean(fitRun.current?.p.all);
    const whole = getViewportForBounds({ x: a.x0, y: a.y0, width: a.x1 - a.x0, height: a.y1 - a.y0 }, w, h, all ? 0.15 : FIT_MIN_ZOOM, 1.1, FIT_PADDING);
    if (whole.zoom >= zoom * 0.85) {
      frameNow({ target: null, all }, duration); // the whole region still reads at about the same size
      return;
    }
    const k = box(key);
    if (inView(k)) return; // only observed context is cut off: the resize rule stands
    // the whole region would shrink the labels: keep the zoom and move just enough to bring the key nodes in
    const m = 8;
    if ((k.x1 - k.x0) * zoom <= w - 2 * m && (k.y1 - k.y0) * zoom <= h - 2 * m) {
      const shift = (lo: number, hi: number, size: number) => (lo < m ? m - lo : hi > size - m ? size - m - hi : 0);
      panNow({ x: x + shift(k.x0 * zoom + x, k.x1 * zoom + x, w), y: y + shift(k.y0 * zoom + y, k.y1 * zoom + y, h), zoom }, duration);
    } else frameNow({ target: key.map((n) => n.id), all: false }, duration);
  }, [regionKey, rfNodes, model.nodes, viewport, frameNow, panNow, reduced, recheck, keyNodes]);

  return (
    <div
      ref={wrap}
      className="relative h-full min-h-0 w-full"
      data-testid={testId}
      data-camera="settled"
      onKeyDown={(e) => {
        // keyboard alternative to click / right-click on a focused node (Tab moves between nodes)
        const el = (e.target as HTMLElement).closest?.(".react-flow__node") as HTMLElement | null;
        const id = el?.getAttribute("data-id");
        if (!el || !id || !primary) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          s.selectNode(id);
        } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          const r = wrap.current?.getBoundingClientRect();
          const b = el.getBoundingClientRect();
          s.selectNode(id);
          useGraphUi.setState({ menu: { node: id, x: b.left - (r?.left ?? 0) + b.width / 2, y: b.bottom - (r?.top ?? 0) + 4 } });
        }
      }}
    >
      {title ? <div className="pointer-events-none absolute left-2 top-2 z-10 rounded-md bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-700 shadow-sm">{title}</div> : null}
      <ReactFlow
        nodes={rfNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        viewport={viewport ?? { x: 0, y: 0, zoom: 1 }}
        onViewportChange={(v) => {
          if (performance.now() > autoUntil.current) userMoved.current = true;
          setViewport(v);
        }}
        onNodeDragStop={(_, __, nodes) => s.savePositions(Object.fromEntries(nodes.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])))}
        onNodeClick={(_, n) => {
          if (!primary) return;
          s.selectNode(n.id);
          useGraphUi.setState({ menu: null });
        }}
        onNodeDoubleClick={(e, n) => {
          if (!primary) return;
          const r = wrap.current?.getBoundingClientRect();
          useGraphUi.setState({ menu: { node: n.id, x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) } });
        }}
        onNodeContextMenu={(e, n) => {
          if (!primary) return;
          e.preventDefault();
          const r = wrap.current?.getBoundingClientRect();
          s.selectNode(n.id);
          useGraphUi.setState({ menu: { node: n.id, x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) } });
        }}
        onSelectionChange={({ nodes }) => {
          if (!primary) return;
          const ids = nodes.map((n) => n.id).sort();
          if (JSON.stringify(ids) !== JSON.stringify([...s.selection].sort())) s.setSelection(ids);
        }}
        onEdgeClick={(_, e) => {
          const g = (e.data as EdgeData).g;
          if (onEdgePick) return onEdgePick(g);
          s.selectEdge(g.id);
          if (g.candidateKey && s.stage === "generation" && g.candidateKey !== s.selectedKey) void s.selectCandidate(g.candidateKey, "generation");
        }}
        onEdgeMouseEnter={(_, e) => useGraphUi.setState({ hoverEdge: e.id })}
        onEdgeMouseLeave={() => useGraphUi.setState({ hoverEdge: null })}
        onPaneClick={() => useGraphUi.setState({ menu: null })}
        nodesConnectable={false}
        deleteKeyCode={null}
        minZoom={0.15}
        maxZoom={2.4}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={22} size={1} color="#e2e8f0" />
        {ownsCamera ? <Controls showInteractive={false} showFitView={false} position="bottom-left" aria-label="Zoom controls" /> : null}
        {primary && rfNodes.length > 40 ? <MiniMap pannable zoomable position="bottom-right" style={{ width: 140, height: 90 }} ariaLabel="Graph overview" /> : null}
      </ReactFlow>
      {ownsCamera && outside > 0 ? (
        <div className={`absolute right-2 z-10 ${primary ? "top-2" : "bottom-2"}`}>
          <Btn small onClick={primary ? s.requestFit : s.requestSummaryFit} testId={primary ? "outside-fit" : undefined}>
            {outside} node{outside === 1 ? "" : "s"} outside view · Fit graph
          </Btn>
        </div>
      ) : null}
      {primary && ui.menu ? <NodeMenu x={ui.menu.x} y={ui.menu.y} node={ui.menu.node} /> : null}
    </div>
  );
}

export function NodeMenu({ x, y, node }: { x: number; y: number; node: string }) {
  const s = useIcde();
  const first = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(typeof document !== "undefined" ? document.activeElement : null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => first.current?.focus(), [node]);
  // keep the menu inside the canvas (flip/clamp instead of clipping)
  useEffect(() => {
    const el = box.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const W = parent.clientWidth;
    const Hh = parent.clientHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({ left: Math.max(4, x + w > W ? Math.max(4, x - w) : x), top: Math.max(4, y + h > Hh ? Math.max(4, Hh - h - 4) : y) });
  }, [x, y, node]);
  const close = () => {
    useGraphUi.setState({ menu: null });
    if (returnTo.current instanceof HTMLElement) returnTo.current.focus();
  };
  const n = loadedObserved(s.nb.value, s.branches, s.retained).nodes.find((m) => m.id === node);
  const label = n?.label ?? s.detail.value?.entity_labels?.[node] ?? null;
  const isSeed = s.seeds.some((x) => x.id === node);
  // Entities (and so the region) change in Candidate Generation only; camera and layout actions work in every stage.
  const generation = s.stage === "generation" && s.page === "workspace";
  const items: { label: string; run: () => void; testId: string }[] = [
    { label: "Expand neighbors…", run: () => useGraphUi.setState({ previewNode: node }), testId: "menu-preview" },
    ...(generation
      ? [isSeed ? { label: "Remove from selected entities", run: () => s.removeSeed(node), testId: "menu-unseed" } : { label: "Select entity", run: () => s.addSeed({ id: node, label }), testId: "menu-seed" }]
      : []),
    { label: "Center on entity", run: () => s.fitTo([node]), testId: "menu-center" },
    { label: s.pinned.includes(node) ? "Unpin" : "Pin", run: () => s.togglePin(node), testId: "menu-pin" },
    ...(s.branches.some((b) => b.owner === node) ? [{ label: "Collapse branch", run: () => s.collapseBranch(node), testId: "menu-collapse" }] : []),
    { label: "Entity details", run: () => s.selectNode(node), testId: "menu-inspect" },
    ...(generation ? [{ label: "Explore from this entity", run: () => s.recenter(node, label, true), testId: "menu-recenter" }] : []),
    { label: "Hide from view", run: () => s.hideNode(node), testId: "menu-hide" },
    ...(s.viewHistory.length ? [{ label: `Undo (${s.viewHistory[s.viewHistory.length - 1].label})`, run: s.back, testId: "menu-back" }] : []),
  ];
  return (
    <div
      ref={box}
      role="menu"
      aria-label={`Actions for ${display(node, label)} (${node})`}
      className="absolute z-30 w-60 rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
      style={pos}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
        if (e.key === "Tab") e.preventDefault();
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
          e.preventDefault();
          const btns = [...(e.currentTarget.querySelectorAll("button") as NodeListOf<HTMLButtonElement>)];
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          const next = e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length;
          btns[next]?.focus();
        }
      }}
      data-testid="node-menu"
    >
      <div className="truncate px-3 py-1 text-[11px] font-semibold text-slate-500">{display(node, label)}</div>
      {items.map((it, i) => (
        <button
          key={it.testId}
          ref={i === 0 ? first : undefined}
          role="menuitem"
          type="button"
          data-testid={it.testId}
          className="block w-full px-3 py-1.5 text-left text-sm text-slate-800 hover:bg-slate-100 focus:bg-slate-100"
          onClick={() => {
            useGraphUi.setState({ menu: null });
            it.run();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

const errMsg = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

/** Choose which observed neighbours to add: exact (relation, direction) pairs, paged browsing, bounded adds. */
export function ExpansionPreviewPanel() {
  const node = useGraphUi((u) => u.previewNode);
  if (!node) return null;
  return <ExpansionDialog key={node} node={node} />;
}

function ExpansionDialog({ node }: { node: string }) {
  const s = useIcde();
  const sel = useObservedSelection();
  const model = useGraphModel("all");
  const startEpoch = useRef(s.epoch);
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(typeof document !== "undefined" ? document.activeElement : null);
  const pageCtl = useRef<AbortController | null>(null);
  const opRef = useRef(0);
  const [allRelations, setAllRelations] = useState(false);
  const [preview, setPreview] = useState<ExpansionPreview | null>(null);
  const [pErr, setPErr] = useState<string | null>(null);
  const [pRetry, setPRetry] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [relQ, setRelQ] = useState("");
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE);
  const [page, setPage] = useState<ExpansionPage | null>(null);
  const [pageState, setPageState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [lastCursor, setLastCursor] = useState<string | null>(null);
  const [rowsOff, setRowsOff] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = useCallback(() => {
    pageCtl.current?.abort();
    opRef.current += 1; // any pending answer is now stale
    useGraphUi.setState({ previewNode: null });
    if (returnTo.current instanceof HTMLElement) returnTo.current.focus();
  }, []);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (s.epoch !== startEpoch.current) close(); // dataset switched: the dialog belongs to the old graph
  }, [s.epoch, close]);
  useEffect(() => () => pageCtl.current?.abort(), []);
  // Escape closes the dialog even when focus is elsewhere (e.g. on the canvas after an Add)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const filterActive = s.direction !== "both" || s.observedRelations.length > 0;
  const useFilter = filterActive && !allRelations;
  const visibleNodes = useMemo(() => sel.nodes.map((n) => n.id), [sel]);
  const visibleEdges = useMemo(() => sel.edges.map((e) => [e.source, e.relation, e.target] as [string, string, string]), [sel]);
  const revision = useMemo(() => JSON.stringify([visibleNodes.slice().sort(), visibleEdges.map((e) => tripleKey(...e)).sort()]), [visibleNodes, visibleEdges]);

  // counts against the drawn graph; refreshed when the drawn graph changes (the old answer stays visible meanwhile)
  useEffect(() => {
    if (!s.datasetVersion) return;
    const ctl = new AbortController();
    setPErr(null);
    archiveApi
      .expansionPreview(
        s.dataset,
        {
          node,
          direction: useFilter ? s.direction : "both",
          relations: useFilter && s.observedRelations.length ? s.observedRelations : null,
          visible_nodes: visibleNodes,
          visible_edges: visibleEdges,
          dataset_version: s.datasetVersion,
          archive_id: s.archiveId,
        },
        ctl.signal,
      )
      .then((p) => {
        if (p.node !== node || p.dataset_version !== useIcde.getState().datasetVersion) return;
        setPreview(p);
      })
      .catch((e) => {
        if (!isAbort(e)) setPErr(errMsg(e));
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, s.dataset, s.datasetVersion, useFilter, revision, pRetry]);

  const chosenSet = useMemo(() => new Set(chosen), [chosen]);
  const pairs = useMemo(() => (preview?.groups ?? []).filter((g) => chosenSet.has(`${g.direction}|${g.relation}`)).map((g) => ({ relation: g.relation, direction: g.direction })), [preview, chosenSet]);
  const shownGroups = useMemo(() => {
    const q = relQ.trim().toLowerCase();
    return (preview?.groups ?? []).filter((g) => !q || g.relation.toLowerCase().includes(q) || (g.label ?? "").toLowerCase().includes(q));
  }, [preview, relQ]);

  const resetPage = () => {
    pageCtl.current?.abort();
    opRef.current += 1;
    setPage(null);
    setPageState("idle");
    setPageErr(null);
    setRowsOff([]);
    setLastCursor(null);
  };
  const choose = (next: string[]) => {
    setChosen(next);
    resetPage(); // a different selection restarts browsing; existing expansions stay
    setMsg(null);
  };

  const browse = async (cursor: string | null) => {
    if (!pairs.length || !s.datasetVersion) return;
    pageCtl.current?.abort();
    const ctl = new AbortController();
    pageCtl.current = ctl;
    const op = ++opRef.current;
    setPageState("loading");
    setPageErr(null);
    setLastCursor(cursor);
    try {
      const pg = await archiveApi.expansionPage(
        s.dataset,
        { node, groups: pairs, limit: pageSize, cursor, visible_nodes: visibleNodes, visible_edges: visibleEdges, dataset_version: s.datasetVersion, archive_id: s.archiveId },
        ctl.signal,
      );
      if (op !== opRef.current || useIcde.getState().epoch !== startEpoch.current) return;
      setPage(pg);
      setRowsOff([]);
      setPageState("ready");
    } catch (e) {
      if (isAbort(e) || op !== opRef.current) return;
      setPageErr(errMsg(e));
      setPageState("error");
    }
  };

  const rowKey = (e: { source: string; relation: string; target: string }) => tripleKey(e.source, e.relation, e.target);
  const chosenRows = useMemo(() => (page ? new Set(page.edges.map(rowKey).filter((k) => !rowsOff.includes(k))) : null), [page, rowsOff]);
  const plan = useMemo(() => (page && chosenRows ? planPageAdd(sel, page, chosenRows) : null), [page, chosenRows, sel]);
  const shownKeys = useMemo(() => new Set(sel.edges.map((e) => tripleKey(e.source, e.relation, e.target))), [sel]);
  const skipped = useMemo(() => new Set(plan?.skippedEdgeKeys ?? []), [plan]);
  const blocked = s.health?.status !== "OK";

  const add = async () => {
    if (!page || !plan || busy || blocked || !s.datasetVersion) return;
    setBusy(true);
    try {
      if (!plan.addEdgeKeys.length) {
        setMsg(plan.alreadyShown ? "All selected triples are already displayed." : plan.skippedEdgeKeys.length ? "None of the selected triples fit the canvas: collapse an expansion, hide nodes or lower the observed cap." : "Nothing selected.");
        return;
      }
      const r = useIcde.getState().applyExpansionPage({ epoch: startEpoch.current, dataset: s.dataset, datasetVersion: s.datasetVersion, owner: node, queryKey: page.query_fingerprint }, page, new Set(plan.addEdgeKeys));
      if (!r.ok) {
        setMsg(r.reason ?? "Nothing was added.");
        return;
      }
      setMsg(
        `Added ${plan.newEdges} observed triple(s) and ${plan.newNodes} new node(s)` +
          (plan.alreadyShown ? `; ${plan.alreadyShown} already shown` : "") +
          (plan.skippedEdgeKeys.length ? `; ${plan.skippedEdgeKeys.length} did not fit and were not added` : "") +
          (page.has_more ? `. Next page loaded for review (${fmtInt(page.remaining_after_page)} remaining).` : ". All pages of this selection have been browsed."),
      );
      if (page.has_more) await browse(page.next_cursor);
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id: string) => display(id, page?.nodes.find((n) => n.id === id)?.label ?? null);
  const union = preview ? unionTriples(preview.groups, chosenSet) : 0;
  const addLabel = !plan
    ? "Add"
    : plan.skippedEdgeKeys.length && plan.addEdgeKeys.length
      ? `Add the ${plan.addEdgeKeys.length} that fit`
      : page && page.offset > 0
        ? `Add next page (${plan.addEdgeKeys.length})`
        : `Add selected edges (${plan.addEdgeKeys.length})`;

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="false"
      aria-labelledby="expand-title"
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[80vh] flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-24 sm:max-h-[calc(100vh-7rem)] sm:w-[28rem] sm:rounded-xl"
      data-testid="expansion-preview"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
        if (e.key === "Tab" && dialog.current) {
          const f = [...dialog.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex='0']")];
          if (!f.length) return;
          if (e.shiftKey && document.activeElement === f[0]) {
            e.preventDefault();
            f[f.length - 1].focus();
          } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
            e.preventDefault();
            f[0].focus();
          }
        }
      }}
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-3 py-2">
        <div className="min-w-0">
          <h3 id="expand-title" ref={heading} tabIndex={-1} className="truncate text-sm font-semibold text-slate-900 outline-none">
            Expand neighbours of {display(node, preview?.label)}
          </h3>
          <div className="truncate font-mono text-[11px] text-slate-500">{node}</div>
        </div>
        <button type="button" aria-label="Close expansion" className="rounded px-1.5 text-slate-500 hover:bg-slate-100" onClick={close} data-testid="expansion-close">
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2 text-xs">
        {pErr ? (
          <p className="text-rose-700" role="alert">
            {pErr}{" "}
            <button type="button" className="underline" onClick={() => setPRetry((n) => n + 1)}>
              retry
            </button>
          </p>
        ) : null}
        {!preview && !pErr ? <Spinner label="Counting observed triples…" /> : null}
        {preview ? (
          <>
            <p className="text-slate-700" data-testid="expansion-summary">
              {useFilter ? <strong className="text-amber-800">Matching current filter: </strong> : null}
              {fmtInt(preview.incident_triples)} incident triple(s) · {fmtInt(preview.unique_neighbors)} distinct neighbour(s) · {fmtInt(preview.visible_incident_triples)} triple(s) and{" "}
              {fmtInt(preview.visible_neighbor_entities)} neighbour(s) already drawn (exact).
              {useFilter ? ` All relations: ${fmtInt(preview.all_relations_incident_triples)} triple(s).` : ""}
            </p>
            {filterActive ? (
              <label className="mt-1 flex items-center gap-1 text-slate-700">
                <input type="checkbox" checked={allRelations} onChange={(e) => (setAllRelations(e.target.checked), choose([]))} data-testid="expansion-all-relations" />
                All observed relations (ignore the current view filter)
              </label>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <input value={relQ} onChange={(e) => setRelQ(e.target.value)} placeholder="Search relation label or id" aria-label="Search relation groups" className="min-w-0 flex-1 rounded border border-slate-300 px-1.5 py-0.5" />
              <Btn small onClick={() => choose([...new Set([...chosen, ...shownGroups.map((g) => `${g.direction}|${g.relation}`)])])} testId="expansion-select-all">
                Select matching
              </Btn>
              <Btn small onClick={() => choose([])} testId="expansion-clear">
                Clear
              </Btn>
            </div>
            <table className="mt-1 w-full border-collapse" data-testid="expansion-groups">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wide text-slate-500">
                  <th className="w-6 py-0.5" />
                  <th className="py-0.5">Dir</th>
                  <th className="py-0.5">Relation</th>
                  <th className="py-0.5 text-right" title="incident triples in this group">Total</th>
                  <th className="py-0.5 text-right" title="already drawn">In view</th>
                  <th className="py-0.5 text-right">Left</th>
                </tr>
              </thead>
              <tbody>
                {shownGroups.map((g) => {
                  const k = `${g.direction}|${g.relation}`;
                  return (
                    <tr key={k} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="py-0.5">
                        <input
                          type="checkbox"
                          aria-label={`${g.direction === "out" ? "outgoing" : "incoming"} ${display(g.relation, g.label)}`}
                          checked={chosenSet.has(k)}
                          onChange={(e) => choose(e.target.checked ? [...chosen, k] : chosen.filter((x) => x !== k))}
                          data-testid={`group-${g.direction}-${g.relation}`}
                        />
                      </td>
                      <td className="py-0.5 text-[10.5px] font-semibold uppercase text-slate-500">{g.direction === "out" ? "out →" : "← in"}</td>
                      <td className="max-w-[10rem] truncate py-0.5" title={`${g.relation} · ${g.unique_neighbors} distinct neighbour(s)${g.self_loops ? ` · ${g.self_loops} self-loop(s)` : ""}`}>
                        {display(g.relation, g.label)}
                      </td>
                      <td className="py-0.5 text-right tabular-nums">{fmtInt(g.total_triples)}</td>
                      <td className="py-0.5 text-right tabular-nums">{fmtInt(g.visible_triples)}</td>
                      <td className="py-0.5 text-right tabular-nums">{fmtInt(g.remaining_triples)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {preview.self_loops ? <p className="mt-1 text-[11px] text-slate-500">{preview.self_loop_note}</p> : null}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5">
              <span data-testid="expansion-selected">
                {pairs.length ? `Selected ${pairs.length} group(s): ${fmtInt(union)} triple(s), exact union` : "Choose one or more (direction, relation) groups."}
              </span>
              <label className="flex items-center gap-1 text-slate-600">
                page
                <select value={pageSize} onChange={(e) => (setPageSize(Number(e.target.value)), resetPage())} className="rounded border border-slate-300 px-1 py-0.5" aria-label="Triples per page" data-testid="expansion-page-size">
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <Btn small variant="primary" disabled={!pairs.length || pageState === "loading"} onClick={() => void browse(null)} testId="expansion-browse">
                {pageState === "loading" ? "Reading…" : page ? "Restart at page 1" : "Browse page 1"}
              </Btn>
            </div>
          </>
        ) : null}

        {pageState === "error" ? (
          <p className="mt-2 text-rose-700" role="alert">
            {pageErr}{" "}
            <button type="button" className="underline" onClick={() => void browse(lastCursor)}>
              retry
            </button>
          </p>
        ) : null}
        {page ? (
          <div className="mt-2" data-testid="expansion-page">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-slate-600">
              <span>
                Triples {fmtInt(page.offset + 1)}–{fmtInt(page.offset + page.returned_triples)} of {fmtInt(page.total_matching_triples)} · {page.new_nodes_in_page} new node(s) on this page
              </span>
              {page.has_more ? (
                <Btn small disabled={pageState === "loading"} onClick={() => void browse(page.next_cursor)} testId="expansion-skip">
                  Next page →
                </Btn>
              ) : null}
            </div>
            <ul className="max-h-[38vh] overflow-auto rounded border border-slate-200" aria-label="Triples on this page">
              {page.edges.map((e) => {
                const k = rowKey(e);
                const drawn = shownKeys.has(k);
                const off = rowsOff.includes(k);
                return (
                  <li key={k} className={`flex items-center gap-2 border-b border-slate-100 px-1.5 py-0.5 last:border-0 ${skipped.has(k) ? "bg-amber-50" : ""}`}>
                    <input
                      type="checkbox"
                      aria-label={`Add ${nameOf(e.source)} ${display(e.relation, e.relation_label)} ${nameOf(e.target)}`}
                      checked={!drawn && !off}
                      disabled={drawn}
                      onChange={(ev) => setRowsOff(ev.target.checked ? rowsOff.filter((x) => x !== k) : [...rowsOff, k])}
                    />
                    <span className="w-4 shrink-0 text-center text-slate-500" aria-hidden>
                      {e.direction === "out" ? "→" : e.direction === "in" ? "←" : "↻"}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={`${e.source} ${e.relation} ${e.target}`}>
                      {e.direction === "self" ? "self-loop" : nameOf(e.neighbor)} <span className="text-slate-500">· {display(e.relation, e.relation_label)}</span>
                      {e.direction !== "self" ? <span className="ml-1 font-mono text-[10px] text-slate-500">{e.neighbor}</span> : null}
                    </span>
                    {drawn ? <span className="text-[10px] text-slate-500">shown</span> : skipped.has(k) ? <span className="text-[10px] text-amber-800">won't fit</span> : null}
                  </li>
                );
              })}
            </ul>
            {plan ? (
              <p className="mt-1 text-slate-700" data-testid="expansion-plan">
                Adding: {plan.newEdges} triple(s), {plan.newNodes} new node(s){plan.alreadyShown ? ` · ${plan.alreadyShown} already shown` : ""}
                {plan.skippedEdgeKeys.length ? <strong className="text-amber-800"> · {plan.skippedEdgeKeys.length} do not fit (room {plan.roomNodes} node(s) / {plan.roomEdges} edge(s))</strong> : ""}.
              </p>
            ) : null}
          </div>
        ) : null}
        {msg ? (
          <p className="mt-2 rounded bg-blue-50 px-2 py-1 text-blue-900" role="status" data-testid="expansion-message">
            {msg}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 text-[11px] text-slate-600">
        <span data-testid="expansion-capacity" title={COUNT_TEXT.capNote}>
          Canvas {model.counts.totalNodes}/{HARD_NODE_CAP} nodes · {model.counts.totalEdges}/{HARD_EDGE_CAP} edges · observed layer {sel.nodes.length}/{OBSERVED_LAYER_CAP.nodes}
        </span>
        <span className="flex gap-1">
          {blocked ? <span className="text-rose-700">archive integrity not verified: adding is disabled</span> : null}
          <Btn small variant="primary" disabled={!page || !plan || busy || blocked || pageState === "loading"} onClick={() => void add()} testId="expansion-apply">
            {busy ? "Adding…" : addLabel}
          </Btn>
        </span>
      </div>
    </div>
  );
}

const LEGEND: { g: LegendGroup; text: string }[] = [
  { g: "candidate", text: "Candidate triple" },
  { g: "both", text: "OMNIA and OMNIA+" },
  { g: "omniaPlus", text: "Only OMNIA+" },
  { g: "omnia", text: "Only OMNIA" },
  { g: "outside", text: "Stored only" },
  { g: "retained", text: "Retained" },
  { g: "filteredOut", text: "Filtered out" },
  { g: "plausible", text: "Plausible" },
  { g: "implausible", text: "Implausible" },
  { g: "evidence", text: "Shared pattern (cluster)" },
  { g: "ruleEvidence", text: "Two-hop rule path" },
  { g: "added", text: "Accepted" },
  { g: "rejected", text: "Rejected" },
  { g: "uncertain", text: "Uncertain" },
];

/** Legend of the layers currently drawn (colour, line style and text); a click hides or shows a layer. */
export function GraphLegend({ model }: { model: GraphModel }) {
  const hiddenGroups = useGraphUi((u) => u.hiddenGroups);
  const present = new Set(model.edges.map((e) => kindOf(e)));
  const groups = LEGEND.filter((x) => present.has(x.g));
  if (!groups.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[13px] text-slate-700" data-testid="graph-legend" role="group" aria-label="Legend (select a layer to hide or show it)">
      {groups.map(({ g, text }) => {
        const off = hiddenGroups.includes(g);
        const style = EDGE_STYLE[g];
        return (
          <button
            key={g}
            type="button"
            aria-pressed={!off}
            data-testid={`legend-${g}`}
            onClick={() => useGraphUi.setState({ hiddenGroups: off ? hiddenGroups.filter((x) => x !== g) : [...hiddenGroups, g] })}
            className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-slate-100 ${off ? "text-slate-400 line-through" : ""}`}
            title={`${style.label} (${style.pattern}). Select to ${off ? "show" : "hide"}.`}
          >
            <svg width="22" height="8" aria-hidden>
              <line x1="1" y1="4" x2="21" y2="4" stroke={style.color} strokeWidth={style.width + 0.4} strokeDasharray={style.dash} />
            </svg>
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** One accurate line: what is drawn (not the archive's totals); caps and layer details only in Graph Explorer. */
export function GraphCounts({ model, details }: { model: GraphModel; details: boolean }) {
  const s = useIcde();
  const sel = useObservedSelection();
  const c = model.counts;
  const nb = s.nb.value?.counts;
  const more = nb ? Math.max(0, nb.available_nodes - sel.nodes.length) : null;
  const listTotal = useIcde((st) => (st.cand.state === "ready" && st.cand.value ? st.cand.value.total : null));
  const proposals = model.edges.filter(
    (e) =>
      e.candidateKey &&
      (e.kind === "candidate" ||
        e.kind === "both" ||
        e.kind === "omnia" ||
        e.kind === "omniaPlus" ||
        e.kind === "outside" ||
        e.kind === "retained" ||
        e.kind === "filteredOut" ||
        e.kind === "plausible" ||
        e.kind === "implausible" ||
        (e.kind === "uncertain" && e.review !== "uncertain")),
  ).length;
  return (
    <div className="text-[13px] leading-snug text-slate-600" data-testid="graph-counts">
      <p className="flex flex-wrap items-center gap-x-1.5">
        <span data-testid="count-observed">
          {c.observedNodes} observed node{c.observedNodes === 1 ? "" : "s"} · {c.observedEdges} edge{c.observedEdges === 1 ? "" : "s"} shown
        </span>
        {proposals ? (
          <span data-testid="count-proposals" title="The graph draws a bounded, balanced subset of the candidate triples; the list holds all of them.">
            · {proposals}
            {listTotal !== null && listTotal > proposals ? ` of ${fmtInt(listTotal)}` : ""} candidate triple{proposals === 1 ? "" : "s"} drawn
          </span>
        ) : null}
        {more !== null && more > 0 ? (
          <span data-testid="count-reachable" title="Entities reachable within the chosen hops that are not drawn. Use the +n badges to add them page by page.">
            · {nb?.available_is_lower_bound ? "≥" : ""}
            {fmtInt(more)} more reachable within {s.hops} hop{s.hops > 1 ? "s" : ""}
          </span>
        ) : null}
      </p>
      {details ? (
        <p className="mt-0.5 text-[12px] text-slate-500" data-testid="graph-details">
          Canvas {c.totalNodes}/{HARD_NODE_CAP} nodes · {c.totalEdges}/{HARD_EDGE_CAP} edges (all layers)
          {sel.capped.nodes || sel.capped.edges || sel.capped.edgesByEndpoint ? ` · observed cap (${OBSERVED_LAYER_CAP.nodes}/${OBSERVED_LAYER_CAP.edges}) left out ${sel.capped.nodes} node(s), ${sel.capped.edges + sel.capped.edgesByEndpoint} edge(s)` : ""}
          {model.capped.overlayRowsSkipped ? ` · ${model.capped.overlayRowsSkipped} candidate edge(s) not drawn: canvas full` : ""}
          {s.branches.length ? ` · ${s.branches.length} expanded node(s)` : ""}
          {sel.hidden.nodes ? ` · ${sel.hidden.nodes} hidden by you` : ""}
          {" · "}
          {COUNT_TEXT.capNote}
        </p>
      ) : null}
      {model.conflict ? (
        <p className="mt-0.5 rounded bg-rose-50 px-2 py-1 text-rose-800" role="alert" data-testid="graph-conflict">
          {model.conflict.message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The persistent workspace canvas. It keeps its tree position across stages and Graph Explorer, so neither
 * remounts it; positions and camera live in the store.
 */
export function WorkspaceGraph({ model }: { model: GraphModel }) {
  const viewport = useIcde((s) => s.viewport);
  const setViewport = useIcde((s) => s.setViewport);
  const fitRequest = useIcde((s) => s.fitRequest);
  const fitTarget = useIcde((s) => s.fitTarget);
  const fitAll = useIcde((s) => s.fitAll);
  const direction = useIcde((s) => s.direction);
  const setView = useIcde((s) => s.setView);
  const models = useMemo(() => [model], [model]);
  const placed = usePlacement(models, true);
  const fit = useMemo(() => ({ request: fitRequest, target: fitTarget, all: fitAll }), [fitRequest, fitTarget, fitAll]);
  const noEdges = model.nodes.length > 0 && model.counts.observedEdges === 0 && model.edges.length === 0;
  return (
    <ReactFlowProvider key="workspace-main">
      <div className="relative h-full min-h-0">
        <Canvas model={model} placed={placed} primary testId="icde-graph" viewport={viewport} setViewport={setViewport} fit={fit} ownsCamera />
        {noEdges ? (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3" data-testid="graph-no-edges">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 shadow-sm" role="status">
              {direction === "in" ? UI.noIncoming : direction === "out" ? UI.noOutgoing : UI.noRelationships}
              {direction !== "both" ? (
                <button type="button" className="font-medium text-blue-700 underline-offset-2 hover:underline" onClick={() => setView({ direction: "both" })} data-testid="show-both-directions">
                  {UI.showBothDirections}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <ExpansionPreviewPanel />
      </div>
    </ReactFlowProvider>
  );
}

export type SummaryCompare = "original-vs-refined" | "omnia-vs-plus";
type Reveal = NonNullable<GraphInput["reveal"]>;

/**
 * Completion summary graphs: the same frozen observed context in both panes, one position registry, one
 * camera (synchronised pan/zoom). Only the overlay differs. Endpoints that appear in one pane only are drawn
 * as faint context in the other, so nothing jumps; context is never an observed entity of the region.
 */
export function SummaryGraph({
  compare,
  diffOnly,
  layout,
  overlay,
  reveal,
  revealIn,
  titles,
  onEdgePick,
  singleView = "refined",
}: {
  /** One-pane view (layout "overlay"): the original or the refined graph. */
  singleView?: "original" | "refined";
  compare: SummaryCompare;
  diffOnly: boolean;
  layout: "split" | "overlay";
  overlay: OverlayResponse | null;
  reveal: Reveal | null;
  revealIn: { left: boolean; right: boolean };
  titles: { left: string; right: string; overlay: string };
  onEdgePick?: (e: GEdge) => void;
}) {
  const s = useIcde();
  const sel = useObservedSelection();
  const observedIds = useMemo(() => new Set(sel.nodes.map((n) => n.id)), [sel]);
  // endpoints per side, computed from the inputs (not from the models) so context cannot feed back into itself
  const sideEnds = useMemo(() => {
    const ends = (rows: { head: string; tail: string; labels: { head: string | null; tail: string | null } }[]) => {
      const m = new Map<string, string | null>();
      for (const r of rows) {
        if (!observedIds.has(r.head)) m.set(r.head, r.labels.head);
        if (!observedIds.has(r.tail)) m.set(r.tail, r.labels.tail);
      }
      return m;
    };
    if (compare === "omnia-vs-plus") {
      const rows = overlay?.rows ?? [];
      const of = (arm: "A0" | "V1") => {
        const ranks = new Set(overlay?.per_arm[arm]?.ranks ?? []);
        return rows.filter((r) => r.arms[arm]?.in_topB && ranks.has(r.arms[arm]!.topB_rank ?? -1));
      };
      return { left: ends(of("A0")), right: ends(of("V1")) };
    }
    const added = (s.session?.overlay.added ?? [])
      .filter((a) => observedIds.has(a.triple[0]) || observedIds.has(a.triple[2]))
      .map((a) => ({ head: a.triple[0], tail: a.triple[2], labels: { head: null, tail: null } }));
    return { left: new Map<string, string | null>(), right: ends(added) };
  }, [compare, overlay, s.session, observedIds]);
  const ctx = (mine: Map<string, string | null>, other: Map<string, string | null>, extra: string[]) => {
    const out: { id: string; label: string | null }[] = [];
    for (const [id, label] of other) if (!mine.has(id)) out.push({ id, label });
    for (const id of extra) if (!mine.has(id) && !observedIds.has(id) && !out.some((x) => x.id === id)) out.push({ id, label: null });
    return out;
  };
  const revealEnds = reveal ? [reveal.h, reveal.t] : [];
  const leftCtx = useMemo(() => ctx(sideEnds.left, sideEnds.right, reveal && !revealIn.left ? revealEnds : []), [sideEnds, reveal, revealIn.left]); // eslint-disable-line react-hooks/exhaustive-deps
  const rightCtx = useMemo(() => ctx(sideEnds.right, sideEnds.left, reveal && !revealIn.right ? revealEnds : []), [sideEnds, reveal, revealIn.right]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = { includeSelected: false, includeFocus: false, overlay, noSession: compare === "omnia-vs-plus" } as const;
  const leftSpec: PaneSpec & { overlay: typeof overlay } =
    compare === "original-vs-refined" ? { ...base, variant: "all", mode: "before", context: leftCtx, reveal: null } : { ...base, variant: "A0", mode: "candidates", context: leftCtx, reveal: revealIn.left ? reveal : null };
  const rightSpec: PaneSpec & { overlay: typeof overlay } =
    compare === "original-vs-refined" ? { ...base, variant: "all", mode: "refined", context: rightCtx, reveal: revealIn.right ? reveal : null } : { ...base, variant: "V1", mode: "candidates", context: rightCtx, reveal: revealIn.right ? reveal : null };
  const overlaySpec: PaneSpec & { overlay: typeof overlay } = {
    ...base,
    variant: "all",
    mode: compare === "original-vs-refined" ? (singleView === "original" ? "before" : "refined") : "candidates",
    reveal: compare === "original-vs-refined" && singleView === "original" ? null : reveal,
    context: compare === "original-vs-refined" && singleView === "original" ? leftCtx : undefined,
  };
  const left = useSummaryModel(leftSpec);
  const right = useSummaryModel(rightSpec);
  const single = useSummaryModel(overlaySpec);
  const models = useMemo(() => (layout === "split" ? [left, right] : [single]), [layout, left, right, single]);
  const placed = usePlacement(models, true);
  // The comparison opens on the change itself: the selected entities and the endpoints of the triples added in this
  // region, at a readable zoom (two panes share the width). "N nodes outside view · Fit graph" shows the rest.
  const changed = useMemo(() => {
    if (compare !== "original-vs-refined") return null;
    const ends = [...sideEnds.right.keys(), ...(s.session?.overlay.added ?? []).flatMap((a) => [a.triple[0], a.triple[2]]).filter((id) => observedIds.has(id))];
    return ends.length ? [...new Set([...s.seeds.map((x) => x.id), ...ends])] : null;
  }, [compare, sideEnds, s.session, s.seeds, observedIds]);
  const fit = useMemo(() => ({ request: s.summaryFit, target: reveal ? [reveal.h, reveal.t] : null, all: !reveal, initial: changed }), [s.summaryFit, reveal, changed]);
  const dl = useMemo(() => (diffOnly ? diffHighlight(left, compare) : null), [diffOnly, left, compare]);
  const dr = useMemo(() => (diffOnly ? diffHighlight(right, compare) : null), [diffOnly, right, compare]);
  const ds = useMemo(() => (diffOnly ? diffHighlight(single, compare) : null), [diffOnly, single, compare]);
  return (
    // side by side from 1280 px; below that the two panes stack in two equal rows (same size, so one shared camera)
    <div className={`grid h-full min-h-0 gap-1 ${layout === "split" ? "grid-cols-1 grid-rows-2 xl:grid-cols-2 xl:grid-rows-1" : "grid-cols-1 grid-rows-1"}`} data-testid="summary-graph" data-compare={compare} data-layout={layout}>
      <ReactFlowProvider key="summary-left">
        <div className={`relative min-h-0 ${layout === "split" ? "border-b border-slate-200 xl:border-b-0 xl:border-r" : ""}`}>
          <Canvas
            model={layout === "split" ? left : single}
            placed={placed}
            primary={false}
            testId={layout === "split" ? "summary-left" : "summary-overlay"}
            title={layout === "split" ? titles.left : titles.overlay}
            viewport={s.summaryViewport}
            setViewport={s.setSummaryViewport}
            fit={fit}
            ownsCamera
            diff={layout === "split" ? dl : ds}
            onEdgePick={onEdgePick}
          />
        </div>
      </ReactFlowProvider>
      {layout === "split" ? (
        <ReactFlowProvider key="summary-right">
          <div className="relative min-h-0">
            <Canvas model={right} placed={placed} primary={false} testId="summary-right" title={titles.right} viewport={s.summaryViewport} setViewport={s.setSummaryViewport} fit={fit} ownsCamera={false} diff={dr} onEdgePick={onEdgePick} />
          </div>
        </ReactFlowProvider>
      ) : null}
    </div>
  );
}

/** Summary panes draw their own compare overlay (method switch and list filters do not change them). */
function useSummaryModel(spec: PaneSpec & { overlay: OverlayResponse | null }) {
  return useGraphModel(spec);
}

export function paneCounts(model: GraphModel) {
  return {
    omnia: model.edges.filter((e) => e.membership === "both" || e.membership === "omnia").length,
    omniaPlus: model.edges.filter((e) => e.membership === "both" || e.membership === "omniaPlus").length,
    added: model.edges.filter((e) => e.kind === "added").length,
  };
}
