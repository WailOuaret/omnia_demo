import { create } from "zustand";
import {
  ApiError,
  api,
  waitJob,
  type AdaptResult,
  type CandidateDetail,
  type CandRow,
  type DatasetItem,
  type Decision,
  type Health,
  type Job,
  type LiveResult,
  type LocalStructural,
  type Neighborhood,
  type ReplayResult,
  type SemanticInfo,
  type Session,
} from "./api";

export type Step = "candidateGeneration" | "structuralValidation" | "semanticValidation" | "graphRefinement" | "evaluation";
export type RunMode = "replay" | "live";
export type Method = "V1" | "A0" | "compare";
export type Policy = "head" | "either" | "both";
export type Seed = { id: string; label: string | null };

type State = {
  health: Health | null;
  datasets: DatasetItem[];
  bootError: string | null;
  dataset: string;
  step: Step;
  // scope + neighbourhood
  seeds: Seed[];
  relations: string[];
  hops: number;
  direction: "both" | "out" | "in";
  nodeCap: number;
  edgeCap: number;
  expand: Record<string, number>;
  collapsed: string[];
  neighborhood: Neighborhood | null;
  nbLoading: boolean;
  nbError: string | null;
  selectedNode: string | null;
  scopeMode: "seeds" | "displayed";
  policy: Policy;
  // candidates
  runMode: RunMode;
  method: Method;
  replay: ReplayResult | null;
  replayLoading: boolean;
  liveJob: Job<LiveResult> | null;
  liveRows: CandRow[];
  liveTotal: number;
  runError: string | null;
  selected: CandRow | null;
  detail: CandidateDetail | null;
  detailLoading: boolean;
  // validation
  localStructural: Record<string, LocalStructural["scores"][number]>;
  localStructuralMeta: Omit<LocalStructural, "scores"> | null;
  structuralLoading: boolean;
  semanticLive: Record<string, SemanticInfo & { triple?: string[] }>;
  semanticJob: Job | null;
  // review
  session: Session | null;
  sessionError: string | null;
  datasetError: string | null;
  adaptJob: Job<AdaptResult> | null;
  // actions
  boot: () => Promise<void>;
  setDataset: (ds: string) => void;
  setStep: (s: Step) => void;
  addSeed: (s: Seed) => void;
  removeSeed: (id: string) => void;
  isolate: (id: string, label: string | null) => void;
  setParam: (p: Partial<Pick<State, "hops" | "direction" | "nodeCap" | "edgeCap" | "relations" | "scopeMode" | "policy" | "method" | "runMode">>) => void;
  expandNode: (id: string) => void;
  toggleCollapse: (id: string) => void;
  resetView: () => void;
  loadNeighborhood: () => Promise<void>;
  selectNode: (id: string | null) => void;
  scopeEntities: () => string[];
  runReplay: () => Promise<void>;
  runLive: () => Promise<void>;
  cancelLive: () => Promise<void>;
  selectCandidate: (row: CandRow | null) => Promise<void>;
  scoreStructural: (rows: CandRow[]) => Promise<void>;
  runSemantic: (rows: CandRow[], gate: "structural_keep" | "none", budget: number) => Promise<void>;
  decide: (triple: string[], decision: Decision, corrected?: string[] | null, note?: string) => Promise<void>;
  undo: () => Promise<void>;
  resetSession: () => Promise<void>;
  learn: (mode: "session" | "protocol_replay") => Promise<void>;
  resetAdaptation: () => Promise<void>;
};

export const DEFAULT_DATASET = "WD-singer";

function initialFromUrl() {
  const p = new URLSearchParams(window.location.search);
  return { dataset: p.get("dataset") || DEFAULT_DATASET, step: (p.get("step") as Step) || "candidateGeneration" };
}

const init = initialFromUrl();

// A03: request sequence numbers. Only the latest request of each kind may write its response, so a slow
// answer for a previous dataset, scope or parameter set never replaces a newer one.
const seq = { nb: 0, replay: 0, live: 0, structural: 0, session: 0 };

// A10: the review session id per dataset is kept in this browser, so a reload reattaches to the same
// session (the backend checks dataset and import version, and otherwise starts a new one).
const sessionKey = (ds: string) => `omnia.icde.session.${ds}`;
function storedSession(ds: string): string | null {
  try {
    return window.localStorage.getItem(sessionKey(ds));
  } catch {
    return null;
  }
}
function storeSession(ds: string, sid: string) {
  try {
    window.localStorage.setItem(sessionKey(ds), sid);
  } catch {
    /* private mode: the session still works, it is just not reattached after a reload */
  }
}

