/**
 * Types for the archive-only ICDE presentation (V3). Everything here describes recorded HPC results or
 * session-local review state. There is no type for a live job, a model call or a training request.
 */
export type Triple = readonly [string, string, string];
export type Labels3 = { head: string | null; relation: string | null; tail: string | null };

/** Exact, directed triple identity. Never a label, never a trimmed or numeric-coerced id. */
export const tripleKey = (h: string, r: string, t: string): string => JSON.stringify([h, r, t]);
export const parseKey = (k: string): Triple => {
  const v = JSON.parse(k) as unknown;
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === "string")) throw new Error(`malformed triple key ${k}`);
  return [v[0], v[1], v[2]] as const;
};

export type Availability = {
  generation: { state: string };
  structural: { state: string; n_scored?: number; threshold?: number; reason?: string; keep_decision_recorded?: boolean };
  semantic: { state: string; n?: number; model?: string[]; verdicts?: Record<string, number>; reason?: string; prompt_identifier_mismatch?: number };
  s7_track: { state: string | null };
  integrity: { status: "VERIFIED" | "FAILED"; problems: string[] };
};

export type DatasetItem = {
  id: string;
  dataset_version: string;
  regime: string | null;
  family: string | null;
  n_entities: number | null;
  n_relations: number | null;
  split_counts: Record<string, number> | null;
  run: { campaign: string; seed: number | null; B: number | null; P: number | null } | null;
  missing_artifacts: string[];
  label_coverage: { entities: number; relations: number; of_entities: number; of_relations: number; source: string } | null;
  availability: Availability;
  adaptation_records: number;
};

export type Health = {
  mode: string;
  status: "OK" | "INTEGRITY_FAILED" | "ARCHIVE_UNAVAILABLE";
  archive_id?: string;
  archive_version?: string;
  parent_archive_id?: string;
  built_at?: string;
  campaign?: string;
  problems?: string[];
  compute: string;
  compute_disabled?: boolean;
  session_adaptation_available?: boolean;
  loaded_research_or_model_modules: string[];
  datasets?: number;
  detail?: unknown;
  sequential_demo?: {
    campaign?: string;
    default_tier?: string;
    datasets?: string[];
    totals?: Record<string, number>;
  } | null;
  diverse_regions_v1?: {
    campaign?: string;
    population?: string;
    datasets?: string[];
    totals?: Record<string, number>;
  } | null;
};

export type GuidedCase = { kind: string; triple: [string, string, string]; reason: string; v1_rank?: number; labels?: (string | null)[]; track?: string };

export type DatasetDetail = {
  id: string;
  dataset_version: string;
  archive_id: string;
  section: Record<string, unknown> & {
    structural?: { state: string; threshold?: number; keep_note?: string; comparison?: string; n_scored?: number; n_kept_recorded?: number; n_kept_from_threshold?: number };
    semantic?: { state: string; context_note?: string; model?: string[]; n?: number; prompt_identifier_mismatch?: number };
    s7_track?: Record<string, unknown>;
    run?: { campaign: string; seed: number; B: number; P: number };
  };
  coverage: Record<string, unknown> | null;
  guided_cases: GuidedCase[];
  label_source: string;
};

/** duplicate_label: another entity of the graph has the same label (search answers only). */
export type EntityHit = { id: string; label: string | null; degree: number; match?: string; duplicate_label?: boolean };
export type EntityPage = { query: string; total: number; offset: number; limit: number; items: EntityHit[] };
export type RelationHit = { id: string; label: string | null; count: number };

