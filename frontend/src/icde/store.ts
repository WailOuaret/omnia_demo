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
import {
  collapseOwner,
  displayedScopeIds,
  inScope,
  loadedObserved,
  mergeExpansionPage,
  selectObserved,
  semanticPartition,
  structPartition,
  type ExpansionBranch,
  type GraphMode,
  type ObservedSelection,
  type XY,
} from "./selectors";
import {
  deriveUI,
  nextAvailableStage,
  semanticRecordPresent,
  semanticView,
  structuralRecordPresent,
  structuralView,
  type AssessState,
  type WorkflowFacts,
} from "./visibility";

export type Stage = "generation" | "structural" | "semantic" | "refinement";
export const STAGES: Stage[] = ["generation", "structural", "semantic", "refinement"];
export type Page = "workspace" | "evaluation" | "summary" | "adaptation";
export type CompareView = "original-vs-refined" | "omnia-vs-plus";
/** A guided scenario is only a source of hints over the normal workflow; it never advances a stage itself. */
export type Guide = { scenario: 1 | 2; paused: boolean; example?: "complete-chain" };
export type Assess = { structural: AssessState; semantic: AssessState };
const noAssess = (): Assess => ({ structural: "idle", semantic: "idle" });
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
  /** The next fit was asked for explicitly (Fit graph): every node, with a lower zoom bound. */
  fitAll: boolean;
  graphMode: GraphMode;
  labelsOn: boolean;
  overlayK: number;
  compareLayout: "overlay" | "split";
  scopeMode: "seeds" | "selected" | "displayed";
  policy: "head" | "either" | "both";
  candidateRelations: string[];
  population: "global_topB" | "stored_pool" | "sequential_T4" | "diverse_regions_v1";
  committed: Scope | null;
  method: "compare" | "A0" | "V1";
  /** Assessment reads of the selected candidate (reset whenever the selected candidate changes). */
  assess: Assess;
  /** Furthest workflow stage (index) opened for the current committed region; earlier and reached stages stay reachable. */
  reached: number;
  /** Interactive Validation: also draw rejected (muted red) and uncertain (amber) proposals. */
  reviewOverlay: boolean;
  /** "Review another candidate": the compact picker of the current region's candidates is open. */
  pickerOpen: boolean;
  /** Dataset whose recorded refinement experiments are listed (may differ from the workflow dataset). */
  adaptDataset: string | null;
  /** Page to return to from the refinement experiments. */
  adaptReturn: Page;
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
  /** Stage list partition (Retained / Plausible / …) — kept in sync with the graph overlay. */
  listPartition: string;
  rowsByKey: Record<string, ArchivedRow>;
  selectedKey: string | null;
  selectionOrigin: "generation" | "structuralTrack" | "semanticTrack" | "guided" | "session" | "review";
  returnKey: string | null;
  detail: Req<CandidateDetail>;
  focus: Focus | null;
  selectedNode: string | null;
  selectedEdge: string | null;
  session: Session | null;
  sessionToken: string | null;
  sessionState: "idle" | "loading" | "ready" | "error";
  sessionError: string | null;
  /** An earlier review of this dataset kept by this browser, offered for an explicit resume (never resumed silently). */
  resumable: { id: string; token: string } | null;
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
  setDisplay: (p: Partial<Pick<State, "graphMode" | "labelsOn" | "overlayK" | "compareLayout" | "reviewOverlay">>) => void;
  setListPartition: (part: string) => void;
  /** fit: the region was replaced (seeds, hops, direction, filters): frame the new graph once it is measured. */
  loadNeighborhood: (opts?: { fit?: boolean }) => Promise<void>;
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
  /** Facts for the workflow state machine (see visibility.ts). */
  workflowFacts: () => WorkflowFacts;
  /** Guarded stage change: only to a stage whose prerequisites hold. Returns whether it moved. */
  goToStage: (s: Stage) => boolean;
  /** From generation: open the next stage that has a recorded assessment; auto-skip confirmed absences. */
  advanceFromGeneration: () => void;
  /** After Structural Filtering: open semantic only when a record exists; otherwise skip to review. */
  advanceFromStructural: () => void;
  /** After Semantic Validation: open Interactive Validation (marks absent semantic as skipped). */
  advanceFromSemantic: () => void;
  inspectStructural: () => void;
  inspectSemantic: () => void;
  skipStructural: () => void;
  skipSemantic: () => void;
  /** Review another candidate of the current region from Interactive Validation. */
  pickForReview: (key: string) => Promise<void>;
  openPicker: (open: boolean) => void;
  /** Normal entry: forget the previous dataset, region and selection (review sessions stay on the server). */
  resetWorkspace: () => void;
  /** Recorded refinement experiments: of the given dataset, else the workflow dataset if it has records, else the first that has. */
  openAdaptation: (from: Page, ds?: string) => void;
  closeAdaptation: () => void;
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
  loadAdaptationList: (ds?: string) => Promise<void>;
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

/** Server returned 409 because the browser still holds an older archive_id / session after a remesh/redeploy. */
function isStaleArchiveIdentity(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    e.status === 409 &&
    /ARCHIVE_MISMATCH|SESSION_SCOPE_MISMATCH/i.test(e.message)
  );
}

/**
 * Pull the live archive identity and drop any review session that belonged to the previous archive.
 * Returns the current archive_id (or null if catalog has none).
 */
async function resyncArchiveIdentity(): Promise<string | null> {
  const [health, cat] = await Promise.all([archiveApi.health(), archiveApi.datasets()]);
  const next = cat.archive_id ?? null;
  const prev = useIcde.getState().archiveId;
  const remeshed = Boolean(prev && next && prev !== next);
  if (remeshed) {
    const v = useIcde.getState().datasetVersion;
    if (v) storageSet("session", tabKey(prev, v), null);
    useIcde.setState({
      health,
      datasets: cat.datasets,
      archiveId: next,
      session: null,
      sessionToken: null,
      sessionState: "idle",
      resumable: null,
      notice: "The recorded archive was updated on the server. Starting a fresh review for this release.",
      summary: idle(),
    });
  } else {
    useIcde.setState({ health, datasets: cat.datasets, archiveId: next });
  }
  if (typeof window !== "undefined" && next) {
    try {
      window.sessionStorage.setItem("omnia.icde.lastArchiveId", next);
    } catch {
      /* ignore */
    }
  }
  return next;
}

