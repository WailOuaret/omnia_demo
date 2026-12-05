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
import { tripleKey, type ExpansionPage, type ExpansionPreview } from "../archiveTypes";
import { COUNT_TEXT, DEFAULT_PAGE, HARD_EDGE_CAP, HARD_NODE_CAP, PAGE_SIZES } from "../graphConfig";
import { buildGraphModel, display, fmtInt, loadedObserved, OBSERVED_LAYER_CAP, placeNodes, planPageAdd, selectObserved, unionTriples, type EdgeKind, type GEdge, type GNode } from "../selectors";
import { useIcde } from "../store";
import { Btn, Spinner } from "./ui";

// ------------------------------------------------------------------ visual tokens (colour is never the only cue)
export const EDGE_STYLE: Record<EdgeKind, { color: string; dash?: string; width: number; label: string; pattern: string }> = {
  observed: { color: "#94a3b8", width: 1.4, label: "Observed (training graph)", pattern: "solid" },
  both: { color: "#2563eb", dash: "7 5", width: 2.1, label: "Archived candidate: in both top-200", pattern: "dashed" },
  omniaPlus: { color: "#7c3aed", dash: "7 5", width: 2.1, label: "Archived candidate: OMNIA+ top-200 only", pattern: "dashed" },
  omnia: { color: "#d97706", dash: "7 5", width: 2.1, label: "Archived candidate: OMNIA top-200 only", pattern: "dashed" },
  outside: { color: "#64748b", dash: "2 4", width: 1.6, label: "Stored pool, outside both top-200", pattern: "dotted" },
  added: { color: "#059669", width: 2.6, label: "Accepted in this session", pattern: "solid, thick" },
  rejected: { color: "#e11d48", dash: "3 4", width: 2, label: "Rejected in this session", pattern: "dotted" },
  uncertain: { color: "#ca8a04", dash: "4 3", width: 2, label: "Marked uncertain in this session", pattern: "short dash" },
  evidence: { color: "#0284c7", width: 3, label: "Observed supporting edge (evidence)", pattern: "solid, thick" },
};
type LegendGroup = EdgeKind;
const GROUP_OF: Record<EdgeKind, LegendGroup> = {
  observed: "observed",
  both: "both",
  omniaPlus: "omniaPlus",
  omnia: "omnia",
  outside: "outside",
  added: "added",
  rejected: "rejected",
  uncertain: "uncertain",
  evidence: "evidence",
};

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
  const style: CSSProperties = {
    background: g.seed ? "#0f172a" : role === "observed" ? "#ffffff" : role === "evidence" ? "#f0f9ff" : "#eff6ff",
    color: g.seed ? "#ffffff" : "#0f172a",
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
    opacity: dim ? 0.22 : 1,
    position: "relative",
    cursor: "pointer",
  };
  return (
    <div
      style={{ ...style, ...(g.retained ? { borderStyle: "dotted" } : {}), ...(g.temporarilyShown ? { outline: "2px dashed #0284c7", outlineOffset: 2 } : {}) }}
      title={`${name !== g.id ? `${name} — ${g.id}` : g.id}${g.retained ? " · pinned, kept after its expansion was collapsed" : ""}${g.temporarilyShown ? " · hidden node shown temporarily for evidence" : ""}`}
      aria-label={`${name}, id ${g.id}${g.seed ? ", seed" : ""}${g.pinned ? ", pinned" : ""}${g.role !== "observed" ? `, ${g.role.replace("-", " ")}` : ""}${g.omitted ? `, ${g.omitted} incident triples not drawn` : ""}`}
    >
      <Handle type="target" position={Position.Top} style={{ opacity: 0, pointerEvents: "none" }} />
      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
      {name !== g.id ? <div style={{ fontSize: 10, fontWeight: 500, opacity: 0.7, fontFamily: "ui-monospace, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.id}</div> : null}
      {g.pinned ? <span aria-hidden style={{ position: "absolute", top: -9, left: -7, fontSize: 11 }}>📌</span> : null}
      {(g.omitted ?? 0) > 0 ? (
        <button
          type="button"
          className="nodrag"
          onClick={(e) => {
            e.stopPropagation();
            useGraphUi.setState({ previewNode: g.id });
          }}
          aria-label={`${g.omitted} incident triples of ${name} not drawn; preview expansion`}
          title={`${g.omitted} incident triple(s) not drawn${g.unshownEntities !== null ? ` · ${g.unshownEntities} neighbour entit(y/ies) not drawn` : ""} — preview and choose what to add`}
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
        interactionWidth={16}
        style={{ stroke: st.color, strokeWidth: emphasis ? st.width + 1.4 : st.width, strokeDasharray: st.dash, opacity: dim ? 0.12 : kind === "observed" ? 0.75 : 1 }}
      />
      {showLabel && !dim ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute", transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, background: "#fff", border: `1px solid ${st.color}`, color: "#0f172a",
              borderRadius: 5, padding: "1px 6px", fontSize: 11.5, fontWeight: 600, pointerEvents: "none", maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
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

/** Canonical cap-selected observed subgraph (same selector as the "Displayed" scope). */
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

/** The graph model for the current view, shared by the canvas, the counts line and the inspector. */
export function useGraphModel(variant: "all" | "A0" | "V1" = "all") {
  const s = useIcde();
  const sel = useObservedSelection();
  const ov = s.overlay.value;
  // the server's per-arm top-K for the committed scope: unchanged by the table page, its size or its order
  const overlay = useMemo(() => {
    const rows = ov?.rows ?? [];
    if (variant === "all") return rows;
    const ranks = new Set(ov?.per_arm[variant]?.ranks ?? []);
    return rows.filter((r) => r.arms[variant]?.in_topB && ranks.has(r.arms[variant]!.topB_rank ?? -1));
  }, [ov, variant]);
  const selected = s.selectedKey ? s.rowsByKey[s.selectedKey] ?? null : null;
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
    return m;
  }, [sel, overlay, selected, s.detail.value]);
  const relLabels = useMemo(() => ({ ...(s.detail.value?.relation_labels ?? {}) }), [s.detail.value]);
  const selForVariant = selected && (variant === "all" || selected.arms[variant]?.in_topB) ? selected : null;
  const counts = s.nodeCounts.value?.counts ?? null;
  return useMemo(
    () =>
      buildGraphModel({
        observed: sel,
        hidden: new Set(s.hidden),
        pinned: new Set(s.pinned),
        retained: new Set(s.retained.map((n) => n.id)),
        overlay,
        selected: selForVariant,
        mode: s.graphMode,
        session: s.session,
        focus: s.focus ? { edges: s.focus.edges, nodes: s.focus.nodes } : null,
        labels,
        relationLabels: relLabels,
        totalCap: { nodes: HARD_NODE_CAP, edges: HARD_EDGE_CAP },
        nodeCounts: counts,
      }),
    [sel, s.hidden, s.pinned, s.retained, overlay, selForVariant, s.graphMode, s.session, s.focus, labels, relLabels, counts],
  );
}

function kindOf(e: GEdge): EdgeKind {
  if (e.evidence && !e.candidateKey) return "evidence";
  return e.kind;
}

function Canvas({ variant, primary, title }: { variant: "all" | "A0" | "V1"; primary: boolean; title?: string }) {
  const s = useIcde();
  const ui = useGraphUi();
  const model = useGraphModel(variant);
  const rf = useReactFlow();
  const initialized = useNodesInitialized();
  const wrap = useRef<HTMLDivElement>(null);
  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  const lastFit = useRef(-1);
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // stable positions: new nodes get a free slot next to their expansion parent; existing nodes never move
  const parentOf = useMemo(() => {
    const m: Record<string, string> = {};
    for (const b of s.branches) for (const id of Object.keys(b.nodesById)) if (id !== b.owner && !(id in m)) m[id] = b.owner;
    return m;
  }, [s.branches]);
  const placed = useMemo(() => placeNodes(model.nodes, model.edges, s.positions, parentOf), [model.nodes, model.edges, s.positions, parentOf]);
  useEffect(() => {
    if (primary && Object.keys(placed).length) s.savePositions(placed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, primary]);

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
        return {
          id: g.id, type: "kg", position: pos, measured: p?.measured, selected: s.selection.includes(g.id), draggable: true, connectable: false, deletable: false,
          data: { g, selectedNode: s.selectedNode === g.id, inSelection: s.selection.includes(g.id), dim: Boolean(s.focus) && !focusIds.has(g.id) && !(sel && (sel.head === g.id || sel.tail === g.id)), endpoint: Boolean(sel && (sel.head === g.id || sel.tail === g.id)) } satisfies NodeData,
        } as Node;
      });
    });
  }, [model.nodes, s.positions, placed, s.selection, s.selectedNode, s.focus, focusIds, sel]);

  const edges: Edge[] = useMemo(
    () =>
      model.edges
        .filter((e) => !ui.hiddenGroups.includes(GROUP_OF[kindOf(e)]) || e.selected || e.evidence)
        .map((e) => {
          const kind = kindOf(e);
          const emphasis = e.selected || e.evidence || ui.hoverEdge === e.id;
          return {
            id: e.id, source: e.source, target: e.target, type: "kg", selectable: true, deletable: false,
            markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_STYLE[kind].color, width: 16, height: 16 },
            data: { g: e, kind, showLabel: s.labelsOn || emphasis, dim: Boolean(s.focus) && !e.evidence && !e.selected, emphasis } satisfies EdgeData,
          } as Edge;
        }),
    [model.edges, ui.hiddenGroups, ui.hoverEdge, s.labelsOn, s.focus],
  );

  // fit only on first graph or an explicit request — never on selection, stage or method changes
  useEffect(() => {
    if (!primary || !initialized || !rfNodes.length) return;
    const need = s.viewport === null ? -2 : s.fitRequest;
    if (lastFit.current === need) return;
    lastFit.current = need;
    window.requestAnimationFrame(() => void rf.fitView({ padding: 0.22, maxZoom: 1.15, minZoom: 0.35, duration: reduced ? 0 : 250 }));
  }, [primary, initialized, rfNodes.length, s.viewport, s.fitRequest, rf, reduced]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((nds) => applyNodeChanges(changes.filter((c) => c.type === "position" || c.type === "dimensions" || c.type === "select"), nds));
  }, []);

  const outside = useMemo(() => {
    const vp = s.viewport;
    const el = wrap.current;
    if (!vp || !el) return 0;
    const w = el.clientWidth;
    const h = el.clientHeight;
    return rfNodes.filter((n) => {
      const x = n.position.x * vp.zoom + vp.x;
      const y = n.position.y * vp.zoom + vp.y;
      return x < -40 || y < -20 || x > w + 10 || y > h + 10;
    }).length;
  }, [rfNodes, s.viewport]);

  return (
    <div
      ref={wrap}
      className="relative h-full min-h-0 w-full"
      data-testid={primary ? "icde-graph" : `icde-graph-${variant}`}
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
        viewport={s.viewport ?? { x: 0, y: 0, zoom: 1 }}
        onViewportChange={s.setViewport}
        onNodeDragStop={(_, __, nodes) => s.savePositions(Object.fromEntries(nodes.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])))}
        onNodeClick={(_, n) => {
          s.selectNode(n.id);
          useGraphUi.setState({ menu: null });
        }}
        onNodeDoubleClick={(e, n) => {
          const r = wrap.current?.getBoundingClientRect();
          useGraphUi.setState({ menu: { node: n.id, x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) } });
        }}
        onNodeContextMenu={(e, n) => {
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
          s.selectEdge(g.id);
          if (g.candidateKey) void s.selectCandidate(g.candidateKey, s.selectionOrigin === "generation" ? "generation" : s.selectionOrigin);
        }}
        onEdgeMouseEnter={(_, e) => useGraphUi.setState({ hoverEdge: e.id })}
        onEdgeMouseLeave={() => useGraphUi.setState({ hoverEdge: null })}
        onPaneClick={() => useGraphUi.setState({ menu: null })}
        nodesConnectable={false}
        deleteKeyCode={null}
        minZoom={0.2}
        maxZoom={2.2}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={22} size={1} color="#e2e8f0" />
        {primary ? <Controls showInteractive={false} position="bottom-left" /> : null}
        {primary && rfNodes.length > 40 ? <MiniMap pannable zoomable position="bottom-right" style={{ width: 140, height: 90 }} /> : null}
      </ReactFlow>
      {primary && outside > 0 ? (
        <div className="absolute right-2 top-2 z-10">
          <Btn small onClick={s.requestFit} testId="outside-fit">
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
    { label: "Preview expansion…", run: () => useGraphUi.setState({ previewNode: node }), testId: "menu-preview" },
    isSeed ? { label: "Remove seed", run: () => s.removeSeed(node), testId: "menu-unseed" } : { label: "Add as seed", run: () => s.addSeed({ id: node, label }), testId: "menu-seed" },
    { label: "Recenter here (keep pinned)", run: () => s.recenter(node, label, true), testId: "menu-recenter" },
    { label: s.selection.includes(node) ? "Deselect for scope" : "Select for scope", run: () => s.toggleSelect(node), testId: "menu-select" },
    { label: s.pinned.includes(node) ? "Unpin" : "Pin position", run: () => s.togglePin(node), testId: "menu-pin" },
    ...(s.branches.some((b) => b.owner === node) ? [{ label: "Collapse its expansion", run: () => s.collapseBranch(node), testId: "menu-collapse" }] : []),
    { label: "Isolate (view only)", run: () => s.isolate(node, label), testId: "menu-isolate" },
    { label: "Hide from view", run: () => s.hideNode(node), testId: "menu-hide" },
    { label: "Candidates touching it", run: () => s.setFilters({ touching: node }), testId: "menu-touching" },
    ...(s.viewHistory.length ? [{ label: `Back (undo ${s.viewHistory[s.viewHistory.length - 1].label})`, run: s.back, testId: "menu-back" }] : []),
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
      <div className="truncate px-3 py-1 text-[11px] font-semibold text-slate-500">
        {display(node, label)} {node !== display(node, label) ? <span className="font-mono font-normal">{node}</span> : null}
      </div>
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
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[80vh] flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-2 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-[28rem] sm:rounded-xl"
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
            Expand {display(node, preview?.label)}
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
            <ul className="max-h-56 overflow-auto rounded border border-slate-200" aria-label="Triples on this page">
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

export function GraphLegend() {
  const ui = useGraphUi();
  const model = useGraphModel("all");
  const count = (grp: LegendGroup) => model.edges.filter((e) => GROUP_OF[kindOf(e)] === grp).length;
  const present = new Set(model.edges.map((e) => kindOf(e)));
  const groups = (
    [
      { g: "observed", text: "Observed" },
      { g: "both", text: "Both top-200" },
      { g: "omnia", text: "OMNIA only" },
      { g: "omniaPlus", text: "OMNIA+ only" },
      { g: "outside", text: "Outside top-200" },
      { g: "added", text: "Accepted" },
      { g: "rejected", text: "Rejected" },
      { g: "uncertain", text: "Uncertain" },
      { g: "evidence", text: "Evidence" },
    ] as { g: LegendGroup; text: string }[]
  ).filter((x) => present.has(x.g) || x.g === "observed");
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-700" data-testid="graph-legend">
      {groups.map(({ g, text }) => {
        const off = ui.hiddenGroups.includes(g);
        const style = EDGE_STYLE[g];
        return (
          <button
            key={g}
            type="button"
            aria-pressed={!off}
            onClick={() => useGraphUi.setState({ hiddenGroups: off ? ui.hiddenGroups.filter((x) => x !== g) : [...ui.hiddenGroups, g] })}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${off ? "border-slate-200 text-slate-400 line-through" : "border-slate-300 bg-white"}`}
            title={off ? `Show ${style.label}` : `Hide ${style.label} (${style.pattern})`}
          >
            <svg width="18" height="8" aria-hidden>
              <line x1="1" y1="4" x2="17" y2="4" stroke={style.color} strokeWidth={style.width + 0.4} strokeDasharray={style.dash} />
            </svg>
            {text} ({count(g)})
          </button>
        );
      })}
    </div>
  );
}

export function GraphCounts() {
  const s = useIcde();
  const m = useGraphModel("all");
  const sel = useObservedSelection();
  const c = m.counts;
  const nb = s.nb.value?.counts;
  const ov = s.overlay.value;
  return (
    <div className="text-[11.5px] leading-snug text-slate-600" data-testid="graph-counts">
      <p>
        <strong className="text-slate-800">Canvas</strong> {c.totalNodes}/{HARD_NODE_CAP} nodes · {c.totalEdges}/{HARD_EDGE_CAP} edges ·{" "}
        <span data-testid="count-observed">
          observed shown <strong>{c.observedNodes}</strong> nodes / <strong>{c.observedEdges}</strong> edges
        </span>
        {sel.loaded.nodes !== sel.nodes.length || sel.loaded.edges !== sel.edges.length ? ` (loaded ${sel.loaded.nodes} / ${sel.loaded.edges})` : ""}
        {c.candidateEndpointNodes ? ` · candidate endpoints ${c.candidateEndpointNodes}` : ""}
        {c.candidateEdges ? ` · archived candidate edges ${c.candidateEdges}` : ""}
        {c.evidenceEdges ? ` · evidence edges ${c.evidenceEdges} (subset of observed)` : ""}
        {c.sessionEdges ? ` · session edges ${c.sessionEdges}` : ""}
      </p>
      <p>
        {nb ? (
          <span data-testid="count-reachable">
            reachable within {s.hops} hop(s): {nb.available_is_lower_bound ? "≥" : ""}
            {fmtInt(nb.available_nodes)} entities · {nb.available_is_lower_bound ? "≥" : ""}
            {fmtInt(nb.available_edges)} triples
          </span>
        ) : null}
        {s.branches.length ? ` · ${s.branches.length} expanded node(s)` : ""}
        {sel.hidden.nodes ? ` · ${sel.hidden.nodes} hidden by you` : ""}
        {sel.capped.nodes || sel.capped.edges || sel.capped.edgesByEndpoint
          ? ` · observed layer cap (${OBSERVED_LAYER_CAP.nodes}/${OBSERVED_LAYER_CAP.edges}) left out ${sel.capped.nodes} node(s), ${sel.capped.edges + sel.capped.edgesByEndpoint} edge(s)`
          : ""}
        {m.capped.overlayRowsSkipped ? ` · ${m.capped.overlayRowsSkipped} optional candidate/session edge(s) not drawn: canvas full` : ""}
        {sel.orphaned.length ? ` · ${sel.orphaned.length} node(s) shown without their edges (edge cap)` : ""}
        {ov && s.graphMode !== "before"
          ? ` · overlay: first ${ov.k} archived ranks per method (${Object.entries(ov.per_arm)
              .map(([k, v]) => `${k === "V1" ? "OMNIA+" : "OMNIA"} ${v?.drawn ?? 0}`)
              .join(", ")})`
          : ""}
        {" · "}
        <span title={COUNT_TEXT.capNote}>click a node for exact unshown counts</span>
      </p>
      {m.conflict ? (
        <p className="mt-0.5 rounded bg-rose-50 px-2 py-1 text-rose-800" role="alert" data-testid="graph-conflict">
          {m.conflict.message}
        </p>
      ) : null}
    </div>
  );
}

/** One persistent canvas (or two synchronised canvases for side-by-side comparison). */
export function WorkspaceGraph() {
  const split = useIcde((s) => s.compareLayout === "split" && s.method === "compare" && s.graphMode !== "before");
  if (!split) {
    return (
      <ReactFlowProvider>
        <div className="relative h-full min-h-0">
          <Canvas variant="all" primary />
          <ExpansionPreviewPanel />
        </div>
      </ReactFlowProvider>
    );
  }
  return (
    <div className="grid h-full min-h-0 grid-cols-2 gap-1">
      <ReactFlowProvider>
        <div className="relative h-full min-h-0 border-r border-slate-200">
          <Canvas variant="A0" primary title="OMNIA (archived top-200)" />
          <ExpansionPreviewPanel />
        </div>
      </ReactFlowProvider>
      <ReactFlowProvider>
        <div className="relative h-full min-h-0">
          <Canvas variant="V1" primary={false} title="OMNIA+ (archived top-200)" />
        </div>
      </ReactFlowProvider>
    </div>
  );
}
