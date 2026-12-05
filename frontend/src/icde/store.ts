/**
 * State for the archive-only ICDE presentation (V3).
 *
 * Discipline (V3 §6): every read has its own AbortController, a request key and the dataset epoch; only the
 * current request of each kind may write its answer. The committed scope is a frozen snapshot, separate from
 * the editable view. Selection is by exact triple key. Review writes are serialized with the session revision.
 * There is no action that runs generation, scoring, an LLM or training.
 */
import { create } from "zustand";
import { ApiError, archiveApi, isAbort } from "./archiveApi";
import {
  parseKey,
  type AdaptationListItem,
  type AdaptationRecord,
  type ArchivedRow,
  type CandidateDetail,
  type CandidatePage,
  type DatasetDetail,
  type DatasetItem,
  type Decision,
  type EvaluationSummary,
  type Expansion,
  type Health,
  type NbEdge,
  type NbNode,
  type Neighborhood,
  type ProbePage,
  type RecordedTrackPage,
  type Scope,
  type Session,
} from "./archiveTypes";
import type { GraphMode, XY } from "./selectors";

export type Stage = "generation" | "structural" | "semantic" | "refinement";
export const STAGES: Stage[] = ["generation", "structural", "semantic", "refinement"];
export type Page = "workspace" | "evaluation";
export type Tray = "candidates" | "structuralTrack" | "semanticTrack" | "session" | "adaptation" | "s7";
export type ExploreMode = "free" | "guided";
export type GraphExplore = "overview" | "entity" | "completion";
export type Req<T> = { state: "idle" | "loading" | "ready" | "empty" | "error"; key: string | null; value: T | null; error: string | null };
const idle = <T,>(): Req<T> => ({ state: "idle", key: null, value: null, error: null });

export type Seed = { id: string; label: string | null };
export type Focus = { key: string; source: "rule" | "cluster"; index: number; edges: [string, string, string][]; nodes: string[] };
export type Branch = { owner: string; nodes: NbNode[]; edges: NbEdge[]; omitted: number };

export const SEED_CAP = 20;
export const DEFAULT_DATASET = "WD-singer";