export const useIcde = create<State>((set, get) => ({
  health: null,
  datasets: [],
  bootError: null,
  dataset: init.dataset,
  step: init.step,
  seeds: [],
  relations: [],
  hops: 1,
  direction: "both",
  nodeCap: 60,
  edgeCap: 120,
  expand: {},
  collapsed: [],
  neighborhood: null,
  nbLoading: false,
  nbError: null,
  selectedNode: null,
  scopeMode: "seeds",
  policy: "head",
  runMode: "replay",
  method: "compare",
  replay: null,
  replayLoading: false,
  liveJob: null,
  liveRows: [],
  liveTotal: 0,
  runError: null,
  selected: null,
  detail: null,
  detailLoading: false,
  localStructural: {},
  localStructuralMeta: null,
  structuralLoading: false,
  semanticLive: {},
  semanticJob: null,
  session: null,
  sessionError: null,
  datasetError: null,
  adaptJob: null,

  boot: async () => {
    try {
      const [health, ds] = await Promise.all([api.health(), api.datasets()]);
      set({ health, datasets: ds.datasets, bootError: null });
      const known = ds.datasets.some((d) => d.id === get().dataset);
      get().setDataset(known ? get().dataset : ds.datasets[0]?.id ?? DEFAULT_DATASET);
    } catch (e) {
      set({ bootError: e instanceof Error ? e.message : String(e) });
    }
  },

  setDataset: (ds) => {
    set({
      dataset: ds,
      seeds: [],
      relations: [],
      expand: {},
      collapsed: [],
      neighborhood: null,
      selectedNode: null,
      replay: null,
      liveJob: null,
      liveRows: [],
      liveTotal: 0,
      selected: null,
      detail: null,
      localStructural: {},
      localStructuralMeta: null,
      semanticLive: {},
      semanticJob: null,
      session: null,
      adaptJob: null,
      runError: null,
      datasetError: null,
      runMode: "replay",
    });
    const mySession = ++seq.session;
    api
      .createSession(ds, storedSession(ds))
      .then((s) => {
        if (mySession === seq.session && get().dataset === ds) {
          set({ session: s, sessionError: null });
          storeSession(ds, s.id);
        }
      })
      .catch((e) => {
        if (mySession !== seq.session) return;
        // a dataset whose imported copy fails its manifest (409) or is not imported (404) is reported, not served
        const detail = e instanceof ApiError ? (e.detail as { problems?: string[] } | string | undefined) : undefined;
        const problems = typeof detail === "object" && detail?.problems ? `: ${detail.problems.join("; ")}` : "";
        if (get().dataset === ds) set({ sessionError: String(e), datasetError: e instanceof ApiError && (e.status === 409 || e.status === 404) ? `${ds} cannot be opened${problems || ` (${e.message})`}` : null });
      });
    // Default seed: head of the best-ranked archived OMNIA+ (V1) candidate (from archived rankings,
    // never from evaluation reference data); falls back to the highest-degree entity.
    api
      .suggestions(ds)
      .then((r) => r.items[0] ?? api.entities(ds, "", 0, 1).then((x) => x.items[0]))
      .then((first) => {
        if (first && get().dataset === ds && get().seeds.length === 0) get().addSeed({ id: first.id, label: first.label });
      })
      .catch(() => undefined);
  },

  setStep: (s) => {
    set({ step: s });
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  },

  addSeed: (s) => {
    if (get().seeds.some((x) => x.id === s.id)) return;
    set({ seeds: [...get().seeds, s].slice(0, 20), expand: {}, collapsed: [] });
    void get().loadNeighborhood();
  },
  removeSeed: (id) => {
    set({ seeds: get().seeds.filter((x) => x.id !== id) });
    void get().loadNeighborhood();
  },
  isolate: (id, label) => {
    set({ seeds: [{ id, label }], expand: {}, collapsed: [], selectedNode: id });
    void get().loadNeighborhood();
  },
  setParam: (p) => {
    set(p as Partial<State>);
    if ("hops" in p || "direction" in p || "nodeCap" in p || "edgeCap" in p || "relations" in p) void get().loadNeighborhood();
  },
  expandNode: (id) => {
    const e = { ...get().expand, [id]: (get().expand[id] ?? 0) + 1 };
    set({ expand: e, collapsed: get().collapsed.filter((c) => c !== id) });
    void get().loadNeighborhood();
  },
  toggleCollapse: (id) => {
    const c = get().collapsed.includes(id) ? get().collapsed.filter((x) => x !== id) : [...get().collapsed, id];
    set({ collapsed: c });
    void get().loadNeighborhood();
  },
  resetView: () => {
    set({ hops: 1, direction: "both", nodeCap: 60, edgeCap: 120, expand: {}, collapsed: [], relations: [], selectedNode: null });
    void get().loadNeighborhood();
  },

  loadNeighborhood: async () => {
    const { dataset, seeds, hops, direction, nodeCap, edgeCap, expand, collapsed, relations } = get();
    if (seeds.length === 0) {
      set({ neighborhood: null });
      return;
    }
    const my = ++seq.nb;
    set({ nbLoading: true, nbError: null });
    try {
      const nb = await api.neighborhood(dataset, {
        seeds: seeds.map((s) => s.id),
        hops,
        direction,
        node_cap: nodeCap,
        edge_cap: edgeCap,
        expand,
        collapsed,
        relations: relations.length ? relations : null,
      });
      if (my === seq.nb && get().dataset === dataset) set({ neighborhood: nb, nbLoading: false });
    } catch (e) {
      if (my === seq.nb) set({ nbError: e instanceof Error ? e.message : String(e), nbLoading: false });
    }
  },

  selectNode: (id) => set({ selectedNode: id }),

  scopeEntities: () => {
    const { scopeMode, seeds, neighborhood } = get();
    if (scopeMode === "displayed" && neighborhood) return neighborhood.nodes.map((n) => n.id).slice(0, 200);
    return seeds.map((s) => s.id);
  },

  runReplay: async () => {
    const { dataset, policy, relations } = get();
    const ents = get().scopeEntities();
    if (!ents.length) return;
    const my = ++seq.replay;
    set({ replayLoading: true, runError: null, runMode: "replay" });
    try {
      const r = await api.replay(dataset, { entities: ents, policy, relations: relations.length ? relations : null, limit: 500 });
      if (my !== seq.replay || get().dataset !== dataset) return;
      const sel = get().selected;
      // a selection from a previous scope is cleared so the details panel never describes a row that is not listed
      set({ replay: r, replayLoading: false, ...(sel && !r.rows.some((x) => x.cid === sel.cid) ? { selected: null, detail: null } : {}) });
    } catch (e) {
      if (my === seq.replay) set({ runError: e instanceof Error ? e.message : String(e), replayLoading: false });
    }
  },

  runLive: async () => {
    const { dataset, policy, relations } = get();
    const ents = get().scopeEntities();
    if (!ents.length) return;
    const my = ++seq.live;
    const current = () => my === seq.live && get().dataset === dataset;
    set({ runError: null, runMode: "live", liveRows: [], liveTotal: 0 });
    try {
      const j = await api.live(dataset, { entities: ents, policy, relations: relations.length ? relations : null });
      if (!current()) return;
      set({ liveJob: j as Job<LiveResult> });
      const done = await waitJob<LiveResult>(j.id, (x) => current() && set({ liveJob: x }));
      if (!current()) return;
      set({ liveJob: done });
      if (done.state === "succeeded") {
        const rows = await api.jobRows(done.id, { limit: 1000, offset: 0 });
        if (!current()) return;
        const sel = get().selected;
        set({ liveRows: rows.rows, liveTotal: rows.total, ...(sel && !rows.rows.some((x) => x.cid === sel.cid) ? { selected: null, detail: null } : {}) });
      } else if (done.state !== "canceled") {
        set({ runError: done.error ?? `live run ${done.state}` });
      }
    } catch (e) {
      if (current()) set({ runError: e instanceof Error ? e.message : String(e) });
    }
  },

  cancelLive: async () => {
    const j = get().liveJob;
    if (j) await api.cancel(j.id);
  },

  selectCandidate: async (row) => {
    set({ selected: row, detail: null });
    if (!row) return;
    set({ detailLoading: true });
    try {
      const d = await api.candidate(get().dataset, row.head, row.relation, row.tail);
      if (get().selected?.cid === row.cid) set({ detail: d, detailLoading: false });
    } catch (e) {
      set({ detailLoading: false, runError: e instanceof Error ? e.message : String(e) });
    }
  },

  scoreStructural: async (rows) => {
    if (!rows.length) return;
    const ds = get().dataset;
    const my = ++seq.structural;
    set({ structuralLoading: true });
    try {
      const res = await api.structuralScore(ds, rows.map((r) => [r.head, r.relation, r.tail]));
      if (my !== seq.structural || get().dataset !== ds) return;
      const map = { ...get().localStructural };
      res.scores.forEach((s, i) => {
        map[rows[i].cid] = s;
      });
      const { scores: _s, ...meta } = res;
      set({ localStructural: map, localStructuralMeta: meta, structuralLoading: false });
    } catch (e) {
      if (my === seq.structural) set({ structuralLoading: false, runError: e instanceof Error ? e.message : String(e) });
    }
  },

  runSemantic: async (rows, gate, budget) => {
    const ds = get().dataset;
    const triples = rows.map((r) => [r.head, r.relation, r.tail]);
    const context = rows.map((r) => ({
      sources: r.sources ?? (r.has_l0 || r.has_l1 ? [r.has_l0 ? "L0_omnia" : "", r.has_l1 ? "L1_rule" : ""].filter(Boolean).join("|") : undefined),
      rule_id: r.rule_id || undefined,
      rule_confidence: r.rule_confidence ?? 0.0,
      rt_freq: r.rt_freq ?? r.rt_freq_union,
    }));
    try {
      const j = await api.semanticRun(ds, { triples, context, gate, budget });
      set({ semanticJob: j });
      const done = await waitJob<{ results?: { triple: string[]; verdict: string; parsed_score: number | null; raw?: string; prompt?: string; latency_s?: number; model?: string; matches_recorded_model?: boolean; error?: string }[] }>(
        j.id,
        (x) => set({ semanticJob: x as Job }),
      );
      if (get().dataset !== ds) return;
      set({ semanticJob: done as Job });
      const map = { ...get().semanticLive };
      for (const r of done.result?.results ?? []) {
        const row = rows.find((x) => x.head === r.triple[0] && x.relation === r.triple[1] && x.tail === r.triple[2]);
        if (row) map[row.cid] = { status: "LIVE", verdict: r.verdict, parsed_score: r.parsed_score, raw: r.raw, prompt: r.prompt, latency_s: r.latency_s, model: r.model, matches_recorded_model: r.matches_recorded_model, error: r.error, triple: r.triple };
      }
      set({ semanticLive: map });
    } catch (e) {
      set({ runError: e instanceof Error ? e.message : String(e) });
    }
  },

  decide: async (triple, decision, corrected, note) => {
    const s = get().session;
    if (!s) return;
    try {
      const out = await api.decide(s.id, { triple, decision, corrected: corrected ?? null, note: note ?? "" });
      if (get().session?.id === s.id) set({ session: out, sessionError: null });
    } catch (e) {
      set({ sessionError: e instanceof Error ? e.message : String(e) });
    }
  },
  undo: async () => {
    const s = get().session;
    if (!s) return;
    try {
      const out = await api.undo(s.id);
      if (get().session?.id === s.id) set({ session: out, sessionError: null });
    } catch (e) {
      set({ sessionError: e instanceof Error ? e.message : String(e) });
    }
  },
  resetSession: async () => {
    const s = get().session;
    if (!s) return;
    try {
      const out = await api.reset(s.id);
      if (get().session?.id === s.id) set({ session: out, adaptJob: null, sessionError: null });
    } catch (e) {
      set({ sessionError: e instanceof Error ? e.message : String(e) });
    }
  },
  learn: async (mode) => {
    const s = get().session;
    if (!s) return;
    const decided = new Set(s.decisions.map((d) => d.triple.join("\t")));
    const pool = get().runMode === "live" ? get().liveRows : get().replay?.rows ?? [];
    const probes = pool
      .filter((r) => !decided.has([r.head, r.relation, r.tail].join("\t")))
      .slice(0, 300)
      .map((r) => [r.head, r.relation, r.tail]);
    try {
      const j = await api.adapt(s.id, { probes, mode, budget: 100 });
      const mine = () => get().session?.id === s.id;
      if (!mine()) return;
      set({ adaptJob: j as Job<AdaptResult> });
      if (j.state === "unavailable") return;
      const done = await waitJob<AdaptResult>(j.id, (x) => mine() && set({ adaptJob: x }));
      const fresh = await api.session(s.id);
      if (mine()) set({ adaptJob: done, session: fresh });
    } catch (e) {
      set({ sessionError: e instanceof Error ? e.message : String(e) });
    }
  },
  resetAdaptation: async () => {
    const s = get().session;
    if (!s) return;
    try {
      const out = await api.resetAdaptation(s.id);
      if (get().session?.id === s.id) set({ session: out, adaptJob: null });
    } catch (e) {
      set({ sessionError: e instanceof Error ? e.message : String(e) });
    }
  },
}));