/** Exact per-node accounting against the drawn observed graph (see GRAPH_COUNTS_CONTRACT.md). */
export type NodeCounts = {
  incident_triples: number;
  visible_incident_triples: number;
  unshown_incident_triples: number;
  unique_neighbors: number;
  unshown_neighbor_entities: number;
};
/** `omitted_neighbors` is a legacy alias of unshown_incident_triples (triples, not entities). */
export type NbNode = { id: string; label: string | null; degree: number; hop: number; is_seed: boolean; omitted_neighbors: number; boundary: boolean } & Partial<NodeCounts>;
export type NbEdge = { id: string; source: string; target: string; relation: string; relation_label: string | null; kind: "observed" };
export type Neighborhood = {
  nodes: NbNode[];
  edges: NbEdge[];
  counts: {
    displayed_nodes: number;
    displayed_edges: number;
    available_nodes: number;
    available_edges: number;
    available_is_lower_bound: boolean;
    truncated: boolean;
    node_cap?: number;
    edge_cap?: number;
    hop_fanout?: number | null;
    per_seed_first_hop?: number | null;
  };
  unknown_seeds?: string[];
  dataset_version: string;
  archive_id?: string;
};

export type ArmRecord = { in_topB: boolean; topB_rank: number | null; pool_rank: number | null; rank_score: number | null; sources: string | null } | null;
export type Membership = "both" | "omnia" | "omniaPlus" | "outside_topB" | "unknown";

export type StructuralRecord =
  | {
      state: "recorded";
      track: string;
      run_id: string | null;
      transe_l2: number | null;
      threshold: number | null;
      distance_below_threshold: boolean | null;
      keep_decision: null;
      keep_decision_recorded: false;
      keep_note?: string;
      s7_topB_rank: number | null;
      s7_pool_rank: number | null;
      checkpoint_fingerprint?: string;
    }
  | { state: "not_recorded" | "missing"; reason: string };

export type SemanticRecord =
  | {
      state: "recorded" | "failed";
      track: string;
      verdict: string | null;
      parsed_score: number | null;
      status: string;
      error: string | null;
      model: string | null;
      v1_rank: number | null;
      latency_s: number | null;
      prompt: string;
      raw: string | null;
      prompt_triple: string[] | null;
      identifier_mismatch: boolean;
      retrieved_context_recorded: boolean;
      retrieved_triples?: Array<{ h: string; r: string; t: string } | [string, string, string]>;
      context_note: string;
      source?: string;
    }
  | { state: "not_recorded" | "missing"; reason: string; source?: string };

export type RuleRecord = { id: string; body?: [string, string]; head?: string; confidence?: number | null; support?: number | null; recorded: true; malformed?: boolean } | null;

export type ArchivedRow = {
  key: string;
  head: string;
  relation: string;
  tail: string;
  labels: Labels3;
  arms: { A0: ArmRecord; V1: ArmRecord };
  membership: Membership;
  source_support: { l0: boolean; l1: boolean; tokens: string[] };
  provenance_class?: "cluster_only" | "rule_only" | "both" | string | null;
  rule: RuleRecord;
  rt_freq: number | null;
  structural: StructuralRecord;
  semantic: SemanticRecord;
};

export type Scope = { datasetVersion: string; entityIds: string[]; policy: "head" | "either" | "both"; candidateRelationIds: string[]; population: "global_topB" | "stored_pool" | "sequential_T4" | "diverse_regions_v1" };

export type CandidateFiltersEcho = {
  membership: Membership | null;
  arm: "A0" | "V1" | "RULE" | null;
  has_transe: boolean | null;
  has_llm: boolean | null;
  q: string | null;
};