// ------------------------------------------------------------------ URL and storage
const STAGE_SET = new Set<string>(STAGES);
/**
 * Deep link: dataset, selected entities, candidate and stage. They are requests, not state: each is
 * validated against the archive on load and the workflow falls back to the earliest incomplete stage.
 */
export type UrlRequest = { dataset: string | null; entities: string[]; candidate: string | null; stage: Stage; page: Page };
export function readUrl(): UrlRequest {
  if (typeof window === "undefined") return { dataset: null, entities: [], candidate: null, stage: "generation", page: "workspace" };
  const p = new URLSearchParams(window.location.search);
  const st = p.get("stage") ?? "";
  let candidate: string | null = p.get("candidate");
  try {
    if (candidate) parseKey(candidate);
  } catch {
    candidate = null;
  }
  return {
    dataset: p.get("dataset"),
    entities: [...new Set(p.getAll("entity").filter(Boolean))].slice(0, CFG_SEED_CAP),
    candidate,
    stage: STAGE_SET.has(st) ? (st as Stage) : "generation",
    page: p.get("page") === "evaluation" ? "evaluation" : "workspace", // summary and experiments need a reviewed region: never restored
  };
}
/** Pages that get their own browser-history entry (summary/adaptation are never restored from a cold link). */
const HISTORY_PAGES = new Set<string>(["evaluation", "summary", "adaptation"]);
/** Dataset + stage + page: a change of any of these is a navigation step the browser Back button can undo. */
const navKey = (p: URLSearchParams) => `${p.get("dataset") ?? ""}|${p.get("dataset") ? p.get("stage") ?? "" : ""}|${p.get("page") ?? ""}`;

export function syncUrl(
  s: { dataset: string; stage: Stage; page: Page; entities: string[]; candidate: string | null; scenario: 1 | 2 | null },
  mode: "auto" | "replace" = "auto",
) {
  const cur = new URLSearchParams(window.location.search);
  const p = new URLSearchParams(window.location.search);
  p.set("icde", "1");
  for (const k of ["dataset", "stage", "page", "entity", "candidate", "explore", "graph", "scenario"]) p.delete(k);
  if (s.dataset) {
    p.set("dataset", s.dataset);
    for (const e of s.entities) p.append("entity", e);
    if (s.candidate) p.set("candidate", s.candidate);
    p.set("stage", s.stage);
  }
  if (HISTORY_PAGES.has(s.page)) p.set("page", s.page);
  if (s.scenario) p.set("explore", "guided");
  const next = `${window.location.pathname}?${p.toString()}`;
  if (next === `${window.location.pathname}${window.location.search}`) return;
  // A stage/page/dataset change becomes its own history entry so the browser Back button returns to the
  // previous step instead of leaving the demonstration. The first dataset choice replaces the empty entry.
  const push = mode === "auto" && Boolean(cur.get("dataset")) && navKey(cur) !== navKey(p);
  if (push) window.history.pushState(window.history.state, "", next);
  else window.history.replaceState(window.history.state, "", next);
}

/** The current store state written back to the address bar without creating a history entry. */
function resyncUrl() {
  const st = useIcde.getState();
  syncUrl({ dataset: st.dataset, stage: st.stage, page: st.page, entities: st.seeds.map((x) => x.id), candidate: st.selectedKey, scenario: st.guide?.scenario ?? null }, "replace");
}

/**
 * Browser Back/Forward inside /icde: return to the stage or page named by the address bar. Earlier stages
 * are always reachable from a later one, so Back never loses the committed region, the candidate population
 * or review decisions. A step that is no longer reachable (the region changed meanwhile) keeps the current
 * view and corrects the address bar instead of showing an empty stage.
 */
export function navigateFromUrl() {
  const st = useIcde.getState();
  if (st.bootState !== "ready") return;
  const raw = new URLSearchParams(window.location.search);
  const rawPage = raw.get("page") ?? "";
  const ds = raw.get("dataset");
  if (!ds) {
    if (st.dataset || st.guide) st.resetWorkspace();
    if (rawPage === "evaluation") st.setPage("evaluation");
    else if (st.page !== "workspace") useIcde.setState({ page: "workspace" });
    return;
  }
  if (ds !== st.dataset) {
    void restoreFromUrl(readUrl());
    return;
  }
  if (rawPage === "evaluation") {
    if (st.page !== "evaluation") st.setPage("evaluation");
    return;
  }
  if (rawPage === "summary" || rawPage === "adaptation") {
    // Forward into a page that needs live session data: only when that page is still meaningful.
    if (rawPage === "summary" && (st.session?.decisions.length ?? 0) > 0) useIcde.setState({ page: "summary" });
    else if (rawPage === "adaptation") st.openAdaptation(st.page === "summary" ? "summary" : "workspace");
    else resyncUrl();
    return;
  }
  const stage = readUrl().stage;
  if (!st.goToStage(stage)) resyncUrl();
}

