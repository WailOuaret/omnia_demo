import { useEffect, useMemo } from "react";
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useInternalNode,
  useNodesState,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { CandRow, Neighborhood, Session } from "../api";
import { display, type Membership } from "../store";

export type EdgeKind = "observed" | "omnia" | "omniaPlus" | "both" | "accepted" | "rejected" | "corrected";

export const EDGE_STYLE: Record<EdgeKind, { color: string; dash?: string; label: string }> = {
  observed: { color: "#94a3b8", label: "Observed (training graph)" },
  omnia: { color: "#ea580c", dash: "6 5", label: "Candidate: OMNIA only" },
  omniaPlus: { color: "#7c3aed", dash: "6 5", label: "Candidate: OMNIA+ only" },
  both: { color: "#2563eb", dash: "6 5", label: "Candidate: OMNIA and OMNIA+" },
  accepted: { color: "#059669", label: "Accepted (session)" },
  rejected: { color: "#e11d48", dash: "3 4", label: "Rejected (session)" },
  corrected: { color: "#9333ea", label: "Corrected (session)" },
};

type NodeData = {
  label: string;
  sub: string;
  hop: number;
  seed: boolean;
  candidateOnly: boolean;
  omitted: number;
  selected: boolean;
  inScope: boolean;
};

function KgNode({ data }: NodeProps) {
  const d = data as NodeData;
  const bg = d.seed ? "#0f172a" : d.candidateOnly ? "#eff6ff" : d.hop >= 2 ? "#f8fafc" : "#ffffff";
  const fg = d.seed ? "#ffffff" : "#1e293b";
  const border = d.selected ? "#2563eb" : d.candidateOnly ? "#2563eb" : d.seed ? "#0f172a" : "#94a3b8";
  return (
    <div
      title={`${d.label} (${d.sub})`}
      style={{
        background: bg,
        color: fg,
        border: `${d.selected ? 2.6 : 1.4}px ${d.candidateOnly ? "dashed" : "solid"} ${border}`,
        borderRadius: 8,
        padding: "4px 8px",
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1.2,
        maxWidth: 150,
        textAlign: "center",
        boxShadow: d.selected ? "0 0 0 3px rgba(37,99,235,0.3)" : d.inScope && !d.seed ? "0 0 0 2px rgba(16,185,129,0.35)" : undefined,
        position: "relative",
        cursor: "pointer",
      }}
    >
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.label}</div>
      <div style={{ fontSize: 9, fontWeight: 500, opacity: 0.6 }}>{d.sub}</div>
      {d.omitted > 0 ? (
        <span
          aria-label={`${d.omitted} more neighbours not shown`}
          style={{
            position: "absolute",
            top: -8,
            right: -8,
            background: "#f59e0b",
            color: "#fff",
            borderRadius: 999,
            fontSize: 9,
            padding: "1px 5px",
            fontWeight: 700,
          }}
        >
          +{d.omitted}
        </span>
      ) : null}
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  );
}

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
  const s = Math.min(dx ? (self.w / 2 + 3) / Math.abs(dx) : Infinity, dy ? (self.h / 2 + 3) / Math.abs(dy) : Infinity);
  return { x: self.x + dx * s, y: self.y + dy * s };
}

