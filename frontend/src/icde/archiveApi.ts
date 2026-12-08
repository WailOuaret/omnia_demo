/**
 * Archive-only client for the ICDE presentation. It reaches /api/icde/archive/v1 only and has no method
 * that could start candidate generation, TransE scoring, an LLM call, a live job or model training.
 */
import type {
  AdaptationListItem,
  AdaptationRecord,
  CandidateDetail,
  CandidatePage,
  ComparisonSummary,
  ComparisonTab,
  DatasetDetail,
  DatasetItem,
  Decision,
  EntityPage,
  EvaluationSummary,
  ExpansionPage,
  ExpansionPreview,
  Health,
  IncidenceCounts,
  Neighborhood,
  OverlayResponse,
  OverviewPage,
  RelationDirection,
  ProbePage,
  RecordedTrackPage,
  RelationHit,
  Scope,
  Session,
} from "./archiveTypes";

export type CandidateQuery = {
  membership?: "both" | "omnia" | "omniaPlus" | "outside_topB" | null;
  arm?: "A0" | "V1" | "RULE" | "any" | null;
  has_transe?: boolean | null;
  has_llm?: boolean | null;
  q?: string | null;
  list_partition?: string | null;
  /** Order (list) and drawn rows (overlay): round-robin across the stage's groups; never changes a value or count. */
  mix?: "provenance" | "decision" | "verdict" | null;
};

export const ARCHIVE_BASE = "/api/icde/archive/v1";
const TIMEOUT_MS = 20000;

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

function messageOf(status: number, detail: unknown): string {
  if (detail && typeof detail === "object") {
    const d = detail as Record<string, unknown>;
    if (typeof d.error === "string" && Array.isArray(d.problems)) return `${d.error}: ${(d.problems as string[]).join("; ")}`;
    if (typeof d.error === "string") return typeof d.detail === "string" ? `${d.error}: ${d.detail}` : d.error;
  }
  if (typeof detail === "string") return detail;
  return `HTTP ${status}`;
}

