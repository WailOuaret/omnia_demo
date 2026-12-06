import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  applyNodeChanges,
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useInternalNode,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import { create } from "zustand";
import { ApiError, archiveApi, isAbort } from "../archiveApi";
import { tripleKey, type ExpansionPage, type ExpansionPreview, type OverlayResponse } from "../archiveTypes";
import { COUNT_TEXT, DEFAULT_PAGE, HARD_EDGE_CAP, HARD_NODE_CAP, PAGE_SIZES } from "../graphConfig";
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
import { useIcde } from "../store";
import { Btn, Spinner } from "./ui";

// ------------------------------------------------------------------ visual tokens (colour is never the only cue: line style and text too)
export const EDGE_STYLE: Record<EdgeKind, { color: string; dash?: string; width: number; label: string; pattern: string }> = {
  observed: { color: "#94a3b8", width: 1.4, label: "Original graph (observed fact)", pattern: "solid grey" },
  both: { color: "#2563eb", dash: "7 5", width: 2.1, label: "Recorded proposal: in both methods' top-ranked results", pattern: "dashed" },
  omniaPlus: { color: "#7c3aed", dash: "7 5", width: 2.1, label: "Recorded proposal: only in OMNIA+'s top-ranked results", pattern: "dashed" },
  omnia: { color: "#d97706", dash: "7 5", width: 2.1, label: "Recorded proposal: only in OMNIA's top-ranked results", pattern: "dashed" },
  outside: { color: "#64748b", dash: "2 4", width: 1.6, label: "Stored candidate outside both top-ranked lists", pattern: "dotted" },
  added: { color: "#059669", width: 2.6, label: "Added in your review (this session)", pattern: "solid green, thick" },
  rejected: { color: "#e11d48", dash: "3 4", width: 2, label: "Rejected in your review", pattern: "dotted" },
  uncertain: { color: "#ca8a04", dash: "4 3", width: 2, label: "Marked uncertain in your review", pattern: "short dash" },
  evidence: { color: "#0284c7", width: 3, label: "Observed edge on the evidence path", pattern: "solid, thick" },
};
type LegendGroup = EdgeKind;

// ------------------------------------------------------------------ ui-only state shared by graph and inspector
export const useGraphUi = create<{ previewNode: string | null; menu: { node: string; x: number; y: number } | null; hiddenGroups: LegendGroup[]; hoverEdge: string | null }>(() => ({
  previewNode: null,
  menu: null,
  hiddenGroups: [],
  hoverEdge: null,
}));

type NodeData = { g: GNode; selectedNode: boolean; inSelection: boolean; dim: boolean; endpoint: boolean };

