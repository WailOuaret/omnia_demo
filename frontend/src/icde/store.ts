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
  type ComparisonRow,
  type ComparisonSummary,
  type ComparisonTab,
  type DatasetDetail,
  type DatasetItem,
  type Decision,
  type EvaluationSummary,
  type ExpansionPage,
  type Health,
  type IncidenceCounts,
  type NbNode,
  type Neighborhood,
  type OverlayResponse,
  type ProbePage,
  type RecordedTrackPage,
  type Scope,
  type Session,
} from "./archiveTypes";
import { DEFAULT_OVERLAY_K, SCOPE_CAP, SEED_CAP as CFG_SEED_CAP, VIEW_DEFAULTS, VIEW_HISTORY_CAP } from "./graphConfig";
import { collapseOwner, displayedScopeIds, loadedObserved, mergeExpansionPage, selectObserved, type ExpansionBranch, type GraphMode, type ObservedSelection, type XY } from "./selectors";

export type Stage = "generation" | "structural" | "semantic" | "refinement";
export const STAGES: Stage[] = ["generation", "structural", "semantic", "refinement"];
export type Page = "workspace" | "evaluation" | "summary";
export type CompareView = "original-vs-refined" | "omnia-vs-plus";
export type Guide = { scenario: 1 | 2; step: number; note?: string };
export type Tray = "candidates" | "structuralTrack" | "semanticTrack" | "session" | "adaptation" | "s7";
export type ExploreMode = "free" | "guided";
export type GraphExplore = "overview" | "entity" | "completion";
export type Req<T> = { state: "idle" | "loading" | "ready" | "empty" | "error"; key: string | null; value: T | null; error: string | null };
const idle = <T,>(): Req<T> => ({ state: "idle", key: null, value: null, error: null });

export type Seed = { id: string; label: string | null };
export type Focus = { key: string; source: "rule" | "cluster"; index: number; edges: [string, string, string][]; nodes: string[] };
export type ViewSnapshot = {
  seeds: Seed[];
  hops: 1 | 2 | 3;
  direction: "in" | "out" | "both";
  nodeCap: number;
  edgeCap: number;
  observedRelations: string[];
  branches: ExpansionBranch[];
  retained: NbNode[];
  hidden: string[];
  pinned: string[];
  positions: Record<string, XY>;
  viewport: { x: number; y: number; zoom: number } | null;
  label: string;
};
/** Identity of an expansion request; a page is applied only if all of it still matches the workspace. */
export type ExpansionCtx = { epoch: number; dataset: string; datasetVersion: string; owner: string; queryKey: string };

