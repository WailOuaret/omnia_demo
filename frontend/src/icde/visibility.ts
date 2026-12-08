/**
 * Workflow state machine of the ICDE workspace: one pure function that turns the facts held by the store
 * into what may be mounted, which stages are reachable and what the stepper shows. No store writes, no I/O.
 *
 * A stage is reachable only when its prerequisites are facts (a selected candidate of the current region,
 * its evidence read, an assessment read or explicitly skipped). Visiting a stage never completes it, and an
 * unavailable assessment is not a completed one: it must be skipped explicitly.
 */
import type { Stage } from "./store";

export type ReadState = "idle" | "loading" | "ready" | "empty" | "error";
/** Per selected candidate. "unavailable" = the archive has no record; "skipped" = the attendee chose to continue without it. */
export type AssessState = "idle" | "available" | "unavailable" | "skipped";
export type StepStatus = "current" | "completed" | "skipped" | "unavailable" | "upcoming";

export type WorkflowFacts = {
  dataset: string | null;
  datasetReady: boolean;
  entityCount: number;
  graphRead: ReadState;
  /** A previous neighbourhood is still held while a new one loads (the canvas stays mounted). */
  graphHasValue: boolean;
  committed: boolean;
  scopeDirty: boolean;
  candidateRead: ReadState;
  candidateTotal: number | null;
  selectedKey: string | null;
  /** The selected key is a row of the current committed region (a stale key alone is not a selection). */
  selectedValid: boolean;
  detailRead: ReadState;
  structural: AssessState;
  semantic: AssessState;
  stage: Stage;
  /** Confirmed review decisions in this dataset's session. */
  decisions: number;
  /** Furthest stage index opened for the current committed region (0 = generation). */
  reached?: number;
};

export type Phase =
  | "no-dataset"
  | "dataset-loading"
  | "dataset-ready"
  | "graph-loading"
  | "graph-error"
  | "graph-empty"
  | "observed-ready"
  | "candidates-loading"
  | "candidates-error"
  | "candidates-empty"
  | "candidates-ready"
  | "candidate-selected"
  | "structural-ready"
  | "structural-resolved"
  | "semantic-ready"
  | "semantic-resolved"
  | "review-ready"
  | "review-resolved";

export type WorkflowUI = {
  phase: Phase;
  hasGraph: boolean;
  hasCandidates: boolean;
  selected: boolean;
  generationInspected: boolean;
  showStepper: boolean;
  showEntitySearch: boolean;
  showGraph: boolean;
  showRegionControls: boolean;
  /** The candidate section (status line, list or empty/error notice) of the generation stage. */
  showCandidateSection: boolean;
  showCandidateList: boolean;
  showGenerationInspector: boolean;
  showStructural: boolean;
  showSemantic: boolean;
  showReview: boolean;
  showStagePanel: boolean;
  showSummaryAction: boolean;
  canNext: boolean;
  reachable: Record<Stage, boolean>;
  status: Record<Stage, StepStatus>;
};

const STAGE_LIST: Stage[] = ["generation", "structural", "semantic", "refinement"];
/** Inspected (available) or explicitly skipped — not merely “record exists in the archive”. */
export const resolved = (s: AssessState) => s === "available" || s === "skipped";

/**
 * Next workflow stage that has something to show.
 * `present` = archive has a finite structural distance or a semantic row (including a failed call);
 * `absent` = confirmed missing/not_recorded. Does not open empty assessment screens.
 */
export function nextAvailableStage(
  from: Stage,
  structuralPresent: boolean,
  semanticPresent: boolean,
): Stage {
  const afterGen = (): Stage => (structuralPresent ? "structural" : semanticPresent ? "semantic" : "refinement");
  if (from === "generation") return afterGen();
  if (from === "structural") return semanticPresent ? "semantic" : "refinement";
  if (from === "semantic") return "refinement";
  return "refinement";
}