export type CandidatePage = {
  dataset_version: string;
  archive_id: string;
  scope: { entities: string[]; policy: string; relations: string[]; population: string };
  order: "compare" | "A0" | "V1";
  population: string;
  total: number;
  offset: number;
  limit: number;
  next_offset: number | null;
  counts: { both: number; omnia_only: number; omnia_plus_only: number; outside_topB: number } | { retained: number; filtered_out: number; plausible: number; implausible: number };
  by_arm: Record<"A0" | "V1", { topB_in_scope: number; pool_in_scope: number }>;
  rows: ArchivedRow[];
  filters?: CandidateFiltersEcho;
  scope_total_unfiltered?: number;
  population_rule?: string;
  provenance_totals?: { cluster_only?: number; rule_only?: number; both?: number; unknown?: number };
  method_totals?: { omnia_C?: number; rules_R?: number; omnia_plus_CuR?: number };
  scope_populations?: {
    incident_cohort?: {
      n: number;
      counts: { retained: number; filtered_out: number; plausible: number; implausible: number };
      provenance_totals: { cluster_only?: number; rule_only?: number; both?: number; unknown?: number };
      method_totals: { omnia_C?: number; rules_R?: number; omnia_plus_CuR?: number };
      definition?: string;
    };
    prepared_regions?: Array<{
      region_id?: string;
      seed_entity?: string;
      n_candidates: number;
      provenance_counts?: Record<string, number>;
      counts?: { retained: number; filtered_out: number; plausible: number; implausible: number };
      method_totals?: { omnia_C?: number; rules_R?: number; omnia_plus_CuR?: number };
      note?: string;
    }>;
  };
  diverse_totals?: Record<string, number>;
  sequential_totals?: Record<string, number>;
  source: { artifact: string; sha256: string | null; run: Record<string, unknown> | null; runs: Record<string, string | null> };
};

export type OverviewPage = Neighborhood & {
  mode: "overview";
  hubs: { id: string; label: string | null; degree: number }[];
  hub_count_requested: number;
  n_entities: number;
  n_relations: number;
  n_train_triples: number;
  note: string;
  dataset_version: string;
  archive_id: string;
};

export type PathEdge = [string, string, string];
export type CandidateDetail = ArchivedRow & {
  dataset_version: string;
  archive_id: string;
  observed_in_training_graph: boolean | null;
  in_archive: boolean;
  arms_full: Record<string, { in_topB: boolean; topB_rank: number | null; pool_rank: number | null; rank_score: number | null; sources: string | null; rule_id: string | null; rule_confidence: number | null; rule_support: number | null; rt_freq: number | null; run_id: string | null; artifact: { file: string; sha256: string | null; row_id: string; arm: string } }>;
  rule_evidence: {
    recorded: RuleRecord;
    observed_paths: { total: number; paths: { edges: PathEdge[]; bridge: string; bridge_hub: boolean }[]; status: string; truncated?: boolean } | null;
    note: string;
  };
  cluster_evidence: {
    status: string;
    heads_with_rt?: number;
    heads_checked?: number;
    with_shared_pattern?: number;
    witnesses: { head: string; shared: [string, string][]; n_shared: number; edges: PathEdge[] }[];
    /** OMNIA clusters (heads sharing one relation–tail pattern) that propose this triple; sizes and counts are exact. */
    clusters?: ClusterGroup[];
    n_supporting_clusters?: number;
    rt_freq_recorded: number | null;
    note: string;
  };
  entity_labels: Record<string, string | null>;
  relation_labels: Record<string, string | null>;
};

export type ClusterGroup = {
  pattern: [string, string];
  size: number;
  propagators_total: number;
  propagators_shown: string[];
  members_shown: string[];
  edges: PathEdge[];
};