/** Previous workflow stage, or null on the first one. */
export function previousStage(stage: Stage): Stage | null {
  const i = STAGES.indexOf(stage);
  return i > 0 ? STAGES[i - 1] : null;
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
/**
 * The server partition behind a stage filter, applied before pagination. Semantic Validation and Graph Refinement
 * work on the structurally retained population, so their "all" is the retained set; review decisions are kept in
 * the session, so Pending/Decided narrow the retained page in the browser.
 */
export function serverPartition(stage: Stage, part: string): string | null {
  const p = part || "all";
  if (stage === "semantic" || stage === "refinement") {
    if (p === "plausible" || p === "implausible" || p === "insufficient") return p;
    return "retained";
  }
  if (stage === "structural") return p === "retained" || p === "filtered_out" ? p : null;
  return p === "clustering" || p === "rules" || p === "both" ? p : null;
}
/** Which groups the graph overlay balances when the stage filter shows everything. */
export function overlayMix(stage: Stage, part: string): "provenance" | "decision" | "verdict" | null {
  if (part && part !== "all") return null;
  return stage === "generation" ? "provenance" : stage === "structural" ? "decision" : "verdict";
}
function serverCandidateQuery(f: State["filters"], stage: Stage, listPartition: string) {
  return {
    membership: f.membership === "all" ? null : f.membership,
    arm: f.arm === "any" ? null : f.arm,
    has_transe: f.structural ? true : null,
    has_llm: f.semantic ? true : null,
    q: f.text.trim() || null,
    list_partition: serverPartition(stage, listPartition),
    mix: overlayMix(stage, listPartition),
  };
}

export const useIcde = create<State>((set, get) => ({
  health: null,
  datasets: [],
  archiveId: null,
  bootState: "idle",
  bootError: null,
  dataset: "",
  datasetVersion: null,
  detailDs: idle(),
  epoch: 0,
  page: "workspace",
  stage: "generation",
  tray: "candidates",
  exploreMode: "free",
  graphExplore: "entity",
  notice: null,
  seeds: [],
  selection: [],
  hops: 1,
  direction: "both",
  nodeCap: VIEW_DEFAULTS.nodeCap,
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
  fitAll: false,
  fitTarget: null,
  graphMode: "candidates",
  labelsOn: false,
  overlayK: DEFAULT_OVERLAY_K,
  compareLayout: "overlay",
  scopeMode: "seeds",
  policy: "either", // selected entities = candidates with a selected entity as head OR tail (incoming-only entities such as Moscow are not empty)
  candidateRelations: [],
  population: "global_topB",
  committed: null,
  method: "V1",
  assess: noAssess(),
  reached: 0,
  reviewOverlay: false,
  pickerOpen: false,
  adaptDataset: null,
  adaptReturn: "workspace",
  cand: idle(),
  overlay: idle(),
  candOffset: 0,
  candLimit: 50,
  filters: emptyFilters(),
  listPartition: "all",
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
  resumable: null,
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
      let remeshNotice: string | null = null;
      try {
        const prev = window.sessionStorage.getItem("omnia.icde.lastArchiveId");
        if (prev && cat.archive_id && prev !== cat.archive_id) {
          remeshNotice = "The recorded archive was updated on the server. Open a dataset to start a fresh review for this release.";
        }
        if (cat.archive_id) window.sessionStorage.setItem("omnia.icde.lastArchiveId", cat.archive_id);
      } catch {
        /* ignore storage failures */
      }
      set({ health, datasets: cat.datasets, archiveId: cat.archive_id, bootState: "ready", notice: remeshNotice });
      // Ordinary entry starts empty (no default dataset). A deep link is validated step by step.
      const req = readUrl();
      if (req.page === "evaluation") get().setPage("evaluation");
      if (req.dataset) await restoreFromUrl(req);
    } catch (e) {
      if (isAbort(e) || !isCurrent("boot", token)) return;
      set({ bootState: "error", bootError: errText(e) });
    }
  },
  openDataset: async (ds, opts) => {
    if (!opts?.reload && ds === get().dataset && get().datasetVersion) return;
    abortAll();
    const epoch = get().epoch + 1;
    const diverseDatasets = get().health?.diverse_regions_v1?.datasets ?? [];
    const seqDatasets = get().health?.sequential_demo?.datasets ?? [];
    const population = diverseDatasets.includes(ds)
      ? "diverse_regions_v1"
      : seqDatasets.includes(ds)
        ? "sequential_T4"
        : "global_topB";
    set({
      dataset: ds, epoch, datasetVersion: null, detailDs: { ...idle(), state: "loading" }, seeds: [], selection: [], observedRelations: [], nb: idle(), branches: [], retained: [], viewHistory: [],
      nodeCounts: idle(), hidden: [], pinned: [], positions: {}, viewport: null, committed: null, cand: idle(), overlay: idle(), candOffset: 0, rowsByKey: {}, selectedKey: null, returnKey: null,
      detail: idle(), focus: null, selectedNode: null, selectedEdge: null, session: null, sessionToken: null, sessionState: "idle", sessionError: null, resumable: null, pendingWrite: false, candidateRelations: [],
      track: { kind: "structural", filter: "all", offset: 0, page: idle() },
      notice: null, filters: emptyFilters(), listPartition: "all", adaptList: idle(), adaptId: null, adaptRecord: idle(), probes: idle(), adaptDataset: null,
      summary: idle(), summaryReveal: null, summaryQuery: { tab: "added", offset: 0, q: "" }, page: get().page === "evaluation" ? "evaluation" : "workspace", fitTarget: null,
      graphExplore: "entity", stage: "generation", assess: noAssess(), pickerOpen: false, reviewOverlay: false, scopeMode: "seeds", population,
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
      set({ datasetVersion: detail.dataset_version, detailDs: { state: "ready", key: ds, value: detail, error: null } });
      void openSession(detail.dataset_version, epoch);
      // Progressive disclosure: never auto-select an entity or candidate.
    } catch (e) {
      if (isAbort(e) || !isCurrent("ds", token)) return;
      set({ detailDs: { state: "error", key: ds, value: null, error: errText(e) } });
    }
  },
  setPage: (p) => {
    set({ page: p });
    if (p === "evaluation" && get().evaluation.state === "idle") void get().loadEvaluation();
  },
  /** Unguarded (internal use: dataset reset, restore). The interface uses goToStage. */
  setStage: (s) => set({ stage: s, page: "workspace", summaryReveal: null, pickerOpen: false, listPartition: "all" }),
  setListPartition: (part) => {
    if (part === get().listPartition) return;
    set({ listPartition: part, focus: null }); // the list and the overlay reload through the partition subscription
  },
  workflowFacts: () => facts(get()),
  goToStage: (s) => {
    const st = get();
    if (s === st.stage && st.page === "workspace") return true;
    const ui = deriveUI(facts(st));
    if (s !== st.stage && !ui.reachable[s]) return false;
    set({ stage: s, page: "workspace", summaryReveal: null, pickerOpen: false, listPartition: "all", focus: s === "generation" ? st.focus : null });
    return true;
  },
  advanceFromGeneration: () => {
    const st = get();
    const k = st.selectedKey;
    const d = k && st.detail.key === k && st.detail.state === "ready" ? st.detail.value : null;
    const cohortReady = st.cand.state === "ready" && ((st.cand.value?.scope_total_unfiltered ?? st.cand.value?.total ?? 0) > 0) && st.committed && !st.scopeDirty();
    // Batch path: Next always advances the whole candidate population; a selected row stays selected.
    if (!d || cohortReady) {
      if (!cohortReady) return;
      set({
        assess: { structural: "available", semantic: "available" },
        stage: "structural",
        page: "workspace",
        summaryReveal: null,
        pickerOpen: false,
        listPartition: "all",
        focus: null,
      });
      return;
    }
    // Availability ≠ completion: present records stay idle until inspect*; absent ones are skipped without opening an empty panel.
    const structPresent = structuralRecordPresent(d.structural);
    const semPresent = semanticRecordPresent(d.semantic);
    const stage = nextAvailableStage("generation", structPresent, semPresent);
    const structural: AssessState = structPresent ? "idle" : "skipped";
    const semantic: AssessState = semPresent ? "idle" : "skipped";
    set({
      assess: { structural, semantic },
      stage,
      page: "workspace",
      summaryReveal: null,
      pickerOpen: false,
      listPartition: "all",
      focus: null,
    });
  },
  advanceFromStructural: () => {
    const st = get();
    const k = st.selectedKey;
    const d = k && st.detail.key === k && st.detail.state === "ready" ? st.detail.value : null;
    const cohortReady = st.cand.state === "ready" && ((st.cand.value?.scope_total_unfiltered ?? st.cand.value?.total ?? 0) > 0) && st.committed && !st.scopeDirty();
    if (!d || cohortReady) {
      if (!cohortReady) return;
      set({
        assess: { structural: st.assess.structural === "unavailable" ? "skipped" : "available", semantic: "available" },
        stage: "semantic",
        page: "workspace",
        summaryReveal: null,
        pickerOpen: false,
        listPartition: "all",
        focus: null,
      });
      return;
    }
    const semPresent = semanticRecordPresent(d.semantic);
    const stage = nextAvailableStage("structural", structuralRecordPresent(d.structural), semPresent);
    // If structural was confirmed absent, keep it skipped; otherwise leave its inspected/idle state alone.
    const structural: AssessState = st.assess.structural === "unavailable" ? "skipped" : st.assess.structural === "idle" && !structuralRecordPresent(d.structural) ? "skipped" : st.assess.structural;
    const semantic: AssessState = semPresent ? st.assess.semantic === "available" ? "available" : "idle" : "skipped";
    set({ assess: { structural, semantic }, stage, page: "workspace", summaryReveal: null, pickerOpen: false, listPartition: "all", focus: null });
  },
  advanceFromSemantic: () => {
    const st = get();
    const semantic: AssessState = st.assess.semantic === "unavailable" ? "skipped" : st.assess.semantic === "idle" ? "available" : st.assess.semantic;
    set({ assess: { ...st.assess, semantic }, stage: "refinement", page: "workspace", summaryReveal: null, pickerOpen: false, listPartition: "all", focus: null });
  },
  inspectStructural: () => {
    const st = get();
    const k = st.selectedKey;
    if (!k || st.detail.key !== k || st.detail.state !== "ready" || !st.detail.value) return;
    set({ assess: { ...st.assess, structural: structuralRecordPresent(st.detail.value.structural) ? "available" : "unavailable" } });
  },
  inspectSemantic: () => {
    const st = get();
    const k = st.selectedKey;
    if (!k || st.detail.key !== k || st.detail.state !== "ready" || !st.detail.value) return;
    set({ assess: { ...st.assess, semantic: semanticRecordPresent(st.detail.value.semantic) ? "available" : "unavailable" } });
  },
  // an explicit skip exists only after the archive answered that there is no record
  skipStructural: () => {
    if (get().assess.structural === "unavailable") set({ assess: { ...get().assess, structural: "skipped" } });
  },
  skipSemantic: () => {
    if (get().assess.semantic === "unavailable") set({ assess: { ...get().assess, semantic: "skipped" } });
  },
  pickForReview: async (key) => {
    set({ pickerOpen: false });
    await get().selectCandidate(key, "review");
    const st = get();
    const d = st.detail.value;
    if (st.selectedKey !== key || st.detail.key !== key || st.detail.state !== "ready" || !d) return;
    // the review panel shows both recorded assessments (or their absence) next to the decision
    set({
      assess: { structural: structuralView(d.structural).kind === "available" ? "available" : "unavailable", semantic: semanticView(d.semantic).kind === "available" ? "available" : "unavailable" },
      stage: "refinement",
      page: "workspace",
    });
  },
  openPicker: (open) => set(open ? { pickerOpen: true, page: "workspace", stage: "refinement" } : { pickerOpen: false }),
  resetWorkspace: () => {
    abortAll();
    begin("adaptList");
    begin("adapt");
    set({
      epoch: get().epoch + 1, dataset: "", datasetVersion: null, detailDs: idle(), seeds: [], selection: [], observedRelations: [], nb: idle(), branches: [], retained: [], viewHistory: [],
      nodeCounts: idle(), hidden: [], pinned: [], positions: {}, viewport: null, committed: null, cand: idle(), overlay: idle(), candOffset: 0, rowsByKey: {}, selectedKey: null, returnKey: null,
      detail: idle(), focus: null, selectedNode: null, selectedEdge: null, session: null, sessionToken: null, sessionState: "idle", sessionError: null, resumable: null, pendingWrite: false, candidateRelations: [],
      notice: null, filters: emptyFilters(), adaptList: idle(), adaptId: null, adaptRecord: idle(), probes: idle(), adaptDataset: null, summary: idle(), summaryReveal: null,
      page: "workspace", stage: "generation", assess: noAssess(), pickerOpen: false, reviewOverlay: false, guide: null, exploreMode: "free", graphExplore: "entity",
      hops: 1, direction: "both", nodeCap: VIEW_DEFAULTS.nodeCap, edgeCap: VIEW_DEFAULTS.edgeCap, scopeMode: "seeds", policy: "either", population: "global_topB", method: "V1", fitTarget: null,
    });
  },
  openAdaptation: (from, dsArg) => {
    const st = get();
    const withRecords = st.datasets.filter((d) => (d.adaptation_records ?? 0) > 0).map((d) => d.id);
    const ds = dsArg ?? (withRecords.includes(st.dataset) ? st.dataset : withRecords[0] ?? st.dataset);
    set({ page: "adaptation", adaptReturn: from === "adaptation" ? "workspace" : from });
    if (st.adaptDataset !== ds || st.adaptList.state === "idle" || st.adaptList.state === "error") void st.loadAdaptationList(ds);
    else if (!st.adaptId && st.adaptList.value?.default) void st.selectRecord(st.adaptList.value.default);
  },
  closeAdaptation: () => set({ page: get().adaptReturn }),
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
    else if (m === "entity" && get().seeds.length) void get().loadNeighborhood({ fit: true });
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
    invalidateSelection();
    void get().loadNeighborhood({ fit: true });
  },
  removeSeed: (id) => {
    set({ seeds: get().seeds.filter((x) => x.id !== id), selection: get().selection.filter((x) => x !== id) });
    invalidateSelection();
    void get().loadNeighborhood({ fit: true });
  },
  clearSeeds: () => {
    pushHistory("clear seeds");
    set({ seeds: [], selection: [], branches: [], retained: [] });
    invalidateSelection();
    void get().loadNeighborhood({ fit: true });
  },
  isolate: (id, label) => {
    // view only: the committed candidate scope, the archive and the session are untouched
    pushHistory("isolate");
    set({ seeds: [{ id, label }], selection: [], branches: [], retained: [], hidden: [], selectedNode: id, hops: 1 });
    invalidateSelection();
    void get().loadNeighborhood({ fit: true });
  },
  recenter: (id, label, keepPinned = false) => {
    pushHistory("recenter");
    const st = get();
    const keep = keepPinned ? loadedObserved(st.nb.value, st.branches, st.retained).nodes.filter((n) => st.pinned.includes(n.id) && n.id !== id) : [];
    set({
      seeds: [{ id, label }], selection: [], branches: [], retained: keep, hidden: [], selectedNode: id, hops: 1,
      pinned: keepPinned ? st.pinned : [], positions: keepPinned ? Object.fromEntries(Object.entries(st.positions).filter(([k]) => st.pinned.includes(k))) : {}, viewport: null,
    });
    invalidateSelection();
    void get().loadNeighborhood({ fit: true });
  },
  back: () => {
    const h = get().viewHistory;
    const snap = h[h.length - 1];
    if (!snap) return;
    const { label: _l, ...rest } = snap;
    void _l;
    set({ ...rest, viewHistory: h.slice(0, -1), focus: null });
    invalidateSelection();
    void get().loadNeighborhood(); // the restored camera is kept
  },
  toggleSelect: (id, additive = true) => {
    const cur = get().selection;
    set({ selection: cur.includes(id) ? cur.filter((x) => x !== id) : additive ? [...cur, id] : [id] });
    invalidateSelection();
  },
  setSelection: (ids) => {
    set({ selection: sortedUnique(ids) });
    invalidateSelection();
  },
  setView: (p) => {
    pushHistory("view settings");
    set(p as Partial<State>);
    void get().loadNeighborhood({ fit: true });
  },
  setDisplay: (p) => {
    const k = get().overlayK;
    set(p as Partial<State>);
    if ("overlayK" in p && p.overlayK !== k && get().committed) void get().loadOverlay();
  },

  loadNeighborhood: async (opts) => {
    const { dataset, seeds, hops, direction, nodeCap, edgeCap, observedRelations, epoch } = get();
    const { signal, token } = begin("nb"); // invalidates any pending neighbourhood before an early return
    if (!seeds.length) {
      set({ nb: idle(), branches: [], retained: [], viewport: null });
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
      // seeds chosen from a link or the graph get their verified label from the archive answer
      const labelOf = new Map(nb.nodes.map((n) => [n.id, n.label]));
      const seedsLabelled = cur.seeds.map((x) => (x.label === null && labelOf.get(x.id) ? { ...x, label: labelOf.get(x.id) ?? null } : x));
      set({
        nb: { state: nb.nodes.length ? "ready" : "empty", key, value: nb, error: null }, branches: pr.branches, retained: [...cur.retained.filter((r) => !pr.retained.some((x) => x.id === r.id)), ...pr.retained],
        seeds: seedsLabelled.some((x, i) => x !== cur.seeds[i]) ? seedsLabelled : cur.seeds,
        // a replaced region is framed once its nodes are measured (never on expansion, selection or stage change)
        ...(opts?.fit ? { fitRequest: get().fitRequest + 1, fitTarget: null, fitAll: false } : {}),
      });
      if (get().scopeMode === "displayed") invalidateSelection();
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
  requestFit: () => set({ fitRequest: get().fitRequest + 1, fitTarget: null, fitAll: true }),
  relayout: () => {
    const keep = new Set(get().pinned);
    set({ positions: Object.fromEntries(Object.entries(get().positions).filter(([k]) => keep.has(k))), fitRequest: get().fitRequest + 1 });
  },
  resetView: () => {
    // exploration only: seeds, committed scope and review decisions are kept
    pushHistory("reset view");
    set({ ...VIEW_DEFAULTS, observedRelations: [], branches: [], retained: [], hidden: [], pinned: [], positions: {}, selectedNode: null, focus: null });
    invalidateSelection();
    void get().loadNeighborhood({ fit: true });
  },

  setScope: (p) => {
    set(p as Partial<State>);
    invalidateSelection();
  },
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
    const { committed, dataset, method, overlayK, epoch, filters, listPartition, stage } = get();
    const { signal, token } = begin("overlay");
    if (!committed) {
      set({ overlay: idle() });
      return;
    }
    const sq = { ...serverCandidateQuery(filters, stage, listPartition), mix: overlayMix(stage, listPartition) };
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
    if (replaced) begin("detail");
    set({
      committed: d, candOffset: 0, focus: null, filters: { ...get().filters, touching: null }, graphExplore: "completion", graphMode: "candidates", summary: idle(), summaryReveal: null,
      // a replaced scope clears the stale selection and its assessments (a new selection is explicit)
      ...(replaced ? { selectedKey: null, detail: idle(), selectedEdge: null, assess: noAssess(), stage: "generation" as Stage, pickerOpen: false, rowsByKey: {} } : {}),
    });
    void get().loadOverlay();
    await get().loadCandidates(0);
  },
  clearScope: () => {
    begin("cand");
    begin("overlay");
    begin("summary");
    begin("detail");
    set({ committed: null, cand: idle(), overlay: idle(), rowsByKey: {}, selectedKey: null, detail: idle(), focus: null, summary: idle(), summaryReveal: null, page: get().page === "summary" ? "workspace" : get().page, assess: noAssess(), stage: "generation", pickerOpen: false });
  },
  loadCandidates: async (offset) => {
    const { committed, dataset, method, candLimit, epoch, filters, listPartition, stage } = get();
    const { signal, token } = begin("cand");
    if (!committed) return;
    const sq = serverCandidateQuery(filters, stage, listPartition);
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
      // Partition filters can yield total=0 while the incident cohort is non-empty; keep ready so the workspace stays on candidates.
      const scoped = typeof page.scope_total_unfiltered === "number" ? page.scope_total_unfiltered : page.total;
      set({ cand: { state: scoped > 0 || page.total > 0 ? "ready" : "empty", key, value: page, error: null }, rowsByKey });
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
      // Closing the optional inspector must not drop stage results or force a stage reset.
      const stage = get().stage;
      const keepAssess = stage !== "generation";
      set({
        selectedKey: null,
        detail: idle(),
        focus: null,
        selectedEdge: null,
        assess: keepAssess ? get().assess : noAssess(),
        stage,
        pickerOpen: false,
      });
      return;
    }
    const rowsByKey = row ? { ...get().rowsByKey, [key]: row } : get().rowsByKey;
    const isTrack = (o: string) => o === "structuralTrack" || o === "semanticTrack";
    const leaving = isTrack(origin) && !isTrack(get().selectionOrigin) && prev && prev !== key;
    const switched = prev !== key;
    set({
      selectedKey: key, selectionOrigin: origin, rowsByKey, returnKey: leaving ? prev : isTrack(origin) ? get().returnKey : null,
      focus: get().focus?.key === key ? get().focus : null, selectedEdge: key,
      // Switching candidates must not reset the scientific stage; only clear per-candidate assess drafts.
      ...(switched ? { assess: noAssess() } : {}),
    });
    const { dataset, epoch } = get();
    if (!dataset) return;
    // Candidate Generation with a method filter: open the matching evidence on the graph right away
    // (also when the row's evidence was already read, e.g. it was selected in a later stage before).
    const autoFocus = (d: CandidateDetail) => {
      const lp = get().listPartition;
      if (get().stage !== "generation" || !(lp === "clustering" || lp === "both" || lp === "rules")) return;
      const wantRule = lp === "rules" && (d.rule_evidence?.observed_paths?.paths.length ?? 0) > 0;
      const wantCluster = !wantRule && (d.cluster_evidence?.clusters?.length ?? 0) > 0;
      if (!wantRule && !wantCluster) return;
      get().focusEvidence(wantRule ? "rule" : "cluster", 0);
      const f = get().focus;
      if (f) get().fitTo(f.nodes);
    };
    if (!switched && get().detail.key === key && get().detail.state === "ready") {
      const cur = get().detail.value;
      if (cur && !get().focus) autoFocus(cur);
      return; // already read
    }
    const { signal, token } = begin("detail");
    set({ detail: { state: "loading", key, value: null, error: null } });
    try {
      const [h, r, t] = parseKey(key);
      const d = await archiveApi.candidate(dataset, h, r, t, signal);
      if (!isCurrent("detail", token) || get().epoch !== epoch || get().selectedKey !== key) return;
      if (d.key !== key || (get().datasetVersion && d.dataset_version !== get().datasetVersion)) throw new Error("Evidence answer does not match the selected triple; discarded.");
      set({ detail: { state: "ready", key, value: d, error: null }, rowsByKey: { ...get().rowsByKey, [key]: d } }); // full recorded row (membership, ranks, tracks)
      autoFocus(d);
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
    let edges: [string, string, string][] = [];
    if (source === "rule") {
      edges = (d.rule_evidence.observed_paths?.paths[index]?.edges ?? []) as [string, string, string][];
    } else {
      const groups = d.cluster_evidence.clusters ?? [];
      if (groups.length) {
        const g = groups[Math.min(index, groups.length - 1)];
        edges = g.edges.map((e) => [e[0], e[1], e[2]] as [string, string, string]);
      }
      // Older archives: the selected witness plus sibling witnesses.
      const witnesses = groups.length ? [] : d.cluster_evidence.witnesses ?? [];
      const primary = witnesses[index];
      const rest = witnesses.filter((_, i) => i !== index).slice(0, 11);
      const raw = [primary, ...rest].flatMap((w) => (w?.edges ?? []) as [string, string, string][]);
      const seen = new Set<string>();
      for (const e of raw) {
        const id = `${e[0]}|${e[1]}|${e[2]}`;
        if (seen.has(id)) continue;
        seen.add(id);
        edges.push(e);
      }
    }
    if (!edges.length) return;
    const nodes = [...new Set(edges.flatMap((e) => [e[0], e[2]]))];
    if (source === "cluster") {
      nodes.push(d.head, d.tail);
    }
    set({ focus: { key: d.key, source, index, edges, nodes: [...new Set(nodes)] } });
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
      rememberSession();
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
      if (get().session?.id === s.id) {
        set({ session: out });
        rememberSession();
      }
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
      if (get().session?.id === s.id) {
        set({ session: out });
        rememberSession();
      }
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
    const earlier = get().resumable;
    if (!v || !earlier || get().pendingWrite) return;
    await openSession(v, get().epoch, { resume: earlier });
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

  loadAdaptationList: async (dsArg) => {
    const ds = dsArg ?? get().dataset;
    const { signal, token } = begin("adaptList");
    const changed = get().adaptDataset !== ds;
    set({ adaptList: { ...idle(), state: "loading", key: ds }, adaptDataset: ds, ...(changed ? { adaptId: null, adaptRecord: idle(), probes: idle() } : {}) });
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
  fitTo: (ids) => set({ fitRequest: get().fitRequest + 1, fitTarget: ids.length ? [...new Set(ids)] : null, fitAll: false }),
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
      set({ notice: "Confirm a graph region with Explore candidates before opening the completion summary." });
      return;
    }
    set({ page: "summary", summaryReveal: null, summaryQuery: { tab: "added", offset: 0, q: "" }, summaryViewport: null });
    void get().loadSummary({ tab: "added", offset: 0, q: "" });
  },
  loadSummary: async (q) => {
    const sq = { ...get().summaryQuery, ...(q ?? {}) };
    set({ summaryQuery: sq });

    const run = async (allowRecover: boolean) => {
      const { committed, dataset, epoch, session, sessionToken, archiveId } = get();
      const { signal, token } = begin("summary");
      if (!committed) {
        set({ summary: idle() });
        return;
      }
      const key = JSON.stringify([scopeKey(committed), session?.id ?? null, session?.revision ?? null, sq]);
      set({ summary: { ...get().summary, state: "loading", key, error: null } });
      try {
        const v = await archiveApi.comparisonSummary(
          dataset,
          committed,
          {
            tab: sq.tab,
            offset: sq.offset,
            limit: 20,
            q: sq.q.trim() || null,
            session: session && sessionToken ? { id: session.id, token: sessionToken } : null,
            archiveId,
          },
          signal,
        );
        if (!isCurrent("summary", token) || get().epoch !== epoch) return;
        const echo = JSON.stringify([v.dataset_version, v.scope.entities, v.scope.policy, v.scope.relations, v.scope.population]);
        const mine = JSON.stringify([committed.datasetVersion, sortedUnique(committed.entityIds), committed.policy, sortedUnique(committed.candidateRelationIds), committed.population]);
        if (echo !== mine) throw new Error("The archive answered the summary for a different region; discarded.");
        set({ summary: { state: "ready", key, value: v, error: null } });
      } catch (e) {
        if (isAbort(e) || !isCurrent("summary", token)) return;
        if (allowRecover && isStaleArchiveIdentity(e)) {
          try {
            await resyncArchiveIdentity();
            const v = get().datasetVersion;
            if (v) await openSession(v, get().epoch, { forceNew: true });
            await run(false);
            return;
          } catch (recoverErr) {
            set({
              summary: {
                state: "error",
                key,
                value: null,
                error: errText(recoverErr),
              },
            });
            return;
          }
        }
        set({
          summary: {
            state: "error",
            key,
            value: null,
            error: isStaleArchiveIdentity(e)
              ? "The recorded archive was updated. Click Retry to load the current release."
              : errText(e),
          },
        });
      }
    };

    await run(true);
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

/**
 * Open the review session of this tab for the dataset: the tab's own session (a reload or a dataset switch keeps
 * it), an earlier one the user explicitly chose to resume, or a new one. A clean entry never resumes an earlier
 * visit by itself: that review is offered (`resumable`) and resumed only on request.
 */
async function openSession(datasetVersion: string, epoch: number, opts: { resume?: Owned; forceNew?: boolean } = {}) {
  const st = useIcde.getState();
  const { signal, token } = begin("session");
  const own = readOwned("session", tabKey(st.archiveId, datasetVersion));
  const resume = opts.forceNew ? null : opts.resume ?? own;
  const earlier = readOwned("local", lastKey(st.archiveId, datasetVersion));
  useIcde.setState({ sessionState: "loading", sessionError: null });
  try {
    const s = await archiveApi.createSession(st.dataset, resume, signal);
    const now = useIcde.getState();
    if (!isCurrent("session", token) || now.epoch !== epoch || now.datasetVersion !== datasetVersion) return;
    if (s.dataset_version !== datasetVersion) throw new Error("Session belongs to another dataset version; discarded.");
    const owner = s.token ?? (resume && resume.id === s.id ? resume.token : null);
    if (!owner) throw new Error("The archive did not return a session credential; start a new session.");
    storageSet("session", tabKey(now.archiveId, datasetVersion), JSON.stringify({ id: s.id, token: owner }));
    const lost = Boolean(opts.resume && s.id !== opts.resume.id); // expired, or written by another archive
    if (lost) storageSet("local", lastKey(now.archiveId, datasetVersion), null);
    useIcde.setState({
      session: { ...s, token: undefined },
      sessionToken: owner,
      sessionState: "ready",
      resumable: !opts.resume && !own && earlier && earlier.id !== s.id ? earlier : null,
      ...(lost ? { notice: "The earlier review could not be resumed. This is a new review." } : {}),
    });
    rememberSession();
  } catch (e) {
    if (isAbort(e) || !isCurrent("session", token)) return;
    useIcde.setState({ sessionState: "error", sessionError: errText(e) });
  }
}

/** The browser remembers the last review of a dataset that holds decisions, so a later visit can offer to resume it. */
function rememberSession() {
  const st = useIcde.getState();
  const v = st.datasetVersion;
  if (!st.session || !st.sessionToken || !v) return;
  const k = lastKey(st.archiveId, v);
  if (st.session.decisions.length) storageSet("local", k, JSON.stringify({ id: st.session.id, token: st.sessionToken }));
  else if (readOwned("local", k)?.id === st.session.id) storageSet("local", k, null);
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

function provenanceClass(r: ArchivedRow): "Clustering" | "Two-hop rule" | "Both methods" | null {
  const pc = (r as { provenance_class?: string }).provenance_class;
  if (pc === "both") return "Both methods";
  if (pc === "rule_only") return "Two-hop rule";
  if (pc === "cluster_only") return "Clustering";
  const src = String(r.arms.V1?.sources || r.source_support.tokens.join("|") || "");
  const hasCluster = r.source_support.l0 || /cluster|L0/i.test(src);
  const hasRule = r.source_support.l1 || /rule|L1/i.test(src);
  if (hasCluster && hasRule) return "Both methods";
  if (hasRule) return "Two-hop rule";
  if (hasCluster) return "Clustering";
  return null;
}

/**
 * Candidate rows drawn on the workspace graph and listed under the active stage partition.
 * Selection never removes other visible proposals — it only highlights.
 */
export function stageVisibleRows(st: Pick<State, "cand" | "filters" | "session" | "stage" | "listPartition">): ArchivedRow[] {
  const part = st.listPartition || "all";
  const decided = new Set((st.session?.decisions ?? []).map((d) => JSON.stringify(d.triple)));
  return filteredRows(st).filter((r) => {
    const sp = structPartition(r);
    const sem = semanticPartition(r);
    const prov = provenanceClass(r);
    if ((st.stage === "semantic" || st.stage === "refinement") && sp === "filtered_out") return false;
    if (part === "all") return true;
    if (part === "retained" || part === "filtered_out") return sp === part;
    if (part === "plausible" || part === "implausible" || part === "insufficient") return sem === part;
    if (part === "pending") return !decided.has(r.key);
    if (part === "decided") return decided.has(r.key);
    if (part === "clustering") return prov === "Clustering";
    if (part === "rules") return prov === "Two-hop rule";
    if (part === "both") return prov === "Both methods";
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

/** Is this archived row a candidate of the committed region (endpoint policy, relation filter and population)? */
export function rowInRegion(st: Pick<State, "committed" | "method">, row: ArchivedRow | undefined): boolean {
  const c = st.committed;
  if (!c || !row) return false;
  if (!inScope(c.policy, new Set(c.entityIds), new Set(c.candidateRelationIds), [row.head, row.relation, row.tail])) return false;
  const arms = st.method === "V1" ? [row.arms.V1] : st.method === "A0" ? [row.arms.A0] : [row.arms.A0, row.arms.V1];
  if (c.population === "sequential_T4" || c.population === "diverse_regions_v1") return true;
  return c.population === "global_topB" ? arms.some((a) => Boolean(a?.in_topB)) : arms.some((a) => a !== null && a !== undefined);
}

/** The facts the workflow state machine needs (see visibility.ts). */
function facts(st: State): WorkflowFacts {
  const sel = st.selectedKey;
  const decided = st.session ? st.session.decisions.length : 0;
  return {
    dataset: st.dataset || null,
    datasetReady: Boolean(st.datasetVersion) && st.detailDs.state === "ready",
    entityCount: st.seeds.length,
    graphRead: st.nb.state,
    graphHasValue: Boolean(st.nb.value),
    committed: Boolean(st.committed),
    scopeDirty: st.scopeDirty(),
    candidateRead: st.cand.state,
    // the scope's population (before the stage partition): an empty partition (e.g. no retained) is not an empty scope
    candidateTotal: st.cand.value?.scope_total_unfiltered ?? st.cand.value?.total ?? null,
    selectedKey: sel,
    selectedValid: Boolean(sel && rowInRegion(st, st.rowsByKey[sel])),
    detailRead: sel && st.detail.key === sel ? st.detail.state : "idle",
    structural: st.assess.structural,
    semantic: st.assess.semantic,
    stage: st.stage,
    decisions: decided,
    reached: st.reached,
  };
}

/**
 * Cohort progress: the furthest stage opened for the current committed region. A new region (or dataset)
 * starts again at its current stage; revisiting an earlier stage or selecting a row never lowers it.
 */
useIcde.subscribe((s, prev) => {
  const idx = STAGES.indexOf(s.stage);
  if (s.committed !== prev.committed) {
    const base = s.committed ? idx : 0;
    if (s.reached !== base) useIcde.setState({ reached: base });
    return;
  }
  if (s.committed && s.stage !== prev.stage && idx > s.reached) useIcde.setState({ reached: idx });
  // Stage and list filter decide the server partition (before pagination) and the overlay mix: reload on change.
  if (s.committed && (s.stage !== prev.stage || s.listPartition !== prev.listPartition) && s.cand.state !== "idle") {
    if (
      serverPartition(s.stage, s.listPartition) !== serverPartition(prev.stage, prev.listPartition) ||
      overlayMix(s.stage, s.listPartition) !== overlayMix(prev.stage, prev.listPartition)
    ) {
      void s.loadCandidates(0);
      void s.loadOverlay();
    }
  }
});

/** A region edit after retrieval makes the candidate results stale: drop the selection and its assessments. */
function invalidateSelection() {
  const st = useIcde.getState();
  if (!st.committed || !st.selectedKey || !st.scopeDirty()) return;
  begin("detail");
  useIcde.setState({ selectedKey: null, detail: idle(), focus: null, selectedEdge: null, assess: noAssess(), stage: "generation", pickerOpen: false });
}

/**
 * Restore a deep link step by step. Each step is validated against the archive; an invalid or incomplete
 * link falls back to the earliest incomplete stage with one short explanation. Assessments are never restored:
 * they are read again by the attendee.
 */
async function restoreFromUrl(req: UrlRequest) {
  const st = useIcde.getState;
  const note = (notice: string) => useIcde.setState({ notice });
  if (!req.dataset) return;
  if (!st().datasets.some((d) => d.id === req.dataset)) return note(`The link names an unknown dataset (${req.dataset}). Select a dataset to begin.`);
  await st().openDataset(req.dataset, { reload: true });
  const epoch = st().epoch;
  if (!st().datasetVersion) return;
  if (!req.entities.length) {
    if (req.candidate || req.stage !== "generation") note("The link has no selected entity. Select an entity to explore.");
    return;
  }
  useIcde.setState({ seeds: req.entities.map((id) => ({ id, label: null })) });
  await st().loadNeighborhood({ fit: true });
  if (st().epoch !== epoch || st().nb.state !== "ready") return;
  const unknown = st().nb.value?.unknown_seeds ?? [];
  if (unknown.length) note(`Not in this dataset's observed graph: ${unknown.join(", ")}.`);
  if (!req.candidate) {
    // Batch workflow: a link (or a reload) that names a dataset and entities opens their candidate population;
    // the committed population unlocks the later stages (no row needed).
    if (unknown.length >= req.entities.length) return;
    await st().commitScope();
    if (st().epoch !== epoch) return;
    if (req.stage === "generation") return;
    if (st().cand.state !== "ready" || !(st().cand.value?.scope_total_unfiltered ?? st().cand.value?.total ?? 0)) {
      return note("No candidate triples were found for the linked entities; starting at Candidate Generation.");
    }
    const target = STAGES.indexOf(req.stage);
    if (target >= 1) st().advanceFromGeneration();
    if (target >= 2 && st().stage === "structural") st().advanceFromStructural();
    if (target >= 3 && st().stage === "semantic") st().advanceFromSemantic();
    return;
  }
  await st().commitScope();
  if (st().epoch !== epoch || st().cand.state !== "ready") return;
  await st().selectCandidate(req.candidate, "generation");
  const now = st();
  if (now.epoch !== epoch || now.detail.key !== req.candidate || now.detail.state !== "ready") return note("The linked candidate triple could not be read. Select a candidate triple.");
  if (!rowInRegion(now, now.rowsByKey[req.candidate])) {
    await now.selectCandidate(null);
    return note("The linked candidate triple is not a candidate of this region. Select a candidate triple.");
  }
  if (req.stage === "generation") return;
  st().goToStage("structural");
  if (req.stage !== "structural") note("Assessments are inspected again after a reload; continue from Structural Filtering.");
}

/** Entity ids for the draft scope; "displayed" uses the same canonical observed selector as the canvas. */
function scopeIds(st: State): string[] | null {
  if (st.scopeMode === "seeds") return sortedUnique(st.seeds.map((s) => s.id));
  if (st.scopeMode === "selected") return sortedUnique(st.selection);
  if (st.nb.state !== "ready" || !st.nb.value) return null; // displayed scope is never silently replaced by seeds
  return displayedScopeIds(st.observedSelection());
}
