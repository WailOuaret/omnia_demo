/**
 * Archive-only client for the ICDE presentation. It reaches /api/icde/archive/v1 only and has no method
 * that could start candidate generation, TransE scoring, an LLM call, a live job or model training.
 */
import type {
  AdaptationListItem,
  AdaptationRecord,
  CandidateDetail,
  CandidatePage,
  DatasetDetail,
  DatasetItem,
  Decision,
  EntityPage,
  EvaluationSummary,
  Expansion,
  ExpansionPreview,
  Health,
  Neighborhood,
  OverviewPage,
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

async function readJson<T>(path: string, check: (v: unknown) => v is T, opts: { signal?: AbortSignal; body?: unknown } = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(new DOMException("timeout", "TimeoutError")), TIMEOUT_MS);
  const onAbort = () => ctl.abort(new DOMException("aborted", "AbortError"));
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const hasBody = opts.body !== undefined;
    const res = await fetch(ARCHIVE_BASE + path, {
      method: hasBody ? "POST" : "GET",
      signal: ctl.signal,
      headers: { Accept: "application/json", ...(hasBody ? { "Content-Type": "application/json" } : {}) },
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
    if (e instanceof DOMException && e.name === "TimeoutError") throw new ApiError(0, "The local archive service did not answer in time");
    if (isAbort(e)) throw e;
    if (e instanceof ApiError) throw e;
    if (ctl.signal.aborted && opts.signal?.aborted) throw new DOMException("aborted", "AbortError");
    throw new ApiError(0, "The local archive service is not reachable");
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
    body: { seeds: string[]; hops: number; direction: string; relations: string[] | null; node_cap: number; edge_cap: number; expand?: Record<string, number>; collapsed?: string[] },
    signal?: AbortSignal,
  ) => readJson<Neighborhood>(`${ds(d)}/neighborhood`, has("nodes", "edges", "counts"), { signal, body }),
  expansionPreview: (d: string, node: string, signal?: AbortSignal) => readJson<ExpansionPreview>(`${ds(d)}/expansion-preview`, arr("groups"), { signal, body: { node } }),
  expansion: (d: string, body: { node: string; relations: string[]; direction: "in" | "out" | "both"; limit: number; exclude: string[] }, signal?: AbortSignal) =>
    readJson<Expansion>(`${ds(d)}/expansion`, arr("edges"), { signal, body }),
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
  createSession: (dataset: string, resume: string | null, signal?: AbortSignal) => readJson<Session>("/sessions", has("id", "revision"), { signal, body: { dataset, resume } }),
  decide: (sid: string, body: { triple: string[]; decision: Decision; corrected: string[] | null; note: string; expected_revision: number }) =>
    readJson<Session>(`/sessions/${enc(sid)}/decisions`, has("id", "revision"), { body }),
  undo: (sid: string, expected_revision: number) => readJson<Session>(`/sessions/${enc(sid)}/undo`, has("id", "revision"), { body: { expected_revision } }),
  reset: (sid: string, expected_revision: number) => readJson<Session>(`/sessions/${enc(sid)}/reset`, has("id", "revision"), { body: { expected_revision } }),
  exportUrl: (sid: string, format: "json" | "csv") => `${ARCHIVE_BASE}/sessions/${enc(sid)}/export?format=${format}`,
  adaptationRecords: (dataset?: string, signal?: AbortSignal) =>
    readJson<{ records: AdaptationListItem[]; default: string | null; note: string }>(`/adaptation/records${dataset ? `?dataset=${enc(dataset)}` : ""}`, arr("records"), { signal }),
  adaptationRecord: (id: string, signal?: AbortSignal) => readJson<AdaptationRecord>(`/adaptation/records/${enc(id)}`, has("id", "level"), { signal }),
  probes: (id: string, sort: string, label: string, offset: number, limit: number, signal?: AbortSignal) =>
    readJson<ProbePage>(`/adaptation/records/${enc(id)}/probes?${new URLSearchParams({ sort, label, offset: String(offset), limit: String(limit) })}`, arr("rows"), { signal }),
  evaluation: (signal?: AbortSignal) => readJson<EvaluationSummary>("/evaluation/summary", arr("pairs"), { signal }),
  evaluationCsvUrl: (regime?: string) => `${ARCHIVE_BASE}/evaluation/summary.csv${regime ? `?regime=${enc(regime)}` : ""}`,
  missing: (signal?: AbortSignal) => readJson<{ items: { artifact: string; expected: string; why?: string }[] }>("/missing-artifacts", arr("items"), { signal }),
};