export type RelationDirection = { relation: string; direction: "in" | "out" };
export type PreviewGroup = RelationDirection & {
  label: string | null;
  total_triples: number;
  visible_triples: number;
  remaining_triples: number;
  unique_neighbors: number;
  visible_neighbors: number;
  remaining_neighbors: number;
  self_loops: number;
};
export type ExpansionPreview = {
  archive_id: string;
  dataset_version: string;
  node: string;
  label: string | null;
  counts_exact: boolean;
  filter: { direction: "in" | "out" | "both"; relations: string[]; active: boolean };
  incident_triples: number;
  unique_neighbors: number;
  visible_incident_triples: number;
  unshown_incident_triples: number;
  visible_neighbor_entities: number;
  unshown_neighbor_entities: number;
  all_relations_incident_triples: number;
  self_loops: number;
  groups: PreviewGroup[];
  self_loop_note: string;
  neighbor_note: string;
  degree: number;
};
export type PageEdge = { source: string; target: string; relation: string; relation_label: string | null; direction: "in" | "out" | "self"; neighbor: string; already_visible: boolean };
export type PageNode = { id: string; label: string | null; degree: number; already_visible: boolean };
export type ExpansionPage = {
  archive_id: string;
  dataset_version: string;
  node: string;
  query_fingerprint: string;
  order: string;
  edges: PageEdge[];
  nodes: PageNode[];
  offset: number;
  limit: number;
  returned_triples: number;
  total_matching_triples: number;
  remaining_after_page: number;
  has_more: boolean;
  next_cursor: string | null;
  new_nodes_in_page: number;
  already_visible_triples_in_page: number;
};
export type IncidenceCounts = { dataset_version: string; counts: Record<string, NodeCounts>; unknown: string[]; exact: boolean };
export type OverlayResponse = {
  dataset_version: string;
  archive_id: string;
  scope: { entities: string[]; policy: string; relations: string[]; population: string };
  method: "compare" | "A0" | "V1";
  k: number;
  rows: ArchivedRow[];
  per_arm: Partial<Record<"A0" | "V1", { topB_in_scope_after_filters: number; drawn: number; ranks: number[] }>>;
  outside_topB_in_scope_not_drawn: number;
  rule: string;
};

export type RecordedTrackPage = {
  state: "recorded" | "missing";
  reason?: string;
  track?: string;
  threshold?: number;
  keep_note?: string;
  order?: string;
  total: number;
  offset?: number;
  next_offset?: number | null;
  context_note?: string;
  prompt_identifier_mismatch?: number;
  rows: (Pick<ArchivedRow, "key" | "head" | "relation" | "tail" | "labels"> & Record<string, unknown>)[];
};

export type Decision = "accept" | "reject" | "uncertain" | "correct";
export type SessionDecision = { triple: [string, string, string]; decision: Decision; corrected: [string, string, string] | null; note: string; time: number; warnings: string[] };
export type Session = {
  id: string;
  dataset: string;
  dataset_version: string;
  archive_id: string;
  revision: number;
  decisions: SessionDecision[];
  counts: Record<Decision, number>;
  can_undo: boolean;
  history_length: number;
  overlay: {
    added: { triple: [string, string, string]; via: string; replaces?: [string, string, string] }[];
    rejected: { triple: [string, string, string]; via: string }[];
    uncertain: { triple: [string, string, string]; via: string }[];
    corrections_already_observed: [string, string, string][];
    counts: { unique_added: number; rejected: number; uncertain: number; decisions: number };
  };
  warnings?: string[];
  note: string;
  /** Returned once, when the session is created; the client keeps it (owner credential). */
  token?: string | null;
  resumed?: boolean;
};

export type AdaptationListItem = {
  id: string;
  level: "candidate" | "aggregate";
  dataset: string;
  family: string;
  protocol?: string;
  seed?: number | null;
  budget?: number | null;
  mode_requested?: string | null;
  mode_honest?: unknown;
  update_status?: string | null;
  start_checkpoint_sha256?: string | null;
  n_accept?: number | null;
  n_reject?: number | null;
  delta_ap_pp: number | null;
  eval_split?: string | null;
  candidate_level_available?: boolean;
};

export type AdaptationRecord = AdaptationListItem & {
  chosen_method?: string;
  method?: string;
  source: string;
  source_sha256: string;
  caveat?: string;
  review_source?: string;
  optimizer?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
  eval: { split?: string; n?: number; n_positive?: number; ap_before?: number | null; ap_after?: number | null; delta_ap_pp?: number | null; ap_check?: boolean; ap_max_abs_diff?: number | null };
  probe_stats?: { n_valid: number; mean_delta: number | null; mean_delta_positives: number | null; mean_delta_negatives: number | null; pearson_before_after: number | null; n_unchanged: number; n_rank_improved: number; n_rank_worse: number; max_abs_delta: number | null };
  review_probe_overlap?: number;
  score_convention?: string;
  forgetting?: Record<string, number> | null;
  methods?: Record<string, { n_review_seeds: number; review_seeds: number[]; mean_delta_ap_pp: number; mean_dc200?: number }>;
  transfer?: Record<string, unknown>;
  missing_reason?: string;
  review_batch?: { head: string; relation: string; tail: string; label: number; decision: string | null; labels: Labels3 }[];
};