function KgEdge({ id, source, target, markerEnd, data }: EdgeProps) {
  const s = center(useInternalNode(source));
  const t = center(useInternalNode(target));
  if (!s || !t) return null;
  const kind = (data?.kind as EdgeKind) ?? "observed";
  const st = EDGE_STYLE[kind];
  const offset = Number(data?.offset ?? 0);
  const a = border(s, t);
  const b = border(t, s);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = -(b.y - a.y) / len;
  const ny = (b.x - a.x) / len;
  const cx = mx + nx * offset * 28;
  const cy = my + ny * offset * 28;
  const path = offset ? `M ${a.x},${a.y} Q ${cx},${cy} ${b.x},${b.y}` : `M ${a.x},${a.y} L ${b.x},${b.y}`;
  const hl = Boolean(data?.highlight);
  const label = data?.label as string | undefined;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={14}
        style={{ stroke: st.color, strokeWidth: hl ? 3 : kind === "observed" ? 1.2 : 1.8, strokeDasharray: st.dash, opacity: kind === "observed" && !hl ? 0.7 : 1 }}
      />
      {label && hl ? (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${offset ? (mx + cx) / 2 : mx}px, ${offset ? (my + cy) / 2 : my}px)`,
              background: "#fff",
              border: `1px solid ${st.color}`,
              color: "#0f172a",
              borderRadius: 4,
              padding: "1px 5px",
              fontSize: 10,
              fontWeight: 600,
              pointerEvents: "none",
              maxWidth: 180,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const nodeTypes = { kg: KgNode };
const edgeTypes = { kg: KgEdge };

export type GraphModel = { nodes: Node[]; edges: Edge[]; candidateEdgeIds: Record<string, string>; legend: EdgeKind[] };

/** Radial layout: seeds in the centre, one ring per hop, children placed near their parent. */
export function buildGraphModel(args: {
  nb: Neighborhood | null;
  candidates: CandRow[];
  selected: CandRow | null;
  selectedNode: string | null;
  kinds: Record<string, Membership>;
  session: Session | null;
  scope: Set<string>;
  hoverEdge?: string | null;
}): GraphModel {
  const { nb, candidates, selected, selectedNode, kinds, session, scope } = args;
  const pos = new Map<string, { x: number; y: number }>();
  const meta = new Map<string, { label: string; sub: string; hop: number; seed: boolean; candidateOnly: boolean; omitted: number }>();
  const labelOf = new Map<string, string | null>();
  nb?.nodes.forEach((n) => labelOf.set(n.id, n.label));
  candidates.forEach((c) => {
    labelOf.set(c.head, c.labels.head);
    labelOf.set(c.tail, c.labels.tail);
  });

  const byHop = new Map<number, string[]>();
  nb?.nodes.forEach((n) => {
    byHop.set(n.hop, [...(byHop.get(n.hop) ?? []), n.id]);
    meta.set(n.id, { label: display(n.id, n.label), sub: n.id, hop: n.hop, seed: n.is_seed, candidateOnly: false, omitted: n.omitted_neighbors });
  });
  const adj = new Map<string, string[]>();
  nb?.edges.forEach((e) => {
    adj.set(e.source, [...(adj.get(e.source) ?? []), e.target]);
    adj.set(e.target, [...(adj.get(e.target) ?? []), e.source]);
  });
  // candidate endpoints that are not displayed get an outer ring
  const extraHop = (nb?.hops ?? 1) + 1;
  const overlay = [...candidates];
  if (selected && !overlay.some((c) => c.cid === selected.cid)) overlay.push(selected);
  const decisionTriples = session?.decisions ?? [];
  const addExtra = (id: string, label: string | null) => {
    if (meta.has(id)) return;
    meta.set(id, { label: display(id, label), sub: id, hop: extraHop, seed: false, candidateOnly: true, omitted: 0 });
    byHop.set(extraHop, [...(byHop.get(extraHop) ?? []), id]);
  };
  overlay.forEach((c) => {
    addExtra(c.head, c.labels.head);
    addExtra(c.tail, c.labels.tail);
  });
  decisionTriples.forEach((d) => {
    const show = meta.has(d.triple[0]) || meta.has(d.triple[2]);
    if (show) {
      addExtra(d.triple[0], d.labels?.[0] ?? null);
      addExtra(d.triple[2], d.labels?.[2] ?? null);
    }
    if (d.corrected && (meta.has(d.corrected[0]) || meta.has(d.corrected[2]))) {
      addExtra(d.corrected[0], null);
      addExtra(d.corrected[2], null);
    }
  });
  overlay.forEach((c) => {
    adj.set(c.head, [...(adj.get(c.head) ?? []), c.tail]);
    adj.set(c.tail, [...(adj.get(c.tail) ?? []), c.head]);
  });

  const angle = new Map<string, number>();
  const hops = Array.from(byHop.keys()).sort((a, b) => a - b);
  // Rings are spaced by ring index (not hop number) and grow only as much as their node count needs,
  // so a sparse 2-hop view stays legible after fitView.
  let prevRadius = 0;
  for (const h of hops) {
    const ids = byHop.get(h)!;
    if (h === 0) {
      const r = ids.length > 1 ? 90 + ids.length * 12 : 0;
      prevRadius = r;
      ids.forEach((id, i) => {
        const a = (2 * Math.PI * i) / Math.max(1, ids.length);
        angle.set(id, a);
        pos.set(id, { x: r * Math.cos(a), y: r * Math.sin(a) });
      });
      continue;
    }
    const pa = (id: string) => {
      const ps = (adj.get(id) ?? []).filter((x) => angle.has(x));
      if (!ps.length) return 0;
      const sx = ps.reduce((s, x) => s + Math.cos(angle.get(x)!), 0);
      const sy = ps.reduce((s, x) => s + Math.sin(angle.get(x)!), 0);
      return Math.atan2(sy, sx);
    };
    const sorted = [...ids].sort((a, b) => pa(a) - pa(b) || (a < b ? -1 : 1));
    const radius = Math.max(prevRadius + (prevRadius === 0 ? 200 : 170), (sorted.length * 100) / (2 * Math.PI));
    prevRadius = radius;
    const start = sorted.length ? pa(sorted[0]) : 0;
    sorted.forEach((id, i) => {
      const a = start + (2 * Math.PI * i) / sorted.length;
      angle.set(id, a);
      pos.set(id, { x: radius * Math.cos(a), y: radius * Math.sin(a) });
    });
  }

  const nodes: Node[] = Array.from(meta.entries()).map(([id, m]) => ({
    id,
    type: "kg",
    position: pos.get(id) ?? { x: 0, y: 0 },
    data: { ...m, selected: id === selectedNode, inScope: scope.has(id) } satisfies NodeData,
    draggable: true,
  }));

  const edges: Edge[] = [];
  const pairCount = new Map<string, number>();
  const offsetFor = (a: string, b: string) => {
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    const n = pairCount.get(k) ?? 0;
    pairCount.set(k, n + 1);
    return n === 0 ? 0 : n % 2 ? Math.ceil(n / 2) : -Math.ceil(n / 2);
  };
  const legend = new Set<EdgeKind>();
  nb?.edges.forEach((e) => {
    legend.add("observed");
    edges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      type: "kg",
      markerEnd: { type: "arrowclosed" as const, color: EDGE_STYLE.observed.color, width: 14, height: 14 },
      data: { kind: "observed", label: display(e.relation, e.relation_label), offset: offsetFor(e.source, e.target), highlight: args.hoverEdge === e.id },
    });
  });
  const candidateEdgeIds: Record<string, string> = {};
  overlay.forEach((c) => {
    const kind: EdgeKind = kinds[c.cid] ?? "both";
    legend.add(kind);
    const id = `c:${c.cid}`;
    candidateEdgeIds[id] = c.cid;
    const isSel = selected?.cid === c.cid;
    edges.push({
      id,
      source: c.head,
      target: c.tail,
      type: "kg",
      markerEnd: { type: "arrowclosed" as const, color: EDGE_STYLE[kind].color, width: 16, height: 16 },
      data: { kind, label: display(c.relation, c.labels.relation), offset: offsetFor(c.head, c.tail), highlight: isSel || args.hoverEdge === id },
    });
  });
  decisionTriples.forEach((d, i) => {
    const kind: EdgeKind = d.decision === "accept" ? "accepted" : d.decision === "reject" ? "rejected" : d.decision === "correct" ? "rejected" : "observed";
    if (d.decision === "uncertain") return;
    if (!meta.has(d.triple[0]) || !meta.has(d.triple[2])) return;
    legend.add(kind);
    edges.push({
      id: `d:${i}`,
      source: d.triple[0],
      target: d.triple[2],
      type: "kg",
      markerEnd: { type: "arrowclosed" as const, color: EDGE_STYLE[kind].color, width: 16, height: 16 },
      data: { kind, label: `${d.decision}: ${display(d.triple[1], d.labels?.[1])}`, offset: offsetFor(d.triple[0], d.triple[2]), highlight: true },
    });
    if (d.decision === "correct" && d.corrected && meta.has(d.corrected[0]) && meta.has(d.corrected[2])) {
      legend.add("corrected");
      edges.push({
        id: `dc:${i}`,
        source: d.corrected[0],
        target: d.corrected[2],
        type: "kg",
        markerEnd: { type: "arrowclosed" as const, color: EDGE_STYLE.corrected.color, width: 16, height: 16 },
        data: { kind: "corrected", label: `corrected: ${d.corrected[1]}`, offset: offsetFor(d.corrected[0], d.corrected[2]), highlight: true },
      });
    }
  });
  return { nodes, edges, candidateEdgeIds, legend: Array.from(legend) };
}

function Inner({
  model,
  fitKey,
  onNode,
  onEdge,
  onPane,
}: {
  model: GraphModel;
  fitKey: number;
  onNode: (id: string) => void;
  onEdge: (id: string) => void;
  onPane: () => void;
}) {
  const rf = useReactFlow();
  // Nodes are draggable: local node state, reset whenever the model changes.
  const [nodes, setNodes, onNodesChange] = useNodesState(model.nodes);
  useEffect(() => setNodes(model.nodes), [model.nodes, setNodes]);
  useEffect(() => {
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(() => rf.fitView({ padding: 0.15, duration: still ? 0 : 300 }), 50);
    return () => window.clearTimeout(t);
  }, [rf, fitKey]);
  return (
    <ReactFlow
      nodes={nodes}
      onNodesChange={onNodesChange}
      edges={model.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      fitView
      minZoom={0.1}
      maxZoom={2.5}
      onlyRenderVisibleElements
      proOptions={{ hideAttribution: true }}
      onNodeClick={(_, n) => onNode(n.id)}
      onEdgeClick={(_, e) => onEdge(e.id)}
      onPaneClick={onPane}
      nodesConnectable={false}
      edgesFocusable
      nodesFocusable
    >
      <Background color="#e2e8f0" gap={22} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export function IcdeGraph(props: {
  model: GraphModel;
  height: number;
  fitKey: number;
  onNode: (id: string) => void;
  onEdge: (id: string) => void;
  onPane: () => void;
  caption?: React.ReactNode;
  empty?: string;
}) {
  const { model } = props;
  const legend = useMemo(() => model.legend, [model]);
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="icde-graph">
      {model.nodes.length === 0 ? (
        <div className="flex items-center justify-center p-8 text-sm text-slate-500" style={{ minHeight: props.height }}>
          {props.empty ?? "Search an entity to start exploring."}
        </div>
      ) : (
        <div style={{ height: props.height }} className="omnia-flow" role="application" aria-label="Knowledge graph neighbourhood">
          <ReactFlowProvider>
            <Inner model={model} fitKey={props.fitKey} onNode={props.onNode} onEdge={props.onEdge} onPane={props.onPane} />
          </ReactFlowProvider>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 px-3 py-2 text-[11px] text-slate-600">
        {props.caption ? <span className="font-medium text-slate-700">{props.caption}</span> : null}
        <span className="ml-auto flex flex-wrap items-center gap-3">
          {legend.map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <svg width="20" height="8" aria-hidden>
                <line x1="0" y1="4" x2="20" y2="4" stroke={EDGE_STYLE[k].color} strokeWidth="2.4" strokeDasharray={EDGE_STYLE[k].dash} />
              </svg>
              {EDGE_STYLE[k].label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-full bg-amber px-1.5 text-[9px] font-bold text-white">+n</span> neighbours not shown
          </span>
        </span>
      </div>
    </div>
  );
}