export const SEED_CAP = CFG_SEED_CAP;
/** Fallback only for guided deep-links that omit a dataset; ordinary free entry starts empty. */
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
  branches: ExpansionBranch[];
  retained: NbNode[];
  viewHistory: ViewSnapshot[];
  nodeCounts: Req<IncidenceCounts>;
  hidden: string[];
  pinned: string[];
  positions: Record<string, XY>;
  viewport: { x: number; y: number; zoom: number } | null;
  fitRequest: number;
  /** Optional nodes the next explicit fit should frame (evidence focus, return to region). */
  fitTarget: string[] | null;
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
  /** Explicit reveal of structural/semantic assessment panels (progressive disclosure). */
  revealStructural: boolean;
  revealSemantic: boolean;
  cand: Req<CandidatePage>;
  overlay: Req<OverlayResponse>;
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
  sessionToken: string | null;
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
  guide: Guide | null;
  summary: Req<ComparisonSummary>;
  summaryQuery: { tab: ComparisonTab; offset: number; q: string };
  summaryCompare: CompareView;
  summaryDiffOnly: boolean;
  summaryLayout: "split" | "overlay";
  summaryReveal: ComparisonRow | null;
  /** The summary panes share one camera, separate from the workspace camera (opening the summary never moves the workspace view). */
  summaryViewport: { x: number; y: number; zoom: number } | null;
  summaryFit: number;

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
  recenter: (id: string, label: string | null, keepPinned?: boolean) => void;
  back: () => void;
  toggleSelect: (id: string, additive?: boolean) => void;
  setSelection: (ids: string[]) => void;
  setView: (p: Partial<Pick<State, "hops" | "direction" | "nodeCap" | "edgeCap" | "observedRelations">>) => void;
  setDisplay: (p: Partial<Pick<State, "graphMode" | "labelsOn" | "overlayK" | "compareLayout">>) => void;
  loadNeighborhood: () => Promise<void>;
  applyExpansionPage: (ctx: ExpansionCtx, page: ExpansionPage, accept: Set<string>) => { ok: boolean; reason?: string };
  collapseBranch: (owner: string) => void;
  observedSelection: () => ObservedSelection;
  loadNodeCounts: (revision: string, nodes: string[], edges: [string, string, string][]) => Promise<void>;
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
  scopeConflict: () => string | null;
  loadOverlay: () => Promise<void>;
  exportSession: (format: "json" | "csv") => Promise<void>;
  scopeDirty: () => boolean;
  commitScope: () => Promise<void>;
  clearScope: () => void;
  loadCandidates: (offset: number) => Promise<void>;
  setMethod: (m: "compare" | "A0" | "V1") => void;
  setFilters: (p: Partial<State["filters"]>) => void;
  setRevealStructural: (v: boolean) => void;
  setRevealSemantic: (v: boolean) => void;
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
  setGuide: (g: Guide | null) => void;
  fitTo: (ids: string[]) => void;
  showEvidence: () => boolean;
  returnToRegion: () => void;
  openSummary: () => void;
  loadSummary: (q?: Partial<State["summaryQuery"]>) => Promise<void>;
  setSummaryView: (p: Partial<Pick<State, "summaryCompare" | "summaryDiffOnly" | "summaryLayout">>) => void;
  revealRow: (row: ComparisonRow | null) => void;
  setSummaryViewport: (v: { x: number; y: number; zoom: number }) => void;
  requestSummaryFit: () => void;
  exportComparison: (format: "json" | "csv") => Promise<void>;
};