const KgNode = memo(function KgNode({ data }: NodeProps) {
  const { g, selectedNode, inSelection, dim, endpoint } = data as NodeData;
  const name = display(g.id, g.label);
  const role = g.role;
  const context = role === "context";
  const style: CSSProperties = {
    background: g.seed ? "#0f172a" : role === "observed" ? "#ffffff" : role === "evidence" ? "#f0f9ff" : context ? "#f8fafc" : role === "session-endpoint" ? "#ecfdf5" : "#eff6ff",
    color: g.seed ? "#ffffff" : context ? "#64748b" : "#0f172a",
    border: `${selectedNode || endpoint ? 2.5 : 1.4}px ${role === "observed" ? "solid" : "dashed"} ${selectedNode ? "#2563eb" : endpoint ? "#7c3aed" : role === "evidence" ? "#0284c7" : g.seed ? "#0f172a" : "#94a3b8"}`,
    boxShadow: inSelection ? "0 0 0 3px rgba(16,185,129,.45)" : selectedNode ? "0 0 0 3px rgba(37,99,235,.25)" : undefined,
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
  const kind = g.seed ? "selected entity" : role === "observed" ? "" : role === "candidate-endpoint" ? "endpoint of a recorded proposal (not in the explored region)" : role === "session-endpoint" ? "endpoint of your addition" : role === "evidence" ? "evidence path entity" : "context only";
  return (
    <div
      style={{ ...style, ...(g.retained ? { borderStyle: "dotted" } : {}), ...(g.temporarilyShown ? { outline: "2px dashed #0284c7", outlineOffset: 2 } : {}) }}
      title={`${name !== g.id ? `${name} — ${g.id}` : `${g.id} (label unavailable)`}${kind ? ` · ${kind}` : ""}${g.retained ? " · pinned, kept after its expansion was collapsed" : ""}${g.temporarilyShown ? " · hidden node shown temporarily for evidence" : ""}`}
      aria-label={`${name}${name === g.id ? " (label unavailable)" : `, id ${g.id}`}${kind ? `, ${kind}` : ""}${g.pinned ? ", pinned" : ""}${g.omitted ? `, ${g.omitted} incident triples not drawn` : ""}`}
    >
      <Handle type="target" position={Position.Top} style={{ opacity: 0, pointerEvents: "none" }} />
      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
      {g.pinned ? <span aria-hidden style={{ position: "absolute", top: -9, left: -7, fontSize: 11 }}>📌</span> : null}
      {(g.omitted ?? 0) > 0 && !context ? (
        <button
          type="button"
          className="nodrag"
          onClick={(e) => {
            e.stopPropagation();
            useGraphUi.setState({ previewNode: g.id });
          }}
          aria-label={`${g.omitted} connections of ${name} not drawn; expand neighbours`}
          title={`${g.omitted} connection(s) not drawn${g.unshownEntities !== null ? ` · ${g.unshownEntities} neighbour(s) not drawn` : ""} — click to choose which to add`}
          style={{ position: "absolute", top: -10, right: -10, background: "#f59e0b", color: "#fff", borderRadius: 999, fontSize: 10, padding: "1px 6px", fontWeight: 700, border: "none", cursor: "pointer" }}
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

type EdgeData = { g: GEdge; kind: EdgeKind; showLabel: boolean; dim: boolean; emphasis: boolean };

const KgEdge = memo(function KgEdge({ id, source, target, markerEnd, data }: EdgeProps) {
  const s = center(useInternalNode(source));
  const t = center(useInternalNode(target));
  if (!s || !t) return null;
  const { g, kind, showLabel, dim, emphasis } = data as EdgeData;
  const st = EDGE_STYLE[kind];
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
    const cx = mx + nx * off * 34;
    const cy = my + ny * off * 34;
    path = off ? `M ${a.x},${a.y} Q ${cx},${cy} ${b.x},${b.y}` : `M ${a.x},${a.y} L ${b.x},${b.y}`;
    lx = off ? (mx + cx) / 2 : mx;
    ly = off ? (my + cy) / 2 : my;
  }
  const label = `${g.review === "correction" ? "✎ corrected · " : ""}${display(g.relation, g.relationLabel)}`;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{ stroke: st.color, strokeWidth: emphasis ? st.width + 1.4 : st.width, strokeDasharray: st.dash, opacity: dim ? 0.1 : kind === "observed" ? 0.75 : 1 }}
      />
      {showLabel && !dim ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute", transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, background: "#fff", border: `1px solid ${st.color}`, color: "#0f172a",
              borderRadius: 5, padding: "1px 6px", fontSize: 11.5, fontWeight: 600, pointerEvents: "none", maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}
          >
            {label}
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
};
export type GraphModel = ReturnType<typeof buildGraphModel>;

/** The graph model for one pane, shared by the canvas, the counts line, the legend and the inspector. */
export function useGraphModel(spec: PaneSpec | "all" | "A0" | "V1" = "all"): GraphModel {
  const p: PaneSpec = typeof spec === "string" ? { variant: spec } : spec;
  const s = useIcde();
  const sel = useObservedSelection();
  const ov = p.overlay !== undefined ? p.overlay : s.overlay.value;
  // the server's per-arm top-K for the committed region: unchanged by the table page, its size or its order
  const overlay = useMemo(() => {
    const rows = ov?.rows ?? [];
    if (p.variant === "all") return rows;
    const ranks = new Set(ov?.per_arm[p.variant]?.ranks ?? []);
    return rows.filter((r) => r.arms[p.variant as "A0" | "V1"]?.in_topB && ranks.has(r.arms[p.variant as "A0" | "V1"]!.topB_rank ?? -1));
  }, [ov, p.variant]);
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
        focus: focus ? { edges: focus.edges, nodes: focus.nodes } : null,
        labels,
        relationLabels: relLabels,
        totalCap: { nodes: HARD_NODE_CAP, edges: HARD_EDGE_CAP },
        nodeCounts: counts,
        reveal: p.reveal ?? null,
        context: p.context,
      }),
    [sel, s.hidden, s.pinned, s.retained, overlay, selForVariant, mode, session, focus, labels, relLabels, counts, p.reveal, p.context],
  );
}

function kindOf(e: GEdge): EdgeKind {
  if (e.evidence && !e.candidateKey) return "evidence";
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
  fit: { request: number; target: string[] | null };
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
  useEffect(() => {
    setRfNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]));
      return model.nodes.map((g) => {
        const p = byId.get(g.id);
        const pos = p?.dragging ? p.position : s.positions[g.id] ?? placed[g.id] ?? p?.position ?? { x: 0, y: 0 };
        const endpoint = Boolean(primary && sel && (sel.head === g.id || sel.tail === g.id));
        const dim = (primary && Boolean(s.focus) && !focusIds.has(g.id) && !endpoint) || Boolean(diff && !diff.nodes.has(g.id));
        return {
          id: g.id, type: "kg", position: pos, measured: p?.measured, selected: primary && s.selection.includes(g.id), draggable: true, connectable: false, deletable: false,
          data: { g, selectedNode: primary && s.selectedNode === g.id, inSelection: primary && s.selection.includes(g.id), dim, endpoint } satisfies NodeData,
        } as Node;
      });
    });
  }, [model.nodes, s.positions, placed, s.selection, s.selectedNode, s.focus, focusIds, sel, primary, diff]);

  const edges: Edge[] = useMemo(
    () =>
      model.edges
        .filter((e) => !ui.hiddenGroups.includes(kindOf(e)) || e.selected || e.evidence)
        .map((e) => {
          const kind = kindOf(e);
          const emphasis = e.selected || e.evidence || ui.hoverEdge === e.id || Boolean(diff?.edges.has(e.id));
          const dim = (primary && Boolean(s.focus) && !e.evidence && !e.selected) || Boolean(diff && !diff.edges.has(e.id));
          return {
            id: e.id, source: e.source, target: e.target, type: "kg", selectable: true, deletable: false,
            markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_STYLE[kind].color, width: 16, height: 16 },
            data: { g: e, kind, showLabel: s.labelsOn || emphasis, dim, emphasis } satisfies EdgeData,
          } as Edge;
        }),
    [model.edges, ui.hiddenGroups, ui.hoverEdge, s.labelsOn, s.focus, diff, primary],
  );

  // fit only on the first graph of a view or an explicit request — never on selection, stage, method or full-screen changes
  useEffect(() => {
    if (!ownsCamera || !initialized || !rfNodes.length) return;
    const need = viewport === null ? "initial" : `req:${fit.request}`;
    if (lastFit.current === need) return;
    const first = lastFit.current === "";
    lastFit.current = `req:${fit.request}`; // after the initial fit the current request counts as served (no double fit)
    if (first && viewport !== null) return; // a remounted canvas keeps the stored camera
    const ids = new Set(rfNodes.map((n) => n.id));
    const target = need !== "initial" && fit.target ? fit.target.filter((id) => ids.has(id)).map((id) => ({ id })) : undefined;
    window.requestAnimationFrame(() => void rf.fitView({ padding: 0.22, maxZoom: 1.15, minZoom: 0.3, duration: reduced ? 0 : 250, ...(target?.length ? { nodes: target } : {}) }));
  }, [ownsCamera, initialized, rfNodes, viewport, fit.request, fit.target, rf, reduced]);

  // keep the same graph point at the centre when the canvas is resized (full screen, panels, window): zoom is unchanged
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
      const vp = rf.getViewport();
      setViewport({ x: vp.x + (r.width - last.w) / 2, y: vp.y + (r.height - last.h) / 2, zoom: vp.zoom });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ownsCamera, rf, setViewport]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((nds) => applyNodeChanges(changes.filter((c) => c.type === "position" || c.type === "dimensions" || c.type === "select"), nds));
  }, []);

  const outside = useMemo(() => {
    const vp = viewport;
    const el = wrap.current;
    if (!vp || !el) return 0;
    const w = el.clientWidth;
    const h = el.clientHeight;
    return rfNodes.filter((n) => {
      const x = n.position.x * vp.zoom + vp.x;
      const y = n.position.y * vp.zoom + vp.y;
      return x < -40 || y < -20 || x > w + 10 || y > h + 10;
    }).length;
  }, [rfNodes, viewport]);

  return (
    <div
      ref={wrap}
      className="relative h-full min-h-0 w-full"
      data-testid={testId}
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
        onViewportChange={setViewport}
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
          if (g.candidateKey) void s.selectCandidate(g.candidateKey, s.selectionOrigin === "generation" ? "generation" : s.selectionOrigin);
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
        {ownsCamera ? <Controls showInteractive={false} position="bottom-left" aria-label="Zoom controls" /> : null}
        {primary && rfNodes.length > 40 ? <MiniMap pannable zoomable position="bottom-right" style={{ width: 140, height: 90 }} ariaLabel="Graph overview" /> : null}
      </ReactFlow>
      {ownsCamera && outside > 0 ? (
        <div className="absolute right-2 top-2 z-10">
          <Btn small onClick={primary ? s.requestFit : s.requestSummaryFit} testId={primary ? "outside-fit" : undefined}>
            {outside} node(s) outside view · Fit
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
  const items: { label: string; run: () => void; testId: string }[] = [
    { label: "Inspect", run: () => s.selectNode(node), testId: "menu-inspect" },
    { label: "Expand neighbours…", run: () => useGraphUi.setState({ previewNode: node }), testId: "menu-preview" },
    isSeed ? { label: "Remove from selected entities", run: () => s.removeSeed(node), testId: "menu-unseed" } : { label: "Add to selected entities", run: () => s.addSeed({ id: node, label }), testId: "menu-seed" },
    { label: "Recenter here", run: () => s.recenter(node, label, true), testId: "menu-recenter" },
    { label: s.selection.includes(node) ? "Unselect node" : "Select node (Ctrl/Cmd-click)", run: () => s.toggleSelect(node), testId: "menu-select" },
    { label: s.pinned.includes(node) ? "Unpin" : "Pin position", run: () => s.togglePin(node), testId: "menu-pin" },
    ...(s.branches.some((b) => b.owner === node) ? [{ label: "Collapse its expansion", run: () => s.collapseBranch(node), testId: "menu-collapse" }] : []),
    { label: "Hide from view", run: () => s.hideNode(node), testId: "menu-hide" },
    { label: "Proposals touching it", run: () => s.setFilters({ touching: node }), testId: "menu-touching" },
    ...(s.viewHistory.length ? [{ label: `Undo navigation (${s.viewHistory[s.viewHistory.length - 1].label})`, run: s.back, testId: "menu-back" }] : []),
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
                      {e.direction !== "self" ? <span className="ml-1 font-mono text-[10px] text-slate-400">{e.neighbor}</span> : null}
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
  { g: "observed", text: "Original" },
  { g: "both", text: "Both methods" },
  { g: "omnia", text: "Only OMNIA" },
  { g: "omniaPlus", text: "Only OMNIA+" },
  { g: "outside", text: "Stored only" },
  { g: "added", text: "Your additions" },
  { g: "rejected", text: "Rejected" },
  { g: "uncertain", text: "Uncertain" },
  { g: "evidence", text: "Evidence path" },
];

export function GraphLegend({ model }: { model?: GraphModel }) {
  const ui = useGraphUi();
  const own = useGraphModel("all");
  const m = model ?? own;
  const count = (grp: LegendGroup) => m.edges.filter((e) => kindOf(e) === grp).length;
  const present = new Set(m.edges.map((e) => kindOf(e)));
  const groups = LEGEND.filter((x) => present.has(x.g) || x.g === "observed");
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-slate-700" data-testid="graph-legend" aria-label="Legend: click to hide or show a kind of edge">
      {groups.map(({ g, text }) => {
        const off = ui.hiddenGroups.includes(g);
        const style = EDGE_STYLE[g];
        return (
          <button
            key={g}
            type="button"
            aria-pressed={!off}
            onClick={() => useGraphUi.setState({ hiddenGroups: off ? ui.hiddenGroups.filter((x) => x !== g) : [...ui.hiddenGroups, g] })}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${off ? "border-slate-200 text-slate-400 line-through" : "border-slate-200 bg-white"}`}
            title={`${off ? "Show" : "Hide"}: ${style.label} (${style.pattern})`}
          >
            <svg width="18" height="8" aria-hidden>
              <line x1="1" y1="4" x2="17" y2="4" stroke={style.color} strokeWidth={style.width + 0.4} strokeDasharray={style.dash} />
            </svg>
            {text} <span className="tabular-nums text-slate-500">{count(g)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One readable line by default; caps, layers and exact drawing counts are behind "Graph details". */
export function GraphCounts() {
  const s = useIcde();
  const m = useGraphModel("all");
  const sel = useObservedSelection();
  const c = m.counts;
  const nb = s.nb.value?.counts;
  const ov = s.overlay.value;
  const more = nb ? Math.max(0, nb.available_nodes - sel.nodes.length) : null;
  const perArm = ov && s.graphMode !== "before" ? Object.entries(ov.per_arm).map(([k, v]) => `${k === "V1" ? "OMNIA+" : "OMNIA"} ${v?.drawn ?? 0} of ${v?.topB_in_scope_after_filters ?? 0}`) : [];
  return (
    <div className="text-[12px] leading-snug text-slate-600" data-testid="graph-counts">
      <p className="flex flex-wrap items-center gap-x-2">
        <span data-testid="count-observed">
          <strong className="text-slate-800">{c.observedNodes}</strong> observed nodes · <strong className="text-slate-800">{c.observedEdges}</strong> edges shown
        </span>
        {more !== null && more > 0 ? (
          <span data-testid="count-reachable" title="Entities reachable within the chosen hops that are not drawn. Use the +n badges or Expand neighbours to add them page by page.">
            · {nb?.available_is_lower_bound ? "≥" : ""}
            {fmtInt(more)} more reachable within {s.hops} hop{s.hops > 1 ? "s" : ""}
          </span>
        ) : null}
        {perArm.length ? (
          <span data-testid="count-proposals" title="The graph draws each method's first ranks in this region; the list and the summary count every recorded proposal.">
            · proposals drawn (first {ov!.k} ranks per method): {perArm.join(" · ")}
          </span>
        ) : null}
        <details className="inline">
          <summary className="inline cursor-pointer text-slate-500 underline decoration-dotted">Graph details</summary>
          <span className="mt-1 block text-[11.5px] text-slate-600" data-testid="graph-details">
            Canvas {c.totalNodes}/{HARD_NODE_CAP} nodes · {c.totalEdges}/{HARD_EDGE_CAP} edges (all layers)
            {sel.loaded.nodes !== sel.nodes.length || sel.loaded.edges !== sel.edges.length ? ` · loaded ${sel.loaded.nodes} nodes / ${sel.loaded.edges} edges` : ""}
            {c.candidateEndpointNodes ? ` · proposal endpoints outside the region ${c.candidateEndpointNodes}` : ""}
            {c.candidateEdges ? ` · proposal edges ${c.candidateEdges}` : ""}
            {c.evidenceEdges ? ` · evidence edges ${c.evidenceEdges} (subset of observed)` : ""}
            {c.sessionEdges ? ` · review edges ${c.sessionEdges}` : ""}
            {nb ? ` · reachable within ${s.hops} hop(s): ${nb.available_is_lower_bound ? "≥" : ""}${fmtInt(nb.available_nodes)} entities, ${nb.available_is_lower_bound ? "≥" : ""}${fmtInt(nb.available_edges)} triples` : ""}
            {s.branches.length ? ` · ${s.branches.length} expanded node(s)` : ""}
            {sel.hidden.nodes ? ` · ${sel.hidden.nodes} hidden by you` : ""}
            {sel.capped.nodes || sel.capped.edges || sel.capped.edgesByEndpoint
              ? ` · observed layer cap (${OBSERVED_LAYER_CAP.nodes}/${OBSERVED_LAYER_CAP.edges}) left out ${sel.capped.nodes} node(s), ${sel.capped.edges + sel.capped.edgesByEndpoint} edge(s)`
              : ""}
            {m.capped.overlayRowsSkipped ? ` · ${m.capped.overlayRowsSkipped} optional proposal/review edge(s) not drawn: canvas full` : ""}
            {sel.orphaned.length ? ` · ${sel.orphaned.length} node(s) shown without their edges (edge cap)` : ""}
            {" · "}
            {COUNT_TEXT.capNote}
          </span>
        </details>
      </p>
      {m.conflict ? (
        <p className="mt-0.5 rounded bg-rose-50 px-2 py-1 text-rose-800" role="alert" data-testid="graph-conflict">
          {m.conflict.message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The persistent workspace canvas (or two synchronised canvases for OMNIA | OMNIA+ side by side). The first
 * canvas keeps its tree position in both layouts, so toggling side by side, a stage or full screen never
 * remounts it; both panes read one position registry and one camera.
 */
export function WorkspaceGraph() {
  const s = useIcde();
  const split = s.compareLayout === "split" && s.method === "compare" && s.graphMode !== "before";
  const a = useGraphModel(split ? "A0" : "all");
  const b = useGraphModel("V1");
  const models = useMemo(() => (split ? [a, b] : [a]), [split, a, b]);
  const placed = usePlacement(models, true);
  const fit = useMemo(() => ({ request: s.fitRequest, target: s.fitTarget }), [s.fitRequest, s.fitTarget]);
  return (
    <div className={`grid h-full min-h-0 gap-1 ${split ? "grid-cols-2" : "grid-cols-1"}`}>
      <ReactFlowProvider key="workspace-main">
        <div className={`relative h-full min-h-0 ${split ? "border-r border-slate-200" : ""}`}>
          <Canvas model={a} placed={placed} primary testId="icde-graph" title={split ? "OMNIA (top-ranked)" : undefined} viewport={s.viewport} setViewport={s.setViewport} fit={fit} ownsCamera />
          <ExpansionPreviewPanel />
        </div>
      </ReactFlowProvider>
      {split ? (
        <ReactFlowProvider key="workspace-second">
          <div className="relative h-full min-h-0">
            <Canvas model={b} placed={placed} primary={false} testId="icde-graph-V1" title="OMNIA+ (top-ranked)" viewport={s.viewport} setViewport={s.setViewport} fit={fit} ownsCamera={false} />
          </div>
        </ReactFlowProvider>
      ) : null}
    </div>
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
}: {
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
  const overlaySpec: PaneSpec & { overlay: typeof overlay } = { ...base, variant: "all", mode: compare === "original-vs-refined" ? "refined" : "candidates", reveal };
  const left = useSummaryModel(leftSpec);
  const right = useSummaryModel(rightSpec);
  const single = useSummaryModel(overlaySpec);
  const models = useMemo(() => (layout === "split" ? [left, right] : [single]), [layout, left, right, single]);
  const placed = usePlacement(models, true);
  const fit = useMemo(() => ({ request: s.summaryFit, target: reveal ? [reveal.h, reveal.t] : null }), [s.summaryFit, reveal]);
  const dl = useMemo(() => (diffOnly ? diffHighlight(left, compare) : null), [diffOnly, left, compare]);
  const dr = useMemo(() => (diffOnly ? diffHighlight(right, compare) : null), [diffOnly, right, compare]);
  const ds = useMemo(() => (diffOnly ? diffHighlight(single, compare) : null), [diffOnly, single, compare]);
  return (
    <div className={`grid h-full min-h-0 gap-1 ${layout === "split" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`} data-testid="summary-graph" data-compare={compare} data-layout={layout}>
      <ReactFlowProvider key="summary-left">
        <div className={`relative h-full min-h-[260px] ${layout === "split" ? "md:border-r md:border-slate-200" : ""}`}>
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
          <div className="relative h-full min-h-[260px]">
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
