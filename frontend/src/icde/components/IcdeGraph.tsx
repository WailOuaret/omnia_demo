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
import { archiveApi } from "../archiveApi";
import type { ExpansionPreview } from "../archiveTypes";
import { buildGraphModel, display, overlayRows, placeNodes, type EdgeKind, type GEdge, type GNode } from "../selectors";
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
    maxWidth: 170,
    minWidth: 40,
    textAlign: "center",
    opacity: dim ? 0.22 : 1,
    position: "relative",
    cursor: "pointer",
  };
  return (
    <div style={style} title={name !== g.id ? `${name} — ${g.id}` : g.id} aria-label={`${name}${g.seed ? ", seed" : ""}${g.pinned ? ", pinned" : ""}`}>
      <Handle type="target" position={Position.Top} style={{ opacity: 0, pointerEvents: "none" }} />
      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
      {g.pinned ? <span aria-hidden style={{ position: "absolute", top: -9, left: -7, fontSize: 11 }}>📌</span> : null}
      {g.omitted > 0 ? (
        <button
          type="button"
          className="nodrag"
          onClick={(e) => {
            e.stopPropagation();
            useGraphUi.setState({ previewNode: g.id });
          }}
          aria-label={`${g.omitted} more neighbours not shown; preview expansion`}
          title="Preview and choose neighbours to show"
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

/** The graph model for the current view, shared by the canvas, the counts line and the inspector. */
export function useGraphModel(variant: "all" | "A0" | "V1" = "all") {
  const s = useIcde();
  const rows = s.cand.value?.rows ?? [];
  const overlay = useMemo(() => (variant === "all" ? overlayRows(rows, s.method, s.overlayK) : overlayRows(rows, variant, s.overlayK)), [rows, s.method, s.overlayK, variant]);
  const selected = s.selectedKey ? s.rowsByKey[s.selectedKey] ?? null : null;
  const labels = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const n of s.nb.value?.nodes ?? []) m[n.id] = n.label;
    for (const b of s.branches) for (const n of b.nodes) m[n.id] = n.label;
    for (const r of rows) {
      m[r.head] = m[r.head] ?? r.labels.head;
      m[r.tail] = m[r.tail] ?? r.labels.tail;
    }
    if (selected) {
      m[selected.head] = m[selected.head] ?? selected.labels.head;
      m[selected.tail] = m[selected.tail] ?? selected.labels.tail;
    }
    Object.entries(s.detail.value?.entity_labels ?? {}).forEach(([k, v]) => (m[k] = m[k] ?? v));
    return m;
  }, [s.nb.value, s.branches, rows, selected, s.detail.value]);
  const relLabels = useMemo(() => ({ ...(s.detail.value?.relation_labels ?? {}) }), [s.detail.value]);
  const selForVariant = selected && (variant === "all" || selected.arms[variant]?.in_topB) ? selected : null;
  return useMemo(
    () =>
      buildGraphModel({
        nodes: s.nb.value?.nodes ?? [],
        edges: s.nb.value?.edges ?? [],
        extraNodes: s.branches.flatMap((b) => b.nodes),
        extraEdges: s.branches.flatMap((b) => b.edges),
        hidden: new Set(s.hidden),
        pinned: new Set(s.pinned),
        overlay,
        selected: selForVariant,
        mode: s.graphMode,
        session: s.session,
        focus: s.focus ? { edges: s.focus.edges, nodes: s.focus.nodes } : null,
        labels,
        relationLabels: relLabels,
        totalCap: { nodes: 200, edges: 400 },
      }),
    [s.nb.value, s.branches, s.hidden, s.pinned, overlay, selForVariant, s.graphMode, s.session, s.focus, labels, relLabels],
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

  // stable positions: new nodes get a free slot next to a placed neighbour; existing nodes never move
  const placed = useMemo(() => placeNodes(model.nodes, model.edges, s.positions), [model.nodes, model.edges, s.positions]);
  useEffect(() => {
    if (primary && Object.keys(placed).length) s.savePositions(placed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, primary]);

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
    <div ref={wrap} className="relative h-full min-h-0 w-full" data-testid={primary ? "icde-graph" : `icde-graph-${variant}`}>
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
  useEffect(() => first.current?.focus(), [node]);
  const close = () => useGraphUi.setState({ menu: null });
  const n = [...(s.nb.value?.nodes ?? []), ...s.branches.flatMap((b) => b.nodes)].find((m) => m.id === node);
  const label = n?.label ?? s.detail.value?.entity_labels?.[node] ?? null;
  const isSeed = s.seeds.some((x) => x.id === node);
  const items: { label: string; run: () => void; testId: string }[] = [
    { label: "Inspect", run: () => s.selectNode(node), testId: "menu-inspect" },
    isSeed ? { label: "Remove seed", run: () => s.removeSeed(node), testId: "menu-unseed" } : { label: "Add as seed", run: () => s.addSeed({ id: node, label }), testId: "menu-seed" },
    { label: s.selection.includes(node) ? "Deselect for scope" : "Select for scope", run: () => s.toggleSelect(node), testId: "menu-select" },
    { label: s.pinned.includes(node) ? "Unpin" : "Pin position", run: () => s.togglePin(node), testId: "menu-pin" },
    { label: "Show all neighbors (paged)…", run: () => useGraphUi.setState({ previewNode: node }), testId: "menu-preview" },
    ...(s.branches.some((b) => b.owner === node) ? [{ label: "Collapse its expansion", run: () => s.collapseBranch(node), testId: "menu-collapse" }] : []),
    { label: "Isolate (view only)", run: () => s.isolate(node, label), testId: "menu-isolate" },
    { label: "Hide from view", run: () => s.hideNode(node), testId: "menu-hide" },
    { label: "Candidates touching it", run: () => s.setFilters({ touching: node }), testId: "menu-touching" },
  ];
  return (
    <div
      role="menu"
      aria-label={`Actions for ${display(node, label)}`}
      className="absolute z-30 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
      style={{ left: Math.max(4, x), top: Math.max(4, y) }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const btns = [...(e.currentTarget.querySelectorAll("button") as NodeListOf<HTMLButtonElement>)];
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          btns[(i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length]?.focus();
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
            it.run();
            close();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Choose which observed neighbours to add, by relation and direction, with exact counts. */
export function ExpansionPreviewPanel() {
  const s = useIcde();
  const node = useGraphUi((u) => u.previewNode);
  const [data, setData] = useState<ExpansionPreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [limit, setLimit] = useState(24);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!node) return;
    const ctl = new AbortController();
    setData(null);
    setErr(null);
    setChosen([]);
    archiveApi
      .expansionPreview(s.dataset, node, ctl.signal)
      .then(setData)
      .catch((e) => {
        if (!(e instanceof DOMException)) setErr(e instanceof Error ? e.message : String(e));
      });
    return () => ctl.abort();
  }, [node, s.dataset]);
  if (!node) return null;
  const key = (g: { relation: string; direction: string }) => `${g.direction}|${g.relation}`;
  const sel = (data?.groups ?? []).filter((g) => chosen.includes(key(g)));
  const directions = [...new Set(sel.map((g) => g.direction))];
  const apply = async (mode: "replace" | "append") => {
    if (!sel.length) return;
    setBusy(true);
    try {
      const present = [...(s.nb.value?.nodes ?? []), ...s.branches.flatMap((b) => b.nodes)].map((n) => n.id);
      const ex = await archiveApi.expansion(s.dataset, {
        node,
        relations: [...new Set(sel.map((g) => g.relation))],
        direction: directions.length === 1 ? (directions[0] as "in" | "out") : "both",
        limit,
        exclude: present,
      });
      s.applyExpansion(node, ex, mode);
      if (mode === "replace") useGraphUi.setState({ previewNode: null });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-label="Preview expansion" className="absolute right-2 top-12 z-30 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-xl" data-testid="expansion-preview">
      <div className="mb-1 flex items-start justify-between gap-2">
        <div className="text-sm font-semibold text-slate-900">Expand {display(node, data?.label)}</div>
        <button type="button" aria-label="Close preview" className="rounded px-1 text-slate-500 hover:bg-slate-100" onClick={() => useGraphUi.setState({ previewNode: null })}>
          ✕
        </button>
      </div>
      {err ? <p className="text-xs text-rose-700">{err}</p> : null}
      {!data && !err ? <Spinner label="Counting observed neighbours…" /> : null}
      {data ? (
        <>
          <p className="mb-2 text-xs text-slate-600">
            Observed training edges: {data.out_degree} out, {data.in_degree} in (exact counts). Choose relations; only observed triples are added. Paged add uses exclude of already-drawn nodes (Add next page).
          </p>
          <div className="mb-1 flex flex-wrap gap-1">
            <Btn
              small
              onClick={() => setChosen((data?.groups ?? []).map((g) => key(g)))}
              testId="expansion-select-all"
            >
              Select all relations
            </Btn>
            <Btn small onClick={() => setChosen([])} testId="expansion-clear">
              Clear
            </Btn>
          </div>
          <ul className="max-h-56 space-y-0.5 overflow-auto">
            {data.groups.map((g) => (
              <li key={key(g)}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-slate-50">
                  <input type="checkbox" checked={chosen.includes(key(g))} onChange={(e) => setChosen(e.target.checked ? [...chosen, key(g)] : chosen.filter((x) => x !== key(g)))} />
                  <span className="w-7 shrink-0 text-[10px] font-semibold uppercase text-slate-500">{g.direction === "out" ? "out →" : "← in"}</span>
                  <span className="min-w-0 flex-1 truncate">{display(g.relation, g.label)}</span>
                  <span className="tabular-nums text-slate-500">{g.count}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1 text-xs text-slate-600">
              show at most
              <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="rounded border border-slate-300 px-1 py-0.5 text-xs">
                {[6, 12, 24, 48].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-1">
              <Btn small variant="primary" disabled={!sel.length || busy} onClick={() => void apply("replace")} testId="expansion-apply">
                {busy ? "Adding…" : `Add ${Math.min(limit, sel.reduce((a, g) => a + g.count, 0))}`}
              </Btn>
              <Btn small disabled={!sel.length || busy} onClick={() => void apply("append")} testId="expansion-next-page" title="Appends another page; excludes nodes already on the canvas">
                Add next page
              </Btn>
            </div>
          </div>
        </>
      ) : null}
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
  const c = m.counts;
  const nb = s.nb.value?.counts;
  const omitted = (s.nb.value?.nodes ?? []).reduce((a, n) => a + (n.omitted_neighbors || 0), 0);
  return (
    <p className="text-[11.5px] text-slate-600" data-testid="graph-counts">
      observed nodes shown: <strong>{c.observedNodes}</strong>
      {c.candidateEndpointNodes ? ` · candidate endpoints: ${c.candidateEndpointNodes}` : ""}
      {c.evidenceNodes ? ` · evidence nodes: ${c.evidenceNodes}` : ""}
      {c.sessionNodes ? ` · session nodes: ${c.sessionNodes}` : ""} · total visible: {c.totalNodes}
      {" · "}observed edges shown: {c.observedEdges} · candidate edges drawn: {c.candidateEdges}
      {c.sessionEdges ? ` · session edges: ${c.sessionEdges}` : ""}
      {c.evidenceEdges ? ` · evidence edges: ${c.evidenceEdges}` : ""}
      {nb?.truncated ? ` · view capped at ${s.nodeCap} nodes / ${s.edgeCap} edges` : ""}
      {omitted ? ` · unshown incident connections (sum of +n badges, may double-count shared neighbours): ${omitted}` : ""}
      {m.capped.nodes || m.capped.edges ? ` · display cap hid ${m.capped.nodes} node(s), ${m.capped.edges} edge(s)` : ""}
    </p>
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