type State = {
  health: Health | null;
  datasets: DatasetItem[];
  archiveId: string | null;
  bootState: "idle" | "loading" | "ready" | "error";
  bootError: string | null;
  dataset: string;
  datasetVersion: string | null;
  detailDs: Req<DatasetDetail>;
  epoch: number;
  page: Page;
  stage: Stage;
  tray: Tray;
  exploreMode: ExploreMode;
  graphExplore: GraphExplore;
  notice: string | null;
  seeds: Seed[];
  selection: string[];
  hops: 1 | 2 | 3;
  direction: "in" | "out" | "both";
  nodeCap: number;
  edgeCap: number;
  observedRelations: string[];
  nb: Req<Neighborhood>;
  branches: Branch[];
  hidden: string[];
  pinned: string[];
  positions: Record<string, XY>;
  viewport: { x: number; y: number; zoom: number } | null;
  fitRequest: number;
  graphMode: GraphMode;
  labelsOn: boolean;
  overlayK: number;
  compareLayout: "overlay" | "split";
  scopeMode: "seeds" | "selected" | "displayed";
  policy: "head" | "either" | "both";
  candidateRelations: string[];
  population: "global_topB" | "stored_pool";
  committed: Scope | null;
  method: "compare" | "A0" | "V1";
  cand: Req<CandidatePage>;
  candOffset: number;
  candLimit: number;
  filters: {
    source: "all" | "l0" | "l1" | "both";
    structural: boolean;
    semantic: boolean;
    review: "all" | "undecided" | "decided";
    text: string;
    touching: string | null;
    membership: "all" | "both" | "omnia" | "omniaPlus" | "outside_topB";
    arm: "any" | "A0" | "V1" | "RULE";
  };
  rowsByKey: Record<string, ArchivedRow>;
  selectedKey: string | null;
  selectionOrigin: "generation" | "structuralTrack" | "semanticTrack" | "guided" | "session";
  returnKey: string | null;
  detail: Req<CandidateDetail>;
  focus: Focus | null;
  selectedNode: string | null;
  selectedEdge: string | null;
  session: Session | null;
  sessionState: "idle" | "loading" | "ready" | "error";
  sessionError: string | null;
  pendingWrite: boolean;
  track: { kind: "structural" | "semantic"; filter: string; offset: number; page: Req<RecordedTrackPage> };
  adaptList: Req<{ records: AdaptationListItem[]; default: string | null; note: string }>;
  adaptId: string | null;
  adaptRecord: Req<AdaptationRecord>;
  probes: Req<ProbePage>;
  probeQuery: { sort: string; label: string; offset: number };
  evaluation: Req<EvaluationSummary>;

  boot: () => Promise<void>;
  openDataset: (ds: string, opts?: { reload?: boolean }) => Promise<void>;
  setPage: (p: Page) => void;
  setStage: (s: Stage) => void;
  setTray: (t: Tray) => void;
  setExploreMode: (m: ExploreMode) => void;
  setGraphExplore: (m: GraphExplore) => void;
  loadOverview: () => Promise<void>;
  dismissNotice: () => void;
  addSeed: (s: Seed) => void;
  removeSeed: (id: string) => void;
  clearSeeds: () => void;
  isolate: (id: string, label: string | null) => void;
  toggleSelect: (id: string, additive?: boolean) => void;
  setSelection: (ids: string[]) => void;
  setView: (p: Partial<Pick<State, "hops" | "direction" | "nodeCap" | "edgeCap" | "observedRelations">>) => void;
  setDisplay: (p: Partial<Pick<State, "graphMode" | "labelsOn" | "overlayK" | "compareLayout">>) => void;
  loadNeighborhood: () => Promise<void>;
  applyExpansion: (owner: string, ex: Expansion, mode?: "replace" | "append") => void;
  collapseBranch: (owner: string) => void;
  hideNode: (id: string) => void;
  unhideAll: () => void;
  togglePin: (id: string) => void;
  savePositions: (p: Record<string, XY>) => void;
  setViewport: (v: { x: number; y: number; zoom: number }) => void;
  requestFit: () => void;
  relayout: () => void;
  resetView: () => void;
  setScope: (p: Partial<Pick<State, "scopeMode" | "policy" | "candidateRelations" | "population">>) => void;
  draftScope: () => Scope | null;
  scopeDirty: () => boolean;
  commitScope: () => Promise<void>;
  clearScope: () => void;
  loadCandidates: (offset: number) => Promise<void>;
  setMethod: (m: "compare" | "A0" | "V1") => void;
  setFilters: (p: Partial<State["filters"]>) => void;
  selectCandidate: (key: string | null, origin?: State["selectionOrigin"], row?: ArchivedRow) => Promise<void>;
  backToSelection: () => void;
  focusEvidence: (source: "rule" | "cluster", index: number) => void;
  clearFocus: () => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  decide: (triple: string[], decision: Decision, corrected: string[] | null, note: string) => Promise<boolean>;
  undo: () => Promise<void>;
  resetSession: () => Promise<void>;
  newSession: () => Promise<void>;
  resumeLastSession: () => Promise<void>;
  openTrack: (kind: "structural" | "semantic", filter?: string, offset?: number) => Promise<void>;
  loadAdaptationList: () => Promise<void>;
  selectRecord: (id: string) => Promise<void>;
  loadProbes: (q: Partial<State["probeQuery"]>) => Promise<void>;
  loadEvaluation: () => Promise<void>;
};