export function deriveUI(f: WorkflowFacts): WorkflowUI {
  const hasDataset = Boolean(f.dataset) && f.datasetReady;
  const hasGraph = hasDataset && f.entityCount > 0 && (f.graphRead === "ready" || (f.graphRead === "loading" && f.graphHasValue));
  const fresh = f.committed && !f.scopeDirty;
  const hasCandidates = hasGraph && fresh && f.candidateRead === "ready" && (f.candidateTotal ?? 0) > 0;
  const selected = hasCandidates && f.selectedKey !== null && f.selectedValid;
  /** Batch workflow: the cohort itself unlocks later stages; row selection is optional inspection. */
  const generationInspected = hasCandidates || (selected && f.detailRead === "ready");
  // Stages already opened for this committed region stay reachable: going back to check an earlier stage,
  // or selecting a row there, never locks the later ones again.
  const reached = hasCandidates ? f.reached ?? 0 : 0;
  const reachable: Record<Stage, boolean> = {
    generation: hasDataset,
    structural: generationInspected,
    semantic: generationInspected && (resolved(f.structural) || reached >= 2),
    refinement: generationInspected && ((resolved(f.structural) && resolved(f.semantic)) || reached >= 3),
  };
  const gen = f.stage === "generation";
  const canNext = f.stage === "generation" ? reachable.structural : f.stage === "structural" ? reachable.semantic : f.stage === "semantic" ? reachable.refinement : false;

  const idx = STAGE_LIST.indexOf(f.stage);
  // "available" means the attendee inspected the record — not that the archive merely has one.
  const assessStatus = (s: AssessState, at: Stage): StepStatus => {
    if (s === "available") return "completed";
    if (s === "skipped") return "skipped";
    if (s === "unavailable" && STAGE_LIST.indexOf(at) < idx) return "unavailable";
    return "upcoming"; // idle / not yet visited
  };
  const pastStructural = generationInspected && (f.stage === "structural" || f.stage === "semantic" || f.stage === "refinement" || resolved(f.structural));
  const pastSemantic = generationInspected && resolved(f.structural) && (f.stage === "semantic" || f.stage === "refinement" || resolved(f.semantic));
  const status: Record<Stage, StepStatus> = {
    generation: f.stage === "generation" ? "current" : generationInspected ? "completed" : "upcoming",
    structural: f.stage === "structural" ? "current" : pastStructural ? assessStatus(f.structural === "idle" ? "available" : f.structural, "structural") : "upcoming",
    semantic: f.stage === "semantic" ? "current" : pastSemantic ? assessStatus(f.semantic === "idle" ? "available" : f.semantic, "semantic") : "upcoming",
    refinement: f.stage === "refinement" ? "current" : f.decisions > 0 ? "completed" : "upcoming",
  };
  // A stage passed earlier for this region reads as completed when the attendee returns to an earlier one.
  for (const [i, st] of STAGE_LIST.entries()) {
    if (st !== f.stage && st !== "refinement" && i < reached && status[st] === "upcoming") status[st] = "completed";
    // a later stage the attendee has not opened yet is upcoming, whatever its record state
    if (i > idx && i > reached && st !== "refinement") status[st] = "upcoming";
  }

  let phase: Phase;
  if (!f.dataset) phase = "no-dataset";
  else if (!f.datasetReady) phase = "dataset-loading";
  else if (!f.entityCount) phase = "dataset-ready";
  else if (!hasGraph) phase = f.graphRead === "error" ? "graph-error" : f.graphRead === "empty" ? "graph-empty" : "graph-loading";
  else if (!fresh) phase = "observed-ready";
  else if (f.candidateRead === "loading" || f.candidateRead === "idle") phase = "candidates-loading";
  else if (f.candidateRead === "error") phase = "candidates-error";
  else if (!hasCandidates) phase = "candidates-empty";
  else if (!selected) phase = "candidates-ready";
  else if (f.stage === "generation") phase = "candidate-selected";
  else if (f.stage === "structural") phase = resolved(f.structural) || f.structural === "unavailable" ? "structural-resolved" : "structural-ready";
  else if (f.stage === "semantic") phase = resolved(f.semantic) || f.semantic === "unavailable" ? "semantic-resolved" : "semantic-ready";
  else phase = f.decisions > 0 ? "review-resolved" : "review-ready";

  const showGenerationInspector = gen && (selected || hasCandidates);
  const showStructural = f.stage === "structural" && (selected || hasCandidates);
  const showSemantic = f.stage === "semantic" && (selected || hasCandidates);
  const showReview = f.stage === "refinement" && (selected || hasCandidates);
  // Candidate population stays visible across all four stages; selection only opens the optional inspector.
  const showCandidateSection = hasGraph && fresh && (gen || hasCandidates || f.stage !== "generation");
  return {
    phase,
    hasGraph,
    hasCandidates,
    selected,
    generationInspected,
    showStepper: hasDataset,
    showEntitySearch: hasDataset && gen,
    showGraph: hasGraph,
    showRegionControls: hasGraph && gen,
    showCandidateSection,
    showCandidateList: hasCandidates,
    showGenerationInspector,
    showStructural,
    showSemantic,
    showReview,
    showStagePanel: showGenerationInspector || showStructural || showSemantic || showReview,
    showSummaryAction: f.stage === "refinement" && f.decisions > 0,
    canNext,
    reachable,
    status,
  };
}

/** A stage the stepper may open now: an earlier stage, or a later one whose prerequisites all hold. */
export function canNavigate(ui: WorkflowUI, current: Stage, target: Stage): boolean {
  return target !== current && ui.reachable[target];
}

/** The structural record as shown: a finite recorded distance, the recorded threshold, and never an inferred decision. */
export type StructuralView =
  | { kind: "unavailable"; reason: string | null }
  | { kind: "available"; distance: number; threshold: number | null; belowThreshold: boolean | null; decisionRecorded: boolean };