async function readJson<T>(path: string, check: (v: unknown) => v is T, opts: { signal?: AbortSignal; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(new DOMException("timeout", "TimeoutError")), TIMEOUT_MS);
  const onAbort = () => ctl.abort(new DOMException("aborted", "AbortError"));
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const hasBody = opts.body !== undefined;
    const res = await fetch(ARCHIVE_BASE + path, {
      method: hasBody ? "POST" : "GET",
      signal: ctl.signal,
      headers: { Accept: "application/json", ...(hasBody ? { "Content-Type": "application/json" } : {}), ...(opts.headers ?? {}) },
      ...(hasBody ? { body: JSON.stringify(opts.body) } : {}),
    });
    const ct = res.headers.get("content-type") ?? "";
    const payload: unknown = ct.includes("application/json") ? await res.json() : await res.text();
    if (!res.ok) {
      const detail = payload && typeof payload === "object" && "detail" in (payload as object) ? (payload as { detail: unknown }).detail : payload;
      throw new ApiError(res.status, messageOf(res.status, detail), detail);
    }
    if (!ct.includes("application/json")) throw new ApiError(res.status, "The archive service did not answer with JSON (is it running on this port?)");
    if (!check(payload)) throw new ApiError(res.status, `Unexpected archive response for ${path.split("?")[0]}`);
    return payload;
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") throw new ApiError(0, "The archive service did not answer in time");
    if (isAbort(e)) throw e;
    if (e instanceof ApiError) throw e;
    if (ctl.signal.aborted && opts.signal?.aborted) throw new DOMException("aborted", "AbortError");
    throw new ApiError(0, "The archive service is not reachable");
  } finally {
    window.clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

// ------------------------------------------------------------------ minimal structural validators
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const has = (...keys: string[]) => (v: unknown): v is never => obj(v) && keys.every((k) => k in v);
const arr = (key: string) => (v: unknown): v is never => obj(v) && Array.isArray(v[key]);
const enc = encodeURIComponent;
const ds = (d: string) => `/datasets/${enc(d)}`;
const str = (x: unknown): x is string => typeof x === "string";
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const every = <T,>(xs: unknown, f: (x: unknown) => boolean): xs is T[] => Array.isArray(xs) && xs.every(f);

/** Nested validators for the exploration payloads: a malformed answer never reaches the store. */
function isPreview(v: unknown): v is ExpansionPreview {
  return (
    obj(v) && str(v.node) && str(v.dataset_version) && num(v.incident_triples) && num(v.unique_neighbors) && num(v.unshown_incident_triples) &&
    every(v.groups, (g) => obj(g) && str(g.relation) && (g.direction === "in" || g.direction === "out") && num(g.total_triples) && num(g.visible_triples) && num(g.unique_neighbors))
  );
}
function isPage(v: unknown): v is ExpansionPage {
  return (
    obj(v) && str(v.node) && str(v.dataset_version) && str(v.query_fingerprint) && num(v.total_matching_triples) && num(v.returned_triples) && typeof v.has_more === "boolean" &&
    (v.next_cursor === null || str(v.next_cursor)) &&
    every(v.edges, (e) => obj(e) && str(e.source) && str(e.target) && str(e.relation) && typeof e.already_visible === "boolean") &&
    every(v.nodes, (n) => obj(n) && str(n.id) && num(n.degree))
  );
}
function isIncidence(v: unknown): v is IncidenceCounts {
  return obj(v) && str(v.dataset_version) && obj(v.counts) && Object.values(v.counts).every((c) => obj(c) && num(c.unshown_incident_triples) && num(c.incident_triples));
}
function isComparison(v: unknown): v is ComparisonSummary {
  return (
    obj(v) && str(v.dataset_version) && str(v.fingerprint) && obj(v.sets) && obj(v.methods) && obj(v.population_available) && obj(v.rows) &&
    every((v.rows as Record<string, unknown>).items, (r) => obj(r) && str(r.key) && str(r.head) && str(r.relation) && str(r.tail))
  );
}
function isOverlay(v: unknown): v is OverlayResponse {
  return obj(v) && str(v.dataset_version) && obj(v.scope) && num(v.k) && obj(v.per_arm) && every(v.rows, (r) => obj(r) && str(r.key) && str(r.head) && str(r.tail));
}
const tok = (token: string) => ({ "X-Session-Token": token });

export type PreviewRequest = { node: string; direction: "in" | "out" | "both"; relations: string[] | null; visible_nodes: string[]; visible_edges: [string, string, string][]; dataset_version: string; archive_id: string | null };
export type PageRequest = {
  node: string;
  groups: RelationDirection[];
  limit: number;
  cursor: string | null;
  visible_nodes: string[];
  visible_edges: [string, string, string][];
  dataset_version: string;
  archive_id: string | null;
};

export type ComparisonRequest = { tab: ComparisonTab; offset: number; limit: number; q: string | null; session: { id: string; token: string } | null; archiveId: string | null };
const comparisonBody = (scope: Scope, r: Omit<ComparisonRequest, "session"> & { sessionId: string | null }) => ({
  entities: scope.entityIds,
  policy: scope.policy,
  relations: scope.candidateRelationIds,
  population: scope.population,
  dataset_version: scope.datasetVersion,
  archive_id: r.archiveId ?? undefined,
  session_id: r.sessionId ?? undefined,
  tab: r.tab,
  offset: r.offset,
  limit: r.limit,
  q: r.q || undefined,
});

export const archiveApi = {
  health: (signal?: AbortSignal) => readJson<Health>("/health", has("mode", "status"), { signal }),
  datasets: (signal?: AbortSignal) => readJson<{ archive_id: string; datasets: DatasetItem[] }>("/datasets", arr("datasets"), { signal }),
  dataset: (d: string, signal?: AbortSignal) => readJson<DatasetDetail>(ds(d), has("id", "dataset_version", "section"), { signal }),
  entities: (d: string, q: string, offset: number, limit: number, signal?: AbortSignal) =>
    readJson<EntityPage>(`${ds(d)}/entities?${new URLSearchParams({ q, offset: String(offset), limit: String(limit) })}`, arr("items"), { signal }),
  suggestions: (d: string, signal?: AbortSignal) =>
    readJson<{ items: (EntityPage["items"][number] & { reason: string })[]; source: string }>(`${ds(d)}/suggestions?limit=8`, arr("items"), { signal }),
  relations: (d: string, q: string, offset: number, limit: number, signal?: AbortSignal) =>
    readJson<{ total: number; offset: number; items: RelationHit[] }>(`${ds(d)}/relations?${new URLSearchParams({ q, offset: String(offset), limit: String(limit) })}`, arr("items"), { signal }),
  neighborhood: (
    d: string,
    body: { seeds: string[]; hops: number; direction: string; relations: string[] | null; node_cap: number; edge_cap: number; dataset_version?: string },
    signal?: AbortSignal,
  ) => readJson<Neighborhood>(`${ds(d)}/neighborhood`, has("nodes", "edges", "counts"), { signal, body }),
  expansionPreview: (d: string, body: PreviewRequest, signal?: AbortSignal) =>
    readJson<ExpansionPreview>(`${ds(d)}/expansion-preview`, isPreview, { signal, body: { ...body, archive_id: body.archive_id ?? undefined } }),
  /** Pair-safe paged browsing: exact (relation, direction) groups, opaque cursor bound to node and selection. */
  expansionPage: (d: string, body: PageRequest, signal?: AbortSignal) =>
    readJson<ExpansionPage>(`${ds(d)}/expansion`, isPage, { signal, body: { ...body, archive_id: body.archive_id ?? undefined } }),
  incidenceCounts: (d: string, body: { nodes: string[]; visible_edges: [string, string, string][]; direction: string; relations: string[] | null; dataset_version: string }, signal?: AbortSignal) =>
    readJson<IncidenceCounts>(`${ds(d)}/incidence-counts`, isIncidence, { signal, body }),
  overlay: (scope: Scope, dataset: string, method: "compare" | "A0" | "V1", k: number, filters: CandidateQuery = {}, signal?: AbortSignal) =>
    readJson<OverlayResponse>(`${ds(dataset)}/candidate-overlay`, isOverlay, {
      signal,
      body: {
        entities: scope.entityIds,
        policy: scope.policy,
        relations: scope.candidateRelationIds,
        population: scope.population,
        method,
        k,
        dataset_version: scope.datasetVersion,
        membership: filters.membership || undefined,
        arm: filters.arm && filters.arm !== "any" ? filters.arm : undefined,
        has_transe: filters.has_transe ?? undefined,
        has_llm: filters.has_llm ?? undefined,
        q: filters.q || undefined,
        list_partition: filters.list_partition && filters.list_partition !== "all" ? filters.list_partition : undefined,
        mix: filters.mix || undefined,
      },
    }),
  candidates: (scope: Scope, dataset: string, order: "compare" | "A0" | "V1", offset: number, limit: number, filters: CandidateQuery = {}, signal?: AbortSignal) =>
    readJson<CandidatePage>(`${ds(dataset)}/candidates`, has("rows", "counts", "scope", "total"), {
      signal,
      body: {
        entities: scope.entityIds,
        policy: scope.policy,
        relations: scope.candidateRelationIds,
        population: scope.population,
        order,
        offset,
        limit,
        membership: filters.membership || undefined,
        arm: filters.arm && filters.arm !== "any" ? filters.arm : undefined,
        has_transe: filters.has_transe ?? undefined,
        has_llm: filters.has_llm ?? undefined,
        q: filters.q || undefined,
        list_partition: filters.list_partition && filters.list_partition !== "all" ? filters.list_partition : undefined,
        mix: filters.mix || undefined,
      },
    }),
  overview: (
    d: string,
    body: { hub_count?: number; node_cap?: number; edge_cap?: number; direction?: string } = {},
    signal?: AbortSignal,
  ) => readJson<OverviewPage>(`${ds(d)}/overview`, has("nodes", "edges", "hubs", "mode"), { signal, body }),
  candidate: (d: string, h: string, r: string, t: string, signal?: AbortSignal) =>
    readJson<CandidateDetail>(`${ds(d)}/candidate?${new URLSearchParams({ h, r, t })}`, has("key", "rule_evidence", "cluster_evidence"), { signal }),
  verify: (d: string, triples: string[][], signal?: AbortSignal) => readJson<{ observed: (boolean | null)[] }>(`${ds(d)}/triples/verify`, arr("observed"), { signal, body: { triples } }),
  recordedTrack: (d: string, track: "structural" | "semantic", filter: string, offset: number, limit: number, signal?: AbortSignal) =>
    readJson<RecordedTrackPage>(`${ds(d)}/recorded-validation?${new URLSearchParams({ track, filter, offset: String(offset), limit: String(limit) })}`, arr("rows"), { signal }),
  createSession: (dataset: string, resume: { id: string; token: string } | null, signal?: AbortSignal) =>
    readJson<Session>("/sessions", has("id", "revision"), { signal, body: { dataset, resume: resume?.id ?? null, resume_token: resume?.token ?? null } }),
  decide: (sid: string, token: string, body: { triple: string[]; decision: Decision; corrected: string[] | null; note: string; expected_revision: number }) =>
    readJson<Session>(`/sessions/${enc(sid)}/decisions`, has("id", "revision"), { body, headers: tok(token) }),
  undo: (sid: string, token: string, expected_revision: number) =>
    readJson<Session>(`/sessions/${enc(sid)}/undo`, has("id", "revision"), { body: { expected_revision }, headers: tok(token) }),
  reset: (sid: string, token: string, expected_revision: number) =>
    readJson<Session>(`/sessions/${enc(sid)}/reset`, has("id", "revision"), { body: { expected_revision }, headers: tok(token) }),
  /** Owner-only export: fetched with the token header (never put in a URL), then saved as a file. */
  exportSession: async (sid: string, token: string, format: "json" | "csv", dataset: string) => {
    const res = await fetch(`${ARCHIVE_BASE}/sessions/${enc(sid)}/export?format=${format}`, { headers: tok(token) });
    if (!res.ok) throw new ApiError(res.status, res.status === 404 ? "Session not found (it may have expired)" : `HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `omnia_icde_review_${dataset}_${sid.slice(0, 8)}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  /** Exact OMNIA / OMNIA+ / session sets for the frozen region (read-only; the session token travels in a header). */
  comparisonSummary: (dataset: string, scope: Scope, r: ComparisonRequest, signal?: AbortSignal) =>
    readJson<ComparisonSummary>(`${ds(dataset)}/comparison-summary`, isComparison, {
      signal,
      body: comparisonBody(scope, { ...r, sessionId: r.session?.id ?? null }),
      headers: r.session ? tok(r.session.token) : undefined,
    }),
  /** Owner-only regional diff export (fetch with the header, then save as a file). */
  exportComparison: async (dataset: string, scope: Scope, session: { id: string; token: string }, archiveId: string | null, format: "json" | "csv") => {
    const res = await fetch(`${ARCHIVE_BASE}${ds(dataset)}/comparison-export?format=${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/csv", ...tok(session.token) },
      body: JSON.stringify(comparisonBody(scope, { tab: "added", offset: 0, limit: 25, q: null, archiveId, sessionId: session.id })),
    });
    if (!res.ok) throw new ApiError(res.status, res.status === 404 ? "Session not found (it may have expired)" : `HTTP ${res.status}`);
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `omnia_icde_regional_diff_${dataset}.${format}`;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  adaptationRecords: (dataset?: string, signal?: AbortSignal) =>
    readJson<{ records: AdaptationListItem[]; default: string | null; note: string }>(`/adaptation/records${dataset ? `?dataset=${enc(dataset)}` : ""}`, arr("records"), { signal }),
  adaptationRecord: (id: string, signal?: AbortSignal) => readJson<AdaptationRecord>(`/adaptation/records/${enc(id)}`, has("id", "level"), { signal }),
  probes: (id: string, sort: string, label: string, offset: number, limit: number, signal?: AbortSignal) =>
    readJson<ProbePage>(`/adaptation/records/${enc(id)}/probes?${new URLSearchParams({ sort, label, offset: String(offset), limit: String(limit) })}`, arr("rows"), { signal }),
  evaluation: (signal?: AbortSignal) => readJson<EvaluationSummary>("/evaluation/summary", arr("pairs"), { signal }),
  evaluationCsvUrl: (regime?: string) => `${ARCHIVE_BASE}/evaluation/summary.csv${regime ? `?regime=${enc(regime)}` : ""}`,
  missing: (signal?: AbortSignal) => readJson<{ items: { artifact: string; expected: string; why?: string }[] }>("/missing-artifacts", arr("items"), { signal }),
};