// ------------------------------------------------------------------ request discipline
type Op = "boot" | "ds" | "nb" | "cand" | "detail" | "track" | "adaptList" | "adapt" | "probes" | "eval" | "session";
const controllers: Partial<Record<Op, AbortController>> = {};
const tokens: Partial<Record<Op, number>> = {};
let counter = 0;
function begin(op: Op) {
  controllers[op]?.abort();
  const c = new AbortController();
  controllers[op] = c;
  const token = ++counter;
  tokens[op] = token;
  return { signal: c.signal, token };
}
const isCurrent = (op: Op, token: number) => tokens[op] === token;
function abortAll(except: Op[] = []) {
  for (const k of ["ds", "nb", "cand", "detail", "track", "probes", "session"] as Op[]) {
    if (except.includes(k)) continue;
    controllers[k]?.abort();
    tokens[k] = ++counter; // any in-flight answer is now stale
  }
}
const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ URL and storage
const STAGE_SET = new Set<string>(STAGES);
function fromUrl(): { dataset: string | null; stage: Stage; page: Page; exploreMode: ExploreMode; graphExplore: GraphExplore } {
  if (typeof window === "undefined") return { dataset: null, stage: "generation", page: "workspace", exploreMode: "free", graphExplore: "entity" };
  const p = new URLSearchParams(window.location.search);
  const st = p.get("stage") ?? "";
  const explore = p.get("explore") === "guided" || p.get("scenario") === "1" || p.get("scenario") === "2" ? "guided" : "free";
  const g = p.get("graph");
  const graphExplore: GraphExplore = g === "overview" || g === "completion" ? g : "entity";
  return {
    dataset: p.get("dataset"),
    stage: STAGE_SET.has(st) ? (st as Stage) : "generation",
    page: p.get("page") === "evaluation" ? "evaluation" : "workspace",
    exploreMode: explore,
    graphExplore,
  };
}
export function syncUrl(s: { dataset: string; stage: Stage; page: Page; exploreMode: ExploreMode; graphExplore: GraphExplore }) {
  const p = new URLSearchParams(window.location.search);
  p.set("icde", "1");
  p.set("dataset", s.dataset);
  p.set("stage", s.stage);
  p.set("explore", s.exploreMode);
  p.set("graph", s.graphExplore);
  if (s.page === "evaluation") p.set("page", "evaluation");
  else p.delete("page");
  const next = `${window.location.pathname}?${p.toString()}`;
  if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, "", next);
}
const tabKey = (a: string | null, v: string) => `omnia.icde.v3.session.${a}.${v}`;
const lastKey = (a: string | null, v: string) => `omnia.icde.v3.last.${a}.${v}`;
function storageGet(kind: "session" | "local", k: string): string | null {
  try {
    return (kind === "session" ? window.sessionStorage : window.localStorage).getItem(k);
  } catch {
    return null;
  }
}
function storageSet(kind: "session" | "local", k: string, v: string | null) {
  try {
    const s = kind === "session" ? window.sessionStorage : window.localStorage;
    if (v === null) s.removeItem(k);
    else s.setItem(k, v);
  } catch {
    /* storage unavailable: the session still works for this page view */
  }
}
const sortedUnique = (xs: string[]) => [...new Set(xs)].sort();
export const scopeKey = (s: Scope) => JSON.stringify([s.datasetVersion, sortedUnique(s.entityIds), s.policy, sortedUnique(s.candidateRelationIds), s.population]);
const emptyFilters = (): State["filters"] => ({
  source: "all",
  structural: false,
  semantic: false,
  review: "all",
  text: "",
  touching: null,
  membership: "all",
  arm: "any",
});
function serverCandidateQuery(f: State["filters"]) {
  return {
    membership: f.membership === "all" ? null : f.membership,
    arm: f.arm === "any" ? null : f.arm,
    has_transe: f.structural ? true : null,
    has_llm: f.semantic ? true : null,
    q: f.text.trim() || null,
  };
}

const init = fromUrl();