export type ProbePage = {
  record: string;
  total: number;
  offset: number;
  sort: string;
  label: string;
  rows: { head: string; relation: string; tail: string; label: number; labels: Labels3; score_before: number; score_after: number; delta: number; rank_before: number; rank_after: number }[];
  next_offset: number | null;
  rank_note: string;
};

export type MatchedPair = {
  dataset: string;
  dataset_version: string;
  regime: string | null;
  campaign: string;
  seed: number | null;
  B: number | null;
  P: number | null;
  eligible: number | null;
  A0_run: string | null;
  V1_run: string | null;
  A0_hits: number | null;
  V1_hits: number | null;
  A0_hits_recomputed: number | null;
  V1_hits_recomputed: number | null;
  delta_hits: number | null;
  A0_recall: number | null;
  V1_recall: number | null;
  status: "matched" | "mismatch_recorded_vs_recomputed" | "incompatible_or_missing" | string;
};

export type EvaluationSummary = {
  archive_id: string;
  pairs: MatchedPair[];
  arms: Record<string, Record<string, { status: string; label: string; run_id: string | null; hits_recorded: number | null; hits_recomputed: number | null; B: number | null; eligible: number | null }>>;
  s7_tracks: Record<string, Record<string, unknown> | null>;
  definitions: Record<string, string>;
};

// ------------------------------------------------------------------ completion summary (exact set accounting)
export type ComparisonTab = "added" | "both" | "omnia_only" | "omnia_plus_only" | "decisions";
export type ComparisonRow = {
  key: string;
  head: string;
  relation: string;
  tail: string;
  labels: Labels3;
  /** null when an arm's population is missing (never guessed). "outside" = not in this region's population. */
  membership: "both" | "omnia" | "omniaPlus" | "outside" | null;
  ranks: { A0: number | null; V1: number | null };
  in_scope: boolean;
  structural_distance: number | null;
  structural_recorded: boolean;
  semantic_verdict: string | null;
  semantic_recorded: boolean;
  review: { decision: Decision; note: string; corrected: [string, string, string] | null } | null;
  via?: "accept" | "correction";
  replaces?: [string, string, string] | null;
  replaces_labels?: Labels3 | null;
  corrected_labels?: Labels3 | null;
};
export type ComparisonSession = {
  id: string;
  revision: number;
  decisions: number;
  accepted: number;
  rejected: number;
  uncertain: number;
  corrected: number;
  unique_added: number;
  added_in_scope: number;
  added_outside_scope: number;
  added_via_accept: number;
  added_via_correction: number;
  corrections_already_observed: number;
  duplicates_merged: number;
  reviewed_in_scope: number;
  proposed_by_added: { both: number; omnia_only: number; omnia_plus_only: number; neither: number };
  rule: string;
};
export type ComparisonSummary = {
  dataset_version: string;
  archive_id: string;
  fingerprint: string;
  scope: { entities: string[]; policy: Scope["policy"]; relations: string[]; population: Scope["population"] };
  population_text: string;
  method_pairing: { A0: string; V1: string };
  counts_exact: boolean;
  population_available: { A0: boolean; V1: boolean };
  population_missing_reason: string | null;
  methods: { A0: { total: number | null }; V1: { total: number | null } };
  sets: { both: number | null; omnia_only: number | null; omnia_plus_only: number | null; union: number | null };
  coverage: {
    structural: { recorded_for_dataset: boolean; A0: number | null; V1: number | null; union: number | null };
    semantic: { recorded_for_dataset: boolean; A0: number | null; V1: number | null; union: number | null };
    note: string;
  };
  session: ComparisonSession | null;
  rows: { tab: ComparisonTab; total: number; offset: number; limit: number; items: ComparisonRow[]; next_offset: number | null; missing_reason: string | null };
  definitions: Record<string, string>;
};
