/** Typed client for the opt-in /api/icde/v1 backend (local only). */
const BASE = ((import.meta.env.VITE_ICDE_API_BASE as string | undefined)?.trim() || "") + "/api/icde/v1";

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let detail: unknown = undefined;
    try {
      detail = await res.json();
    } catch {
      /* ignore */
    }
    const d = (detail as { detail?: unknown })?.detail;
    const msg =
      typeof d === "string"
        ? d
        : d && typeof d === "object" && "errors" in (d as Record<string, unknown>)
          ? ((d as { errors: string[] }).errors ?? []).join("; ")
          : `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, msg, d);
  }
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown) => req<T>(path, { method: "POST", body: JSON.stringify(body) });

// ------------------------------------------------------------------ types
export type Capabilities = {
  graph_available: boolean;
  graph_verified_against_run: boolean;
  prepared_replay: boolean;
  live_candidate_generation: string;
  structural_outputs_recorded: boolean;
  structural_checkpoint_local: boolean;
  semantic_outputs_recorded: boolean;
  feedback_track_recorded: boolean;
  feedback_adaptation_live: boolean;
  evaluation_available: boolean;
  missing_artifacts: string[];
};

export type DatasetItem = {
  id: string;
  dataset_version: string;
  status: string;
  family?: string;
  regime?: string;
  n_entities?: number;
  n_relations?: number;
  n_train?: number;
  eligible_reference_positives?: number;
  capabilities: Capabilities;
  integrity?: { status: "VERIFIED" | "FAILED" | "NOT_IMPORTED"; problems?: string[] };
  structural_local_reproduction: boolean;
  adaptation_live: boolean;
  label_coverage?: { entities: number; relations: number };
};

export type Health = {
  enabled: boolean;
  import_dir: string;
  datasets: number;
  ollama: { available: boolean; model: string; model_present: boolean; host: string; reason?: string; models?: string[]; recorded_model?: string; matches_recorded_model?: boolean };
  adaptation: { available: boolean; reason?: string; cuda?: boolean };
  limits: Record<string, number>;
};

export type EntityHit = { id: string; label: string | null; degree: number; match: string; duplicate_label: boolean };
export type RelationHit = { id: string; label: string | null; triples: number };

export type GNode = {
  id: string;
  label: string | null;
  degree: number;
  hop: number;
  is_seed: boolean;
  omitted_neighbors: number;
  boundary: boolean;
};
export type GEdge = { id: string; source: string; target: string; relation: string; relation_label: string | null; kind: string };
export type Neighborhood = {
  dataset_version: string;
  seeds: string[];
  unknown_seeds: string[];
  hops: number;
  direction: string;
  nodes: GNode[];
  edges: GEdge[];
  counts: {
    displayed_nodes: number;
    displayed_edges: number;
    available_nodes: number;
    available_edges: number;
    available_is_lower_bound: boolean;
    truncated: boolean;
    node_cap: number;
    edge_cap: number;
  };
  elapsed_ms: number;
};

export type ArmInfo = { in_topB: boolean; topB_rank: number | null; pool_rank: number | null; rank_score: number | null; pre_score: number | null };
export type StructuralInfo = {
  status: "RECORDED" | "NOT_RECORDED" | "LOCAL_REPRODUCTION" | "UNAVAILABLE" | "UNSUPPORTED";
  transe_l2?: number | null;
  threshold?: number | null;
  keep?: boolean | null;
};
export type SemanticInfo = {
  status: "RECORDED" | "NOT_RECORDED" | "LIVE";
  verdict?: string;
  parsed_score?: number | null;
  raw?: string;
  prompt?: string;
  latency_s?: number;
  model?: string;
  matches_recorded_model?: boolean;
  /** Live call failed (Ollama unreachable, model could not load, timeout): the message, never a verdict. */
  error?: string;
  v1_rank?: number;
  note?: string;
};
export type Labels = { head: string | null; relation: string | null; tail: string | null };

/** One candidate row, from prepared replay or a live run (fields differ, both optional). */
export type CandRow = {
  cid: string;
  head: string;
  relation: string;
  tail: string;
  labels: Labels;
  // replay
  arms?: Record<string, ArmInfo>;
  sources?: string;
  rule_id?: string;
  rule_confidence?: number | null;
  rule_support?: number | null;
  rt_freq?: number;
  // live
  has_l0?: boolean;
  has_l1?: boolean;
  archived?: Record<string, ArmInfo>;
  v1_rank_score?: number;
  v1_pre_score?: number | null;
  v1_in_pool?: boolean | null;
  a0_rank_score?: number;
  a0_in_pool?: boolean | null;
  rule_in_pool?: boolean | null;
  v1_scope_rank?: number;
  a0_scope_rank?: number;
  rt_freq_union?: number;
  rt_freq_observed?: number;
  endpoint_in_scope?: string;
  structural: StructuralInfo;
  semantic: SemanticInfo;
};

export type ReplayResult = {
  mode: "PREPARED_REPLAY";
  dataset_version: string;
  total: number;
  rows: CandRow[];
  summary: Record<string, { topB_in_scope: number; pool_in_scope: number }>;
  compare_topB: { omnia_only: number; omnia_plus_only: number; both: number };
  source: string;
  note: string;
};

export type JobState = "queued" | "running" | "succeeded" | "failed" | "canceled" | "unavailable";
export type Job<R = Record<string, unknown>> = {
  id: string;
  kind: string;
  state: JobState;
  params: Record<string, unknown>;
  elapsed_s: number;
  stages: Record<string, Record<string, unknown>>;
  error: string | null;
  n_rows?: number;
  result?: R;
};

export type LiveResult = {
  mode: "LIVE_LOCAL_RUN";
  l0_count: number;
  l1_count: number;
  truncated: boolean;
  l1_global: { n_candidates: number; capped: boolean; n_rules: number; seconds: number; source: string };
  bounds: Record<string, { pool_full?: boolean; pool_size?: number; topB_size?: number; rt_max_pool?: number }>;
  seconds: { l0: number; l1: number; total: number };
  scope_size: number;
  policy: string;
  equivalence_evidence: string;
};

export type Witness = {
  shared_pattern: { relation: string; tail: string; relation_label: string | null; tail_label: string | null };
  cluster_size: number;
  witness_head: string;
  witness_head_label: string | null;
  edges: string[][];
  edge_labels?: (string | null)[][];
  n_shared_heads_with_target_triple: number;
};
export type RulePath = {
  z: string;
  z_label: string | null;
  edges: string[][];
  edge_labels?: (string | null)[][];
  bridge_degree_in_out: [number, number];
  bridge_used_by_generator: boolean;
};
export type CandidateDetail = {
  cid: string;
  triple: [string, string, string];
  labels: Labels;
  archived: Record<string, ArmInfo>;
  archived_fields: Record<string, unknown>;
  evidence: {
    cluster: { witnesses: Witness[]; total: number; status: string };
    rule?: { paths: RulePath[]; total: number; status: string; rule_id: string; rule_head_matches_candidate_relation: boolean };
    rule_stats?: { rule_id: string; confidence: number; head_support: number; body_support: number } | null;
    observed_in_training_graph: boolean;
    source: string;
  };
  structural: { recorded: StructuralInfo & { reason?: string }; local_reproduction_available: boolean };
  semantic: { recorded: SemanticInfo };
  llm_prompt_preview: string;
};

export type LocalStructural = {
  status: "LOCAL_REPRODUCTION" | "UNAVAILABLE";
  reason?: string;
  threshold_local?: number;
  agreement_with_recorded?: {
    n_compared: number;
    spearman_rho: number;
    pearson_r: number;
    mean_abs_diff: number;
    max_abs_diff: number;
    keep_decision_agreement: number;
  };
  note?: string;
  scores: (StructuralInfo & { triple: string[]; recorded?: StructuralInfo | null })[];
};

export type Decision = "accept" | "reject" | "uncertain" | "correct";
export type SessionDecision = {
  triple: string[];
  decision: Decision;
  corrected: string[] | null;
  note: string;
  time: number;
  labels: (string | null)[];
};
export type Session = {
  id: string;
  dataset: string;
  dataset_version: string;
  decisions: SessionDecision[];
  counts: Record<Decision, number>;
  can_undo: boolean;
  overlay: {
    added: { triple: string[]; via: string; replaces?: string[] }[];
    rejected: { triple: string[]; via: string }[];
    uncertain: { triple: string[] }[];
  };
  adaptation: null | { job: string; mode: string; stale: boolean; dev_evaluation: DevEval; n_accepted: number; n_rejected: number; created: number };
  warnings?: string[];
  note: string;
};

export type DevEval = { n: number; n_excluded_reviewed: number; ap_before: number | null; ap_after: number | null; delta_ap_pp: number | null; definition: string };
export type AdaptResult = {
  status: string;
  mode: string;
  label: string;
  objective: string;
  method: string;
  config: Record<string, number | string>;
  normalization: { used: { b: number; T: number; n: number; source: string }; lock: { b: number; T: number; n: number } | null; lock_ckpt_sha256: string | null };
  checkpoint_sha256: string;
  device: string;
  update: { status: string; steps: number; loss_mean: number; n_touched_ent: number; n_touched_rel: number };
  update_seconds: number;
  weight_drift_l2: { entities: number; relations: number };
  n_accepted: number;
  n_rejected: number;
  reviewed: { triple: string[]; label: string; score_before: number | null; score_after: number | null; delta: number | null }[];
  probes: {
    n: number;
    frozen: boolean;
    definition: string;
    spearman_before_after: number | null;
    mean_delta: number | null;
    rows: { triple: string[]; score_before: number | null; score_after: number | null; delta: number | null; rank_before: number; rank_after: number }[];
  };
  dev_evaluation: DevEval;
  protocol?: { budget: number; review_seed: number; source: string };
  reason?: string;
};

export type EvalRow = {
  dataset: string;
  dataset_version: string;
  regime: string;
  arm: string;
  label: string | null;
  status: string;
  B: number;
  eligible_reference_positives: number;
  hits_at_B_recorded: number | null;
  hits_at_B_recomputed: number | null;
  recall_at_B: number | null;
  pool_reachable_recomputed: number | null;
  generated_union: number | null;
  scoring_pool: number | null;
  l0: number | null;
  l1: number | null;
  l3: number | null;
  marginal_vs_L0: number | null;
  lost_vs_L0: number | null;
  run_id: string | null;
};
export type EvalSummary = {
  rows: EvalRow[];
  feedback_track: {
    dataset: string;
    status: string;
    residual_status: string | null;
    hits_topB_before: number | null;
    hits_topB_after: number | null;
    delta: number | null;
    n_review: number | null;
    n_eval: number | null;
    regeneration: { accepted_edges: number; new_reachable: number; new_known_hits: number } | null;
    structural: { status: string; n_scored?: number; n_kept?: number; threshold?: number } | null;
    semantic: { status: string; attempted?: number; verdict_counts?: Record<string, number> } | null;
  }[];
  adaptation_protocol_local: (Omit<AdaptResult, "probes" | "reviewed"> & { n_probes: number }) | null;
  definitions: Record<string, string>;
};

// ------------------------------------------------------------------ endpoints
export const api = {
  health: () => req<Health>("/health"),
  datasets: () => req<{ datasets: DatasetItem[] }>("/datasets"),
  dataset: (ds: string) => req<Record<string, unknown>>(`/datasets/${ds}`),
  entities: (ds: string, q: string, offset = 0, limit = 12) =>
    req<{ total: number; items: EntityHit[] }>(`/datasets/${ds}/entities?q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}`),
  suggestions: (ds: string) => req<{ items: (EntityHit & { reason: string })[] }>(`/datasets/${ds}/suggestions?limit=8`),
  relations: (ds: string, q: string) => req<{ total: number; items: RelationHit[] }>(`/datasets/${ds}/relations?q=${encodeURIComponent(q)}`),
  neighborhood: (ds: string, body: Record<string, unknown>) => post<Neighborhood>(`/datasets/${ds}/neighborhood`, body),
  replay: (ds: string, body: Record<string, unknown>) => post<ReplayResult>(`/datasets/${ds}/candidates/replay`, body),
  live: (ds: string, body: Record<string, unknown>) => post<Job>(`/datasets/${ds}/candidates/live`, body),
  job: <R>(id: string) => req<Job<R>>(`/jobs/${id}`),
  jobRows: (id: string, params: Record<string, string | number | boolean>) =>
    req<{ total: number; rows: CandRow[] }>(`/jobs/${id}/rows?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`),
  cancel: (id: string) => post<Job>(`/jobs/${id}/cancel`, {}),
  candidate: (ds: string, h: string, r: string, t: string) =>
    req<CandidateDetail>(`/datasets/${ds}/candidate?h=${encodeURIComponent(h)}&r=${encodeURIComponent(r)}&t=${encodeURIComponent(t)}`),
  structuralScore: (ds: string, triples: string[][]) => post<LocalStructural>(`/datasets/${ds}/structural/score`, { triples }),
  semanticRun: (ds: string, body: { triples: string[][]; context: Record<string, unknown>[]; gate: string; budget: number }) =>
    post<Job>(`/datasets/${ds}/semantic/run`, body),
  ollama: () => req<Health["ollama"]>("/ollama/status"),
  createSession: (dataset: string, resume?: string | null) => post<Session>("/sessions", { dataset, resume: resume ?? null }),
  session: (sid: string) => req<Session>(`/sessions/${sid}`),
  decide: (sid: string, body: { triple: string[]; decision: Decision; corrected?: string[] | null; note?: string; context?: Record<string, unknown> }) =>
    post<Session>(`/sessions/${sid}/decisions`, body),
  undo: (sid: string) => post<Session>(`/sessions/${sid}/undo`, {}),
  reset: (sid: string) => post<Session>(`/sessions/${sid}/reset`, {}),
  exportUrl: (sid: string, format: "json" | "csv") => `${BASE}/sessions/${sid}/export?format=${format}`,
  adapt: (sid: string, body: { probes: string[][]; mode: "session" | "protocol_replay"; budget?: number }) =>
    post<Job & { state: JobState; result?: AdaptResult }>(`/sessions/${sid}/adapt`, body),
  resetAdaptation: (sid: string) => post<Session>(`/sessions/${sid}/adaptation/reset`, {}),
  evaluation: () => req<EvalSummary>("/evaluation/summary"),
  evaluationCsvUrl: () => `${BASE}/evaluation/summary.csv`,
};

export async function waitJob<R>(id: string, onTick?: (j: Job<R>) => void, signal?: { cancelled: boolean }): Promise<Job<R>> {
  for (;;) {
    const j = await api.job<R>(id);
    onTick?.(j);
    if (!["queued", "running"].includes(j.state)) return j;
    if (signal?.cancelled) return j;
    await new Promise((r) => setTimeout(r, 400));
  }
}