export const useIcde = create<State>((set, get) => ({
  health: null,
  datasets: [],
  archiveId: null,
  bootState: "idle",
  bootError: null,
  dataset: init.dataset ?? DEFAULT_DATASET,
  datasetVersion: null,
  detailDs: idle(),
  epoch: 0,
  page: init.page,
  stage: init.stage,
  tray: init.stage === "refinement" ? "session" : "candidates",
  exploreMode: init.exploreMode,
  graphExplore: init.graphExplore,
  notice: null,
  seeds: [],
  selection: [],
  hops: 1,
  direction: "both",
  nodeCap: 60,
  edgeCap: 120,
  observedRelations: [],
  nb: idle(),
  branches: [],
  hidden: [],
  pinned: [],
  positions: {},
  viewport: null,
  fitRequest: 0,
  graphMode: "candidates",
  labelsOn: false,
  overlayK: 10,
  compareLayout: "overlay",
  scopeMode: "seeds",
  policy: "head",
  candidateRelations: [],
  population: "global_topB",
  committed: null,
  method: "compare",
  cand: idle(),
  candOffset: 0,
  candLimit: 50,
  filters: emptyFilters(),
  rowsByKey: {},
  selectedKey: null,
  selectionOrigin: "generation",
  returnKey: null,
  detail: idle(),
  focus: null,
  selectedNode: null,
  selectedEdge: null,
  session: null,
  sessionState: "idle",
  sessionError: null,
  pendingWrite: false,
  track: { kind: "structural", filter: "all", offset: 0, page: idle() },
  adaptList: idle(),
  adaptId: null,
  adaptRecord: idle(),
  probes: idle(),
  probeQuery: { sort: "abs_delta", label: "all", offset: 0 },
  evaluation: idle(),

  boot: async () => {
    if (get().bootState === "loading" || get().bootState === "ready") return; // idempotent under StrictMode
    const { signal, token } = begin("boot");
    set({ bootState: "loading", bootError: null });
    try {
      const [health, cat] = await Promise.all([archiveApi.health(signal), archiveApi.datasets(signal)]);
      if (!isCurrent("boot", token)) return;
      set({ health, datasets: cat.datasets, archiveId: cat.archive_id, bootState: "ready" });
      const want = get().dataset;
      const ds = cat.datasets.some((d) => d.id === want) ? want : cat.datasets.find((d) => d.id === DEFAULT_DATASET)?.id ?? cat.datasets[0]?.id;
      if (ds) await get().openDataset(ds, { reload: true });
      if (get().page === "evaluation") void get().loadEvaluation();
    } catch (e) {
      if (isAbort(e) || !isCurrent("boot", token)) return;
      set({ bootState: "error", bootError: errText(e) });
    }
  },
  openDataset: async (ds, opts) => {
    if (!opts?.reload && ds === get().dataset && get().datasetVersion) return;
    abortAll();
    const epoch = get().epoch + 1;
    set({
      dataset: ds, epoch, datasetVersion: null, detailDs: { ...idle(), state: "loading" }, seeds: [], selection: [], observedRelations: [], nb: idle(), branches: [], hidden: [], pinned: [],
      positions: {}, viewport: null, committed: null, cand: idle(), candOffset: 0, rowsByKey: {}, selectedKey: null, returnKey: null, detail: idle(), focus: null, selectedNode: null,
      selectedEdge: null, session: null, sessionState: "idle", sessionError: null, pendingWrite: false, candidateRelations: [], track: { kind: "structural", filter: "all", offset: 0, page: idle() },
      notice: null, filters: emptyFilters(), adaptList: idle(), adaptId: null, adaptRecord: idle(), probes: idle(),
      graphExplore: get().graphExplore === "overview" ? "overview" : "entity",
    });
    const { signal, token } = begin("ds");
    const item = get().datasets.find((d) => d.id === ds);
    if (item?.availability.integrity.status === "FAILED") {
      set({ detailDs: { state: "error", key: ds, value: null, error: `${ds} failed its integrity check: ${item.availability.integrity.problems.join("; ")}` } });
      return;
    }
    try {
      const [detail, sugg] = await Promise.all([archiveApi.dataset(ds, signal), archiveApi.suggestions(ds, signal)]);
      if (!isCurrent("ds", token) || get().epoch !== epoch) return;
      set({ datasetVersion: detail.dataset_version, detailDs: { state: "ready", key: ds, value: detail, error: null } });
      void openSession(detail.dataset_version, epoch);
      void get().loadAdaptationList();
      if (get().graphExplore === "overview") {
        await get().loadOverview();
      } else {
        const first = sugg.items[0];
        if (first) get().addSeed({ id: first.id, label: first.label });
      }
    } catch (e) {
      if (isAbort(e) || !isCurrent("ds", token)) return;
      set({ detailDs: { state: "error", key: ds, value: null, error: errText(e) } });
    }
  },
  setPage: (p) => {
    set({ page: p });
    if (p === "evaluation" && get().evaluation.state === "idle") void get().loadEvaluation();
  },
  setStage: (s) => {
    const cur = get().tray;
    const tray: Tray =
      s === "structural" ? (cur === "structuralTrack" ? cur : "candidates")
      : s === "semantic" ? (cur === "semanticTrack" ? cur : "candidates")
      : s === "refinement" ? (["session", "adaptation", "s7"].includes(cur) ? cur : "session")
      : "candidates";
    set({ stage: s, page: "workspace", tray });
  },
  setTray: (t) => {
    set({ tray: t });
    if (t === "structuralTrack" && (get().track.kind !== "structural" || get().track.page.state === "idle")) void get().openTrack("structural");
    if (t === "semanticTrack" && (get().track.kind !== "semantic" || get().track.page.state === "idle")) void get().openTrack("semantic");
    if (t === "adaptation") void get().loadAdaptationList();
  },
  setExploreMode: (m) => set({ exploreMode: m }),
  setGraphExplore: (m) => {
    set({ graphExplore: m });
    if (m === "overview") void get().loadOverview();
    else if (m === "entity" && get().seeds.length) void get().loadNeighborhood();
    else if (m === "completion" && get().committed) set({ graphMode: "candidates" });
  },
  loadOverview: async () => {
    const { dataset, nodeCap, edgeCap, direction, epoch } = get();
    const { signal, token } = begin("nb");
    const key = JSON.stringify(["overview", dataset, nodeCap, edgeCap, direction]);
    set({ nb: { state: "loading", key, value: null, error: null }, branches: [], graphExplore: "overview" });
    try {
      const ov = await archiveApi.overview(dataset, { hub_count: 40, node_cap: nodeCap, edge_cap: edgeCap, direction }, signal);
      if (!isCurrent("nb", token) || get().epoch !== epoch) return;
      const hubs = ov.hubs.slice(0, 12).map((h) => ({ id: h.id, label: h.label }));
      set({
        seeds: hubs,
        nb: { state: ov.nodes.length ? "ready" : "empty", key, value: ov, error: null },
        notice: ov.note,
        graphMode: "before",
      });
    } catch (e) {
      if (isAbort(e) || !isCurrent("nb", token)) return;
      set({ nb: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  dismissNotice: () => set({ notice: null }),

  addSeed: (s) => {
    const seeds = get().seeds;
    if (seeds.some((x) => x.id === s.id)) return;
    if (seeds.length >= SEED_CAP) {
      set({ notice: `At most ${SEED_CAP} seeds; remove one before adding ${s.label ?? s.id}.` });
      return;
    }
    set({ seeds: [...seeds, s] });
    void get().loadNeighborhood();
  },
  removeSeed: (id) => {
    set({ seeds: get().seeds.filter((x) => x.id !== id), selection: get().selection.filter((x) => x !== id) });
    void get().loadNeighborhood();
  },
  clearSeeds: () => {
    set({ seeds: [], selection: [], branches: [] });
    void get().loadNeighborhood();
  },
  isolate: (id, label) => {
    set({ seeds: [{ id, label }], selection: [], branches: [], hidden: [], selectedNode: id });
    void get().loadNeighborhood();
  },
  toggleSelect: (id, additive = true) => {
    const cur = get().selection;
    set({ selection: cur.includes(id) ? cur.filter((x) => x !== id) : additive ? [...cur, id] : [id] });
  },
  setSelection: (ids) => set({ selection: sortedUnique(ids) }),
  setView: (p) => {
    set(p as Partial<State>);
    void get().loadNeighborhood();
  },
  setDisplay: (p) => set(p as Partial<State>),

  loadNeighborhood: async () => {
    const { dataset, seeds, hops, direction, nodeCap, edgeCap, observedRelations, epoch } = get();
    const { signal, token } = begin("nb"); // invalidates any pending neighbourhood before an early return
    if (!seeds.length) {
      set({ nb: idle(), branches: [] });
      return;
    }
    const body = { seeds: seeds.map((s) => s.id), hops, direction, relations: observedRelations.length ? observedRelations : null, node_cap: nodeCap, edge_cap: edgeCap };
    const key = JSON.stringify([dataset, body]);
    set({ nb: { ...get().nb, state: "loading", key, error: null } });
    try {
      const nb = await archiveApi.neighborhood(dataset, body, signal);
      if (!isCurrent("nb", token) || get().epoch !== epoch) return;
      set({ nb: { state: nb.nodes.length ? "ready" : "empty", key, value: nb, error: null } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("nb", token)) return;
      set({ nb: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  applyExpansion: (owner, ex, mode = "replace") => {
    const edges: NbEdge[] = ex.edges.map((e) => ({ id: JSON.stringify([e.source, e.relation, e.target]), source: e.source, target: e.target, relation: e.relation, relation_label: e.relation_label, kind: "observed" }));
    const nodes = ex.nodes.map((n) => ({ ...n, is_seed: false }));
    const prev = get().branches.find((b) => b.owner === owner);
    let mergedNodes = nodes;
    let mergedEdges = edges;
    if (mode === "append" && prev) {
      const nids = new Set(prev.nodes.map((n) => n.id));
      const eids = new Set(prev.edges.map((e) => e.id));
      mergedNodes = [...prev.nodes, ...nodes.filter((n) => !nids.has(n.id))];
      mergedEdges = [...prev.edges, ...edges.filter((e) => !eids.has(e.id))];
    }
    const branches = get().branches.filter((b) => b.owner !== owner);
    set({
      branches: [...branches, { owner, nodes: mergedNodes, edges: mergedEdges, omitted: ex.omitted }],
      hidden: get().hidden.filter((h) => !mergedNodes.some((n) => n.id === h)),
    });
  },
  collapseBranch: (owner) => set({ branches: get().branches.filter((b) => b.owner !== owner) }),
  hideNode: (id) => set({ hidden: sortedUnique([...get().hidden, id]), selectedNode: get().selectedNode === id ? null : get().selectedNode }),
  unhideAll: () => set({ hidden: [] }),
  togglePin: (id) => set({ pinned: get().pinned.includes(id) ? get().pinned.filter((x) => x !== id) : [...get().pinned, id] }),
  savePositions: (p) => set({ positions: { ...get().positions, ...p } }),
  setViewport: (v) => set({ viewport: v }),
  requestFit: () => set({ fitRequest: get().fitRequest + 1 }),
  relayout: () => {
    const keep = new Set(get().pinned);
    set({ positions: Object.fromEntries(Object.entries(get().positions).filter(([k]) => keep.has(k))), fitRequest: get().fitRequest + 1 });
  },
  resetView: () => {
    set({ hops: 1, direction: "both", nodeCap: 60, edgeCap: 120, observedRelations: [], branches: [], hidden: [], pinned: [], positions: {}, selectedNode: null, focus: null, fitRequest: get().fitRequest + 1 });
    void get().loadNeighborhood();
  },

  setScope: (p) => set(p as Partial<State>),
  draftScope: () => {
    const { datasetVersion, scopeMode, seeds, selection, nb, policy, candidateRelations, population, branches, hidden } = get();
    if (!datasetVersion) return null;
    let ids: string[] = [];
    if (scopeMode === "seeds") ids = seeds.map((s) => s.id);
    else if (scopeMode === "selected") ids = selection;
    else {
      if (nb.state !== "ready" || !nb.value) return null; // displayed scope is never silently replaced by seeds
      const shown = new Set([...nb.value.nodes.map((n) => n.id), ...branches.flatMap((b) => b.nodes.map((n) => n.id))]);
      hidden.forEach((h) => shown.delete(h));
      ids = [...shown];
    }
    ids = sortedUnique(ids).slice(0, 200);
    if (!ids.length) return null;
    return { datasetVersion, entityIds: ids, policy, candidateRelationIds: sortedUnique(candidateRelations), population };
  },
  scopeDirty: () => {
    const d = get().draftScope();
    const c = get().committed;
    if (!c) return Boolean(d);
    return !d || scopeKey(d) !== scopeKey(c);
  },
  commitScope: async () => {
    const d = get().draftScope();
    if (!d) return;
    set({ committed: d, candOffset: 0, focus: null, filters: { ...get().filters, touching: null }, graphExplore: "completion", graphMode: "candidates" });
    await get().loadCandidates(0);
  },
  clearScope: () => {
    begin("cand");
    set({ committed: null, cand: idle(), rowsByKey: {}, selectedKey: null, detail: idle(), focus: null });
  },
  loadCandidates: async (offset) => {
    const { committed, dataset, method, candLimit, epoch, filters } = get();
    const { signal, token } = begin("cand");
    if (!committed) return;
    const sq = serverCandidateQuery(filters);
    const key = JSON.stringify([scopeKey(committed), method, offset, candLimit, sq]);
    set({ cand: { state: "loading", key, value: null, error: null }, candOffset: offset });
    try {
      const page = await archiveApi.candidates(committed, dataset, method, offset, candLimit, sq, signal);
      if (!isCurrent("cand", token) || get().epoch !== epoch) return;
      const echo = JSON.stringify([page.dataset_version, page.scope.entities, page.scope.policy, page.scope.relations, page.scope.population]);
      const mine = JSON.stringify([committed.datasetVersion, sortedUnique(committed.entityIds), committed.policy, sortedUnique(committed.candidateRelationIds), committed.population]);
      if (echo !== mine) throw new Error("The archive answered for a different scope; the result was discarded.");
      const rowsByKey = { ...get().rowsByKey };
      for (const r of page.rows) rowsByKey[r.key] = r;
      set({ cand: { state: page.total ? "ready" : "empty", key, value: page, error: null }, rowsByKey });
    } catch (e) {
      if (isAbort(e) || !isCurrent("cand", token)) return;
      set({ cand: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  setMethod: (m) => {
    if (m === get().method) return;
    set({ method: m });
    if (get().committed) void get().loadCandidates(0);
  },
  setFilters: (p) => {
    const next = { ...get().filters, ...p };
    set({ filters: next });
    const serverKeys = ["structural", "semantic", "membership", "arm"] as const;
    if (serverKeys.some((k) => k in p) && get().committed) void get().loadCandidates(0);
  },

  selectCandidate: async (key, origin = "generation", row) => {
    const prev = get().selectedKey;
    if (!key) {
      begin("detail");
      set({ selectedKey: null, detail: idle(), focus: null, selectedEdge: null });
      return;
    }
    const rowsByKey = row ? { ...get().rowsByKey, [key]: row } : get().rowsByKey;
    const isTrack = (o: string) => o === "structuralTrack" || o === "semanticTrack";
    const leaving = isTrack(origin) && !isTrack(get().selectionOrigin) && prev && prev !== key;
    set({
      selectedKey: key, selectionOrigin: origin, rowsByKey, returnKey: leaving ? prev : isTrack(origin) ? get().returnKey : null,
      focus: get().focus?.key === key ? get().focus : null, selectedEdge: key,
    });
    const { dataset, epoch } = get();
    const { signal, token } = begin("detail");
    set({ detail: { state: "loading", key, value: null, error: null } });
    try {
      const [h, r, t] = parseKey(key);
      const d = await archiveApi.candidate(dataset, h, r, t, signal);
      if (!isCurrent("detail", token) || get().epoch !== epoch || get().selectedKey !== key) return;
      if (d.key !== key || (get().datasetVersion && d.dataset_version !== get().datasetVersion)) throw new Error("Evidence answer does not match the selected triple; discarded.");
      set({ detail: { state: "ready", key, value: d, error: null }, rowsByKey: { ...get().rowsByKey, [key]: d } }); // full recorded row (membership, ranks, tracks)
    } catch (e) {
      if (isAbort(e) || !isCurrent("detail", token)) return;
      set({ detail: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  backToSelection: () => {
    const k = get().returnKey;
    set({ returnKey: null, tray: get().stage === "refinement" ? "session" : "candidates" });
    void get().selectCandidate(k, "generation");
  },
  focusEvidence: (source, index) => {
    const d = get().detail.value;
    if (!d) return;
    const edges = ((source === "rule" ? d.rule_evidence.observed_paths?.paths[index]?.edges : d.cluster_evidence.witnesses[index]?.edges) ?? []) as [string, string, string][];
    if (!edges.length) return;
    set({ focus: { key: d.key, source, index, edges, nodes: [...new Set(edges.flatMap((e) => [e[0], e[2]]))] } });
  },
  clearFocus: () => set({ focus: null }),
  selectNode: (id) => set({ selectedNode: id }),
  selectEdge: (id) => set({ selectedEdge: id }),

  decide: async (triple, decision, corrected, note) => {
    const s = get().session;
    if (!s || get().pendingWrite) return false;
    set({ pendingWrite: true, sessionError: null });
    try {
      const out = await archiveApi.decide(s.id, { triple, decision, corrected, note, expected_revision: s.revision });
      if (get().session?.id !== s.id) return false;
      set({ session: out });
      return true;
    } catch (e) {
      set({ sessionError: errText(e) });
      if (e instanceof ApiError && e.status === 409) void refreshSession(s.id);
      return false;
    } finally {
      set({ pendingWrite: false });
    }
  },
  undo: async () => {
    const s = get().session;
    if (!s || get().pendingWrite) return;
    set({ pendingWrite: true, sessionError: null });
    try {
      const out = await archiveApi.undo(s.id, s.revision);
      if (get().session?.id === s.id) set({ session: out });
    } catch (e) {
      set({ sessionError: errText(e) });
    } finally {
      set({ pendingWrite: false });
    }
  },
  resetSession: async () => {
    const s = get().session;
    if (!s || get().pendingWrite) return;
    set({ pendingWrite: true, sessionError: null });
    try {
      const out = await archiveApi.reset(s.id, s.revision);
      if (get().session?.id === s.id) set({ session: out });
    } catch (e) {
      set({ sessionError: errText(e) });
    } finally {
      set({ pendingWrite: false });
    }
  },
  newSession: async () => {
    const v = get().datasetVersion;
    if (!v) return;
    storageSet("session", tabKey(get().archiveId, v), null);
    await openSession(v, get().epoch, { forceNew: true });
  },
  resumeLastSession: async () => {
    const v = get().datasetVersion;
    if (!v) return;
    const last = storageGet("local", lastKey(get().archiveId, v));
    if (last) await openSession(v, get().epoch, { resume: last });
  },

  openTrack: async (kind, filter, offset) => {
    const f = filter ?? (get().track.kind === kind ? get().track.filter : "all");
    const off = offset ?? 0;
    const { dataset, epoch } = get();
    const { signal, token } = begin("track");
    const key = JSON.stringify([dataset, kind, f, off]);
    set({ track: { kind, filter: f, offset: off, page: { state: "loading", key, value: null, error: null } } });
    try {
      const page = await archiveApi.recordedTrack(dataset, kind, f, off, 25, signal);
      if (!isCurrent("track", token) || get().epoch !== epoch) return;
      set({ track: { kind, filter: f, offset: off, page: { state: page.state === "missing" || !page.total ? "empty" : "ready", key, value: page, error: null } } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("track", token)) return;
      set({ track: { kind, filter: f, offset: off, page: { state: "error", key, value: null, error: errText(e) } } });
    }
  },

  loadAdaptationList: async () => {
    const ds = get().dataset;
    const { signal, token } = begin("adaptList");
    set({ adaptList: { ...idle(), state: "loading", key: ds } });
    try {
      const l = await archiveApi.adaptationRecords(ds, signal);
      if (!isCurrent("adaptList", token)) return;
      set({ adaptList: { state: l.records.length ? "ready" : "empty", key: ds, value: l, error: null } });
      if (l.records.length && !get().adaptId && l.default) void get().selectRecord(l.default);
      else if (!l.records.length) set({ adaptId: null, adaptRecord: idle(), probes: idle() });
    } catch (e) {
      if (isAbort(e) || !isCurrent("adaptList", token)) return;
      set({ adaptList: { state: "error", key: ds, value: null, error: errText(e) } });
    }
  },
  selectRecord: async (id) => {
    const { signal, token } = begin("adapt");
    set({ adaptId: id, adaptRecord: { state: "loading", key: id, value: null, error: null }, probes: idle(), probeQuery: { sort: "abs_delta", label: "all", offset: 0 } });
    try {
      const r = await archiveApi.adaptationRecord(id, signal);
      if (!isCurrent("adapt", token)) return;
      set({ adaptRecord: { state: "ready", key: id, value: r, error: null } });
      if (r.level === "candidate") void get().loadProbes({});
    } catch (e) {
      if (isAbort(e) || !isCurrent("adapt", token)) return;
      set({ adaptRecord: { state: "error", key: id, value: null, error: errText(e) } });
    }
  },
  loadProbes: async (q) => {
    const id = get().adaptId;
    if (!id) return;
    const pq = { ...get().probeQuery, ...q };
    const { signal, token } = begin("probes");
    const key = JSON.stringify([id, pq]);
    set({ probeQuery: pq, probes: { state: "loading", key, value: null, error: null } });
    try {
      const p = await archiveApi.probes(id, pq.sort, pq.label, pq.offset, 20, signal);
      if (!isCurrent("probes", token)) return;
      set({ probes: { state: p.rows.length ? "ready" : "empty", key, value: p, error: null } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("probes", token)) return;
      set({ probes: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  loadEvaluation: async () => {
    const { signal, token } = begin("eval");
    set({ evaluation: { ...idle(), state: "loading" } });
    try {
      const v = await archiveApi.evaluation(signal);
      if (!isCurrent("eval", token)) return;
      set({ evaluation: { state: "ready", key: "eval", value: v, error: null } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("eval", token)) return;
      set({ evaluation: { state: "error", key: null, value: null, error: errText(e) } });
    }
  },
}));

async function openSession(datasetVersion: string, epoch: number, opts: { resume?: string; forceNew?: boolean } = {}) {
  const st = useIcde.getState();
  const { signal, token } = begin("session");
  const resume = opts.forceNew ? null : opts.resume ?? storageGet("session", tabKey(st.archiveId, datasetVersion));
  useIcde.setState({ sessionState: "loading", sessionError: null });
  try {
    const s = await archiveApi.createSession(st.dataset, resume, signal);
    const now = useIcde.getState();
    if (!isCurrent("session", token) || now.epoch !== epoch || now.datasetVersion !== datasetVersion) return;
    if (s.dataset_version !== datasetVersion) throw new Error("Session belongs to another dataset version; discarded.");
    storageSet("session", tabKey(now.archiveId, datasetVersion), s.id);
    storageSet("local", lastKey(now.archiveId, datasetVersion), s.id);
    useIcde.setState({ session: s, sessionState: "ready" });
  } catch (e) {
    if (isAbort(e) || !isCurrent("session", token)) return;
    useIcde.setState({ sessionState: "error", sessionError: errText(e) });
  }
}

async function refreshSession(sid: string) {
  try {
    const s = await archiveApi.createSession(useIcde.getState().dataset, sid);
    if (useIcde.getState().session?.id === sid) useIcde.setState({ session: s });
  } catch {
    /* the error message is already shown */
  }
}

/** Session/source display filters on the already server-filtered page (never re-ranked). */
export function filteredRows(st: Pick<State, "cand" | "filters" | "session">): ArchivedRow[] {
  const rows = st.cand.value?.rows ?? [];
  const f = st.filters;
  const decided = new Set((st.session?.decisions ?? []).map((d) => JSON.stringify(d.triple)));
  return rows.filter((r) => {
    if (f.source === "l0" && !(r.source_support.l0 && !r.source_support.l1)) return false;
    if (f.source === "l1" && !(r.source_support.l1 && !r.source_support.l0)) return false;
    if (f.source === "both" && !(r.source_support.l0 && r.source_support.l1)) return false;
    if (f.review === "decided" && !decided.has(r.key)) return false;
    if (f.review === "undecided" && decided.has(r.key)) return false;
    if (f.touching && r.head !== f.touching && r.tail !== f.touching) return false;
    return true;
  });
}