export function structuralView(r: { state: string; transe_l2?: number | null; threshold?: number | null; distance_below_threshold?: boolean | null; keep_decision_recorded?: boolean; reason?: string } | null | undefined): StructuralView {
  if (!r || r.state !== "recorded") return { kind: "unavailable", reason: r && "reason" in r ? r.reason ?? null : null };
  const d = r.transe_l2;
  if (typeof d !== "number" || !Number.isFinite(d)) return { kind: "unavailable", reason: "the recorded distance is not a finite number" };
  const t = typeof r.threshold === "number" && Number.isFinite(r.threshold) ? r.threshold : null;
  return { kind: "available", distance: d, threshold: t, belowThreshold: t === null ? null : r.distance_below_threshold ?? null, decisionRecorded: r.keep_decision_recorded === true };
}

/** The semantic record as shown: the exact recorded verdict, or why there is none. prompt: the triple as the run's prompt wrote it. */
export type SemanticView =
  | { kind: "unavailable"; reason: string | null }
  | {
      kind: "available";
      verdict: string | null;
      failed: boolean;
      answer: string | null;
      mismatch: boolean;
      prompt: string[] | null;
      retrieved: Array<{ h: string; r: string; t: string }>;
      contextNote: string | null;
    };

export function semanticView(
  r: {
    state: string;
    verdict?: string | null;
    raw?: string | null;
    identifier_mismatch?: boolean;
    prompt_triple?: string[] | null;
    reason?: string;
    retrieved_triples?: Array<{ h: string; r: string; t: string } | [string, string, string]>;
    context_note?: string;
  } | null | undefined,
): SemanticView {
  if (!r || (r.state !== "recorded" && r.state !== "failed")) return { kind: "unavailable", reason: r && "reason" in r ? r.reason ?? null : null };
  const prompt = Array.isArray(r.prompt_triple) ? r.prompt_triple.map(String) : null;
  const retrieved = (r.retrieved_triples || [])
    .map((x) => (Array.isArray(x) ? { h: String(x[0]), r: String(x[1]), t: String(x[2]) } : { h: String(x.h), r: String(x.r), t: String(x.t) }))
    .filter((x) => x.h && x.r && x.t);
  return {
    kind: "available",
    verdict: r.verdict ?? null,
    failed: r.state === "failed",
    answer: r.verdict ? shortQuote(r.raw ?? null) : null,
    mismatch: Boolean(r.identifier_mismatch),
    prompt,
    retrieved,
    contextNote: r.context_note ?? null,
  };
}

/** Archive has a semantic row to inspect (including a failed call). Not the same as a valid verdict. */
export function semanticRecordPresent(r: { state: string } | null | undefined): boolean {
  return semanticView(r).kind === "available";
}

/** Valid structural distance present (finite recorded L2). */
export function structuralRecordPresent(r: { state: string; transe_l2?: number | null } | null | undefined): boolean {
  return structuralView(r).kind === "available";
}

/**
 * Presentation priority only (not scientific rank): both valid assessments → structural → valid semantic → neither.
 * A failed LLM call without a verdict does not share the top tier with a valid structural+semantic pair.
 */
export function evidenceTier(structural: { state: string; transe_l2?: number | null } | null | undefined, semantic: { state: string; verdict?: string | null } | null | undefined): number {
  const st = structuralRecordPresent(structural);
  const se = semanticView(semantic);
  const validSe = se.kind === "available" && !se.failed && Boolean(se.verdict);
  if (st && validSe) return 0;
  if (st) return 1;
  if (validSe) return 2;
  return 3;
}

/**
 * One sentence when the run's prompt wrote the triple with other identifiers than the canonical ones
 * (WN18RR: the leading zeros of the synset ids were lost). The verdict is shown as recorded; this only says so.
 */
export function promptIdentifierNote(canonical: readonly string[] | null, prompt: readonly string[] | null): string | null {
  if (!canonical || !prompt || prompt.length !== canonical.length) return null;
  const changed = canonical.map((c, i) => [c, prompt[i]] as const).filter(([c, p]) => c !== p);
  if (!changed.length) return null;
  if (changed.every(([c, p]) => c.replace(/^0+(?=\d)/, "") === p)) {
    return `The recorded prompt wrote ${changed.map(([, p]) => p).join(" and ")} without the leading zeros.`;
  }
  return `The recorded prompt wrote this triple as (${prompt.join(", ")}).`;
}

/**
 * Concise genuine explanation from the recorded LLM response.
 * Strips the Score: line (shown as the verdict banner); never invents or rewrites wording.
 */
export function shortQuote(raw: string | null, max = 280): string | null {
  let t = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  t = t.replace(/^Score:\s*-?\d+\s*/i, "").trim();
  t = t.replace(/^Justification:\s*/i, "").trim();
  if (!t) return null;
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(" "));
  return `${cut.slice(0, end > max * 0.6 ? end + (cut[end] === "." ? 1 : 0) : max).trim()}…`;
}