/** Rows of the active run for the active method, in display order. */
export function activeRows(st: Pick<State, "runMode" | "method" | "replay" | "liveRows">): CandRow[] {
  if (st.runMode === "replay") {
    const rows = st.replay?.rows ?? [];
    const inTop = (r: CandRow, arm: string) => Boolean(r.arms?.[arm]?.in_topB);
    if (st.method === "V1") return rows.filter((r) => inTop(r, "V1_matched")).sort((a, b) => (a.arms!.V1_matched.topB_rank ?? 1e9) - (b.arms!.V1_matched.topB_rank ?? 1e9));
    if (st.method === "A0") return rows.filter((r) => inTop(r, "A0_cluster")).sort((a, b) => (a.arms!.A0_cluster.topB_rank ?? 1e9) - (b.arms!.A0_cluster.topB_rank ?? 1e9));
    return rows.filter((r) => inTop(r, "V1_matched") || inTop(r, "A0_cluster"));
  }
  const rows = st.liveRows;
  if (st.method === "A0") return rows.filter((r) => r.has_l0).sort((a, b) => (a.a0_scope_rank ?? 1e9) - (b.a0_scope_rank ?? 1e9));
  if (st.method === "V1") return rows;
  return rows;
}

export function sourceTag(r: CandRow): "both" | "L0" | "L1" | "other" {
  const s = r.sources ?? "";
  const l0 = r.has_l0 ?? s.includes("L0");
  const l1 = r.has_l1 ?? s.includes("L1");
  if (l0 && l1) return "both";
  if (l0) return "L0";
  if (l1) return "L1";
  return "other";
}