// ------------------------------------------------------------------ request discipline
type Op = "boot" | "ds" | "nb" | "cand" | "overlay" | "counts" | "detail" | "track" | "adaptList" | "adapt" | "probes" | "eval" | "session" | "summary";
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
  for (const k of ["ds", "nb", "cand", "overlay", "counts", "detail", "track", "probes", "session", "summary"] as Op[]) {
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
    page: p.get("page") === "evaluation" ? "evaluation" : "workspace", // the summary needs a confirmed region: never restored from a URL
    exploreMode: explore,
    graphExplore,
  };
}
export function syncUrl(s: { dataset: string; stage: Stage; page: Page; exploreMode: ExploreMode; graphExplore: GraphExplore }) {
  const p = new URLSearchParams(window.location.search);
  p.set("icde", "1");
  if (s.dataset) p.set("dataset", s.dataset);
  else p.delete("dataset");
  p.set("stage", s.stage);
  p.set("explore", s.exploreMode);
  p.set("graph", s.graphExplore);
  if (s.page === "evaluation" || s.page === "summary") p.set("page", s.page);
  else p.delete("page");
  const next = `${window.location.pathname}?${p.toString()}`;
  if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, "", next);
}
const tabKey = (a: string | null, v: string) => `omnia.icde.v31.session.${a}.${v}`;
const lastKey = (a: string | null, v: string) => `omnia.icde.v31.last.${a}.${v}`;
type Owned = { id: string; token: string };
function readOwned(kind: "session" | "local", k: string): Owned | null {
  try {
    const v = JSON.parse(storageGet(kind, k) ?? "null") as unknown;
    return v && typeof v === "object" && typeof (v as Owned).id === "string" && typeof (v as Owned).token === "string" ? (v as Owned) : null;
  } catch {
    return null;
  }
}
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
  dataset: init.dataset ?? "",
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
  retained: [],
  viewHistory: [],
  nodeCounts: idle(),
  hidden: [],
  pinned: [],
  positions: {},
  viewport: null,
  fitRequest: 0,
  fitTarget: null,
  graphMode: "candidates",
  labelsOn: false,
  overlayK: DEFAULT_OVERLAY_K,
  compareLayout: "overlay",
  scopeMode: "seeds",
  policy: "head",
  candidateRelations: [],
  population: "global_topB",
  committed: null,
  method: "V1",
  revealStructural: false,
  revealSemantic: false,
  cand: idle(),
  overlay: idle(),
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
  sessionToken: null,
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
  guide: null,
  summary: idle(),
  summaryQuery: { tab: "added", offset: 0, q: "" },
  summaryCompare: "original-vs-refined",
  summaryDiffOnly: false,
  summaryLayout: "split",
  summaryReveal: null,
  summaryViewport: null,
  summaryFit: 0,

  boot: async () => {
    if (get().bootState === "loading" || get().bootState === "ready") return; // idempotent under StrictMode
    const { signal, token } = begin("boot");
    set({ bootState: "loading", bootError: null });
    try {
      const [health, cat] = await Promise.all([archiveApi.health(signal), archiveApi.datasets(signal)]);
      if (!isCurrent("boot", token)) return;
      set({ health, datasets: cat.datasets, archiveId: cat.archive_id, bootState: "ready" });
      // Ordinary free entry starts empty (no default dataset). Explicit URL/deep-link datasets still open.
      const want = get().dataset;
      if (want && cat.datasets.some((d) => d.id === want)) await get().openDataset(want, { reload: true });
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
      dataset: ds, epoch, datasetVersion: null, detailDs: { ...idle(), state: "loading" }, seeds: [], selection: [], observedRelations: [], nb: idle(), branches: [], retained: [], viewHistory: [],
      nodeCounts: idle(), hidden: [], pinned: [], positions: {}, viewport: null, committed: null, cand: idle(), overlay: idle(), candOffset: 0, rowsByKey: {}, selectedKey: null, returnKey: null,
      detail: idle(), focus: null, selectedNode: null, selectedEdge: null, session: null, sessionToken: null, sessionState: "idle", sessionError: null, pendingWrite: false, candidateRelations: [],
      track: { kind: "structural", filter: "all", offset: 0, page: idle() },
      notice: null, filters: emptyFilters(), adaptList: idle(), adaptId: null, adaptRecord: idle(), probes: idle(),
      summary: idle(), summaryReveal: null, summaryQuery: { tab: "added", offset: 0, q: "" }, page: get().page === "summary" ? "workspace" : get().page, fitTarget: null,
      graphExplore: get().graphExplore === "overview" ? "overview" : "entity",
      revealStructural: false, revealSemantic: false,
    });
    const { signal, token } = begin("ds");
    const item = get().datasets.find((d) => d.id === ds);
    if (item?.availability.integrity.status === "FAILED") {
      set({ detailDs: { state: "error", key: ds, value: null, error: `${ds} failed its integrity check: ${item.availability.integrity.problems.join("; ")}` } });
      return;
    }
    try {
      const detail = await archiveApi.dataset(ds, signal);
      if (!isCurrent("ds", token) || get().epoch !== epoch) return;
      set({
        datasetVersion: detail.dataset_version,
        detailDs: { state: "ready", key: ds, value: detail, error: null },
        revealStructural: false,
        revealSemantic: false,
      });
      void openSession(detail.dataset_version, epoch);
      void get().loadAdaptationList();
      // Progressive disclosure: never auto-select an entity or candidate.
      if (get().graphExplore === "overview") await get().loadOverview();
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
    set({ stage: s, page: "workspace", tray, summaryReveal: null });
  },
  setRevealStructural: (v) => set({ revealStructural: v }),
  setRevealSemantic: (v) => set({ revealSemantic: v }),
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
    set({ nb: { state: "loading", key, value: null, error: null }, branches: [], retained: [], graphExplore: "overview" });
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
    pushHistory("clear seeds");
    set({ seeds: [], selection: [], branches: [], retained: [] });
    void get().loadNeighborhood();
  },
  isolate: (id, label) => {
    // view only: the committed candidate scope, the archive and the session are untouched
    pushHistory("isolate");
    set({ seeds: [{ id, label }], selection: [], branches: [], retained: [], hidden: [], selectedNode: id, hops: 1 });
    void get().loadNeighborhood();
  },
  recenter: (id, label, keepPinned = false) => {
    pushHistory("recenter");
    const st = get();
    const keep = keepPinned ? loadedObserved(st.nb.value, st.branches, st.retained).nodes.filter((n) => st.pinned.includes(n.id) && n.id !== id) : [];
    set({
      seeds: [{ id, label }], selection: [], branches: [], retained: keep, hidden: [], selectedNode: id, hops: 1,
      pinned: keepPinned ? st.pinned : [], positions: keepPinned ? Object.fromEntries(Object.entries(st.positions).filter(([k]) => st.pinned.includes(k))) : {}, viewport: null,
    });
    void get().loadNeighborhood();
  },
  back: () => {
    const h = get().viewHistory;
    const snap = h[h.length - 1];
    if (!snap) return;
    const { label: _l, ...rest } = snap;
    void _l;
    set({ ...rest, viewHistory: h.slice(0, -1), focus: null });
    void get().loadNeighborhood();
  },
  toggleSelect: (id, additive = true) => {
    const cur = get().selection;
    set({ selection: cur.includes(id) ? cur.filter((x) => x !== id) : additive ? [...cur, id] : [id] });
  },
  setSelection: (ids) => set({ selection: sortedUnique(ids) }),
  setView: (p) => {
    pushHistory("view settings");
    set(p as Partial<State>);
    void get().loadNeighborhood();
  },
  setDisplay: (p) => {
    const k = get().overlayK;
    set(p as Partial<State>);
    if ("overlayK" in p && p.overlayK !== k && get().committed) void get().loadOverlay();
  },

  loadNeighborhood: async () => {
    const { dataset, seeds, hops, direction, nodeCap, edgeCap, observedRelations, epoch } = get();
    const { signal, token } = begin("nb"); // invalidates any pending neighbourhood before an early return
    if (!seeds.length) {
      set({ nb: idle(), branches: [], retained: [] });
      return;
    }
    const body = { seeds: seeds.map((s) => s.id), hops, direction, relations: observedRelations.length ? observedRelations : null, node_cap: nodeCap, edge_cap: edgeCap };
    const key = JSON.stringify([dataset, body]);
    set({ nb: { ...get().nb, state: "loading", key, error: null } });
    try {
      const nb = await archiveApi.neighborhood(dataset, { ...body, dataset_version: get().datasetVersion ?? undefined }, signal);
      if (!isCurrent("nb", token) || get().epoch !== epoch) return;
      if (get().datasetVersion && nb.dataset_version !== get().datasetVersion) throw new Error("The neighbourhood belongs to another dataset version; discarded.");
      // expansions whose owner left the explored graph are pruned (pinned nodes stay, labelled as retained)
      const cur = get();
      const pr = collapseOwner(new Set([...nb.nodes.map((n) => n.id), ...cur.retained.map((n) => n.id)]), cur.branches, "\u0000", new Set([...cur.pinned, ...cur.seeds.map((x) => x.id)]));
      set({ nb: { state: nb.nodes.length ? "ready" : "empty", key, value: nb, error: null }, branches: pr.branches, retained: [...cur.retained.filter((r) => !pr.retained.some((x) => x.id === r.id)), ...pr.retained] });
    } catch (e) {
      if (isAbort(e) || !isCurrent("nb", token)) return;
      set({ nb: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  applyExpansionPage: (ctx, page, accept) => {
    const st = get();
    if (ctx.epoch !== st.epoch || ctx.dataset !== st.dataset || ctx.datasetVersion !== st.datasetVersion) return { ok: false, reason: "The dataset changed while the page was loading; nothing was added." };
    if (page.dataset_version !== ctx.datasetVersion || page.node !== ctx.owner || page.query_fingerprint !== ctx.queryKey) return { ok: false, reason: "The page does not match the open expansion; nothing was added." };
    const present = loadedObserved(st.nb.value, st.branches, st.retained).nodes.some((n) => n.id === ctx.owner);
    if (!present) return { ok: false, reason: "The expanded node is no longer in the graph; nothing was added." };
    if (!accept.size) return { ok: true };
    pushHistory("expand");
    const branches = mergeExpansionPage(st.branches, ctx.owner, page, accept);
    const added = new Set(page.edges.filter((e) => accept.has(JSON.stringify([e.source, e.relation, e.target]))).flatMap((e) => [e.source, e.target]));
    set({ branches, hidden: st.hidden.filter((h) => !added.has(h)) });
    return { ok: true };
  },
  collapseBranch: (owner) => {
    const st = get();
    pushHistory("collapse");
    const r = collapseOwner(new Set([...(st.nb.value?.nodes ?? []).map((n) => n.id), ...st.retained.map((n) => n.id)]), st.branches, owner, new Set([...st.pinned, ...st.seeds.map((x) => x.id)]));
    set({ branches: r.branches, retained: [...st.retained.filter((x) => !r.retained.some((y) => y.id === x.id)), ...r.retained] });
  },
  observedSelection: () => {
    const st = get();
    return selectObserved(loadedObserved(st.nb.value, st.branches, st.retained), { hidden: new Set(st.hidden), protectedIds: new Set([...st.pinned, ...st.seeds.map((x) => x.id)]) });
  },
  loadNodeCounts: async (revision, nodes, edges) => {
    const { dataset, datasetVersion, direction, observedRelations, epoch } = get();
    if (!datasetVersion || !nodes.length) return;
    if (get().nodeCounts.key === revision && get().nodeCounts.state !== "error") return;
    const { signal, token } = begin("counts");
    set({ nodeCounts: { ...get().nodeCounts, state: "loading", key: revision } });
    try {
      const r = await archiveApi.incidenceCounts(dataset, { nodes, visible_edges: edges, direction, relations: observedRelations.length ? observedRelations : null, dataset_version: datasetVersion }, signal);
      if (!isCurrent("counts", token) || get().epoch !== epoch) return;
      set({ nodeCounts: { state: "ready", key: revision, value: r, error: null } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("counts", token)) return;
      set({ nodeCounts: { state: "error", key: revision, value: null, error: errText(e) } });
    }
  },
  hideNode: (id) => set({ hidden: sortedUnique([...get().hidden, id]), selectedNode: get().selectedNode === id ? null : get().selectedNode }),
  unhideAll: () => set({ hidden: [] }),
  togglePin: (id) => set({ pinned: get().pinned.includes(id) ? get().pinned.filter((x) => x !== id) : [...get().pinned, id] }),
  savePositions: (p) => set({ positions: { ...get().positions, ...p } }),
  setViewport: (v) => set({ viewport: v }),
  requestFit: () => set({ fitRequest: get().fitRequest + 1, fitTarget: null }),
  relayout: () => {
    const keep = new Set(get().pinned);
    set({ positions: Object.fromEntries(Object.entries(get().positions).filter(([k]) => keep.has(k))), fitRequest: get().fitRequest + 1 });
  },
  resetView: () => {
    // exploration only: seeds, committed scope and review decisions are kept
    pushHistory("reset view");
    set({ ...VIEW_DEFAULTS, observedRelations: [], branches: [], retained: [], hidden: [], pinned: [], positions: {}, selectedNode: null, focus: null, fitRequest: get().fitRequest + 1 });
    void get().loadNeighborhood();
  },

  setScope: (p) => set(p as Partial<State>),
  draftScope: () => {
    const { datasetVersion, policy, candidateRelations, population } = get();
    if (!datasetVersion) return null;
    const ids = scopeIds(get());
    if (!ids || !ids.length || ids.length > SCOPE_CAP) return null; // never silently truncated
    return { datasetVersion, entityIds: ids, policy, candidateRelationIds: sortedUnique(candidateRelations), population };
  },
  scopeConflict: () => {
    const ids = scopeIds(get());
    return ids && ids.length > SCOPE_CAP ? `${ids.length} entities are selected; the archive scope holds at most ${SCOPE_CAP}. Reduce the selection.` : null;
  },
  loadOverlay: async () => {
    const { committed, dataset, method, overlayK, epoch, filters } = get();
    const { signal, token } = begin("overlay");
    if (!committed) {
      set({ overlay: idle() });
      return;
    }
    const sq = serverCandidateQuery(filters);
    const key = JSON.stringify([scopeKey(committed), method, overlayK, sq]);
    set({ overlay: { ...get().overlay, state: "loading", key, error: null } });
    try {
      const ov = await archiveApi.overlay(committed, dataset, method, overlayK, sq, signal);
      if (!isCurrent("overlay", token) || get().epoch !== epoch) return;
      const echo = JSON.stringify([ov.dataset_version, ov.scope.entities, ov.scope.policy, ov.scope.relations, ov.scope.population]);
      const mine = JSON.stringify([committed.datasetVersion, sortedUnique(committed.entityIds), committed.policy, sortedUnique(committed.candidateRelationIds), committed.population]);
      if (echo !== mine || ov.k !== overlayK || ov.method !== method) throw new Error("The archive answered the overlay for a different scope; discarded.");
      set({ overlay: { state: ov.rows.length ? "ready" : "empty", key, value: ov, error: null } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("overlay", token)) return;
      set({ overlay: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  exportSession: async (format) => {
    const { session, sessionToken, dataset } = get();
    if (!session || !sessionToken) return;
    try {
      await archiveApi.exportSession(session.id, sessionToken, format, dataset);
    } catch (e) {
      set({ sessionError: errText(e) });
    }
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
    const prev = get().committed;
    const replaced = !prev || scopeKey(prev) !== scopeKey(d);
    begin("summary");
    set({
      committed: d, candOffset: 0, focus: null, filters: { ...get().filters, touching: null }, graphExplore: "completion", graphMode: "candidates", summary: idle(), summaryReveal: null,
      // a replaced scope clears the stale selection (it is revalidated only if re-selected in the new scope)
      ...(replaced ? { selectedKey: null, detail: idle(), selectedEdge: null } : {}),
    });
    void get().loadOverlay();
    await get().loadCandidates(0);
  },
  clearScope: () => {
    begin("cand");
    begin("overlay");
    begin("summary");
    set({ committed: null, cand: idle(), overlay: idle(), rowsByKey: {}, selectedKey: null, detail: idle(), focus: null, summary: idle(), summaryReveal: null, page: get().page === "summary" ? "workspace" : get().page });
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
    if (get().committed) {
      void get().loadOverlay();
      void get().loadCandidates(0);
    }
  },
  setFilters: (p) => {
    const next = { ...get().filters, ...p };
    set({ filters: next });
    const serverKeys = ["structural", "semantic", "membership", "arm"] as const; // text reloads on blur
    if (serverKeys.some((k) => k in p) && get().committed) {
      void get().loadOverlay();
      void get().loadCandidates(0);
    }
  },

  selectCandidate: async (key, origin = "generation", row) => {
    const prev = get().selectedKey;
    if (!key) {
      begin("detail");
      set({ selectedKey: null, detail: idle(), focus: null, selectedEdge: null, revealStructural: false, revealSemantic: false });
      return;
    }
    const rowsByKey = row ? { ...get().rowsByKey, [key]: row } : get().rowsByKey;
    const isTrack = (o: string) => o === "structuralTrack" || o === "semanticTrack";
    const leaving = isTrack(origin) && !isTrack(get().selectionOrigin) && prev && prev !== key;
    const switched = prev !== key;
    set({
      selectedKey: key, selectionOrigin: origin, rowsByKey, returnKey: leaving ? prev : isTrack(origin) ? get().returnKey : null,
      focus: get().focus?.key === key ? get().focus : null, selectedEdge: key,
      revealStructural: switched ? false : get().revealStructural,
      revealSemantic: switched ? false : get().revealSemantic,
    });
    const { dataset, epoch } = get();
    if (!dataset) return;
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
    const tk = get().sessionToken;
    if (!s || !tk || get().pendingWrite) return false;
    set({ pendingWrite: true, sessionError: null });
    try {
      const out = await archiveApi.decide(s.id, tk, { triple, decision, corrected, note, expected_revision: s.revision });
      if (get().session?.id !== s.id) return false;
      set({ session: out });
      return true;
    } catch (e) {
      set({ sessionError: errText(e) });
      if (e instanceof ApiError && e.status === 409) void refreshSession(s.id, tk);
      return false;
    } finally {
      set({ pendingWrite: false });
    }
  },
  undo: async () => {
    const s = get().session;
    const tk = get().sessionToken;
    if (!s || !tk || get().pendingWrite) return;
    set({ pendingWrite: true, sessionError: null });
    try {
      const out = await archiveApi.undo(s.id, tk, s.revision);
      if (get().session?.id === s.id) set({ session: out });
    } catch (e) {
      set({ sessionError: errText(e) });
    } finally {
      set({ pendingWrite: false });
    }
  },
  resetSession: async () => {
    const s = get().session;
    const tk = get().sessionToken;
    if (!s || !tk || get().pendingWrite) return;
    set({ pendingWrite: true, sessionError: null });
    try {
      const out = await archiveApi.reset(s.id, tk, s.revision);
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
    const last = readOwned("local", lastKey(get().archiveId, v));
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
  setGuide: (g) => set({ guide: g, exploreMode: g ? "guided" : get().exploreMode }),
  fitTo: (ids) => set({ fitRequest: get().fitRequest + 1, fitTarget: ids.length ? [...new Set(ids)] : null }),
  showEvidence: () => {
    const d = get().detail.value;
    if (!d || d.key !== get().selectedKey) return false;
    const hasRule = (d.rule_evidence.observed_paths?.paths.length ?? 0) > 0;
    const hasCluster = d.cluster_evidence.witnesses.length > 0;
    if (!hasRule && !hasCluster) return false;
    get().focusEvidence(hasRule ? "rule" : "cluster", 0);
    const f = get().focus;
    if (f) get().fitTo([...f.nodes, d.head, d.tail]); // the user asked to see the path: frame it (layout is unchanged)
    return Boolean(f);
  },
  returnToRegion: () => {
    set({ focus: null });
    const ids = get().committed?.entityIds ?? get().seeds.map((x) => x.id);
    get().fitTo(ids.slice(0, 60));
  },
  openSummary: () => {
    if (!get().committed) {
      set({ notice: "Confirm a graph region with Explore candidate triples before opening the completion summary." });
      return;
    }
    set({ page: "summary", summaryReveal: null, summaryQuery: { tab: "added", offset: 0, q: "" }, summaryViewport: null });
    void get().loadSummary({ tab: "added", offset: 0, q: "" });
  },
  loadSummary: async (q) => {
    const { committed, dataset, epoch, session, sessionToken, archiveId } = get();
    const sq = { ...get().summaryQuery, ...(q ?? {}) };
    const { signal, token } = begin("summary");
    if (!committed) {
      set({ summary: idle(), summaryQuery: sq });
      return;
    }
    const key = JSON.stringify([scopeKey(committed), session?.id ?? null, session?.revision ?? null, sq]);
    set({ summaryQuery: sq, summary: { ...get().summary, state: "loading", key, error: null } });
    try {
      const v = await archiveApi.comparisonSummary(
        dataset,
        committed,
        { tab: sq.tab, offset: sq.offset, limit: 20, q: sq.q.trim() || null, session: session && sessionToken ? { id: session.id, token: sessionToken } : null, archiveId },
        signal,
      );
      if (!isCurrent("summary", token) || get().epoch !== epoch) return;
      const echo = JSON.stringify([v.dataset_version, v.scope.entities, v.scope.policy, v.scope.relations, v.scope.population]);
      const mine = JSON.stringify([committed.datasetVersion, sortedUnique(committed.entityIds), committed.policy, sortedUnique(committed.candidateRelationIds), committed.population]);
      if (echo !== mine) throw new Error("The archive answered the summary for a different region; discarded.");
      set({ summary: { state: "ready", key, value: v, error: null } });
    } catch (e) {
      if (isAbort(e) || !isCurrent("summary", token)) return;
      set({ summary: { state: "error", key, value: null, error: errText(e) } });
    }
  },
  setSummaryView: (p) => set(p as Partial<State>),
  revealRow: (row) => set({ summaryReveal: row }),
  setSummaryViewport: (v) => set({ summaryViewport: v }),
  requestSummaryFit: () => set({ summaryFit: get().summaryFit + 1 }),
  exportComparison: async (format) => {
    const { committed, session, sessionToken, dataset, archiveId } = get();
    if (!committed || !session || !sessionToken) return;
    try {
      await archiveApi.exportComparison(dataset, committed, { id: session.id, token: sessionToken }, archiveId, format);
    } catch (e) {
      set({ sessionError: errText(e) });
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

async function openSession(datasetVersion: string, epoch: number, opts: { resume?: Owned; forceNew?: boolean } = {}) {
  const st = useIcde.getState();
  const { signal, token } = begin("session");
  const resume = opts.forceNew ? null : opts.resume ?? readOwned("session", tabKey(st.archiveId, datasetVersion));
  useIcde.setState({ sessionState: "loading", sessionError: null });
  try {
    const s = await archiveApi.createSession(st.dataset, resume, signal);
    const now = useIcde.getState();
    if (!isCurrent("session", token) || now.epoch !== epoch || now.datasetVersion !== datasetVersion) return;
    if (s.dataset_version !== datasetVersion) throw new Error("Session belongs to another dataset version; discarded.");
    const owner = s.token ?? (resume && resume.id === s.id ? resume.token : null);
    if (!owner) throw new Error("The archive did not return a session credential; start a new session.");
    const rec = JSON.stringify({ id: s.id, token: owner });
    storageSet("session", tabKey(now.archiveId, datasetVersion), rec);
    storageSet("local", lastKey(now.archiveId, datasetVersion), rec);
    useIcde.setState({ session: { ...s, token: undefined }, sessionToken: owner, sessionState: "ready" });
  } catch (e) {
    if (isAbort(e) || !isCurrent("session", token)) return;
    useIcde.setState({ sessionState: "error", sessionError: errText(e) });
  }
}

async function refreshSession(sid: string, token: string) {
  try {
    const s = await archiveApi.createSession(useIcde.getState().dataset, { id: sid, token });
    if (useIcde.getState().session?.id === sid && s.id === sid) useIcde.setState({ session: { ...s, token: undefined } });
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

/** Bounded Back history of view settings (never review decisions or archive state). */
function pushHistory(label: string) {
  const st = useIcde.getState();
  const snap: ViewSnapshot = {
    seeds: st.seeds, hops: st.hops, direction: st.direction, nodeCap: st.nodeCap, edgeCap: st.edgeCap, observedRelations: st.observedRelations,
    branches: st.branches, retained: st.retained, hidden: st.hidden, pinned: st.pinned, positions: st.positions, viewport: st.viewport, label,
  };
  useIcde.setState({ viewHistory: [...st.viewHistory, snap].slice(-VIEW_HISTORY_CAP) });
}

/** Entity ids for the draft scope; "displayed" uses the same canonical observed selector as the canvas. */
function scopeIds(st: State): string[] | null {
  if (st.scopeMode === "seeds") return sortedUnique(st.seeds.map((s) => s.id));
  if (st.scopeMode === "selected") return sortedUnique(st.selection);
  if (st.nb.state !== "ready" || !st.nb.value) return null; // displayed scope is never silently replaced by seeds
  return displayedScopeIds(st.observedSelection());
}