export function display(id: string, label: string | null | undefined): string {
  return label && label.trim() ? label : id;
}

export const OVERLAY_K = 15;
export type Membership = "both" | "omnia" | "omniaPlus";

/**
 * Candidates drawn on the graph and their method membership.
 * Replay: membership in the archived global top-B (B=200) of OMNIA (A0) and OMNIA+ (V1).
 * Live: membership in the in-scope top-K (K=25) of each method's ranking.
 */
export function overlay(st: Pick<State, "runMode" | "method" | "replay" | "liveRows">): { rows: CandRow[]; kinds: Record<string, Membership> } {
  const kinds: Record<string, Membership> = {};
  if (st.runMode === "replay") {
    const rows = activeRows(st).slice(0, st.method === "compare" ? 2 * OVERLAY_K : OVERLAY_K);
    rows.forEach((r) => {
      const v1 = r.arms?.V1_matched?.in_topB;
      const a0 = r.arms?.A0_cluster?.in_topB;
      kinds[r.cid] = v1 && a0 ? "both" : v1 ? "omniaPlus" : "omnia";
    });
    return { rows, kinds };
  }
  const v1 = st.liveRows.slice(0, OVERLAY_K);
  const a0 = st.liveRows
    .filter((r) => r.has_l0)
    .sort((a, b) => (a.a0_scope_rank ?? 1e9) - (b.a0_scope_rank ?? 1e9))
    .slice(0, OVERLAY_K);
  const v1s = new Set(v1.map((r) => r.cid));
  const a0s = new Set(a0.map((r) => r.cid));
  const pick = st.method === "V1" ? v1 : st.method === "A0" ? a0 : [...v1, ...a0.filter((r) => !v1s.has(r.cid))];
  pick.forEach((r) => {
    kinds[r.cid] = v1s.has(r.cid) && a0s.has(r.cid) ? "both" : v1s.has(r.cid) ? "omniaPlus" : "omnia";
  });
  return { rows: pick, kinds };
}
