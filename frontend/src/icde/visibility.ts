/**
 * Progressive-disclosure visibility derived from workspace state (MIMOSA-style ordering).
 * Pure function — no store writes.
 */
import type { Stage } from "./store";

export type UIInput = {
  dataset: string | null;
  datasetVersion: string | null;
  seedCount: number;
  neighborhoodState: "idle" | "loading" | "ready" | "empty" | "error";
  committedScope: boolean;
  scopeDirty: boolean;
  candidateState: "idle" | "loading" | "ready" | "empty" | "error";
  selectedKey: string | null;
  selectedInCurrentScope: boolean;
  stage: Stage;
  /** Explicit “inspect assessment” reveal flags (per stage). */
  revealStructural: boolean;
  revealSemantic: boolean;
};

export type Visibility = {
  showGetStarted: boolean;
  showSearch: boolean;
  showGraph: boolean;
  showRegionControls: boolean;
  showCandidates: boolean;
  showGenerationEvidence: boolean;
  showStructural: boolean;
  showStructuralResult: boolean;
  showSemantic: boolean;
  showSemanticResult: boolean;
  showReview: boolean;
  canInspect: boolean;
};

export function deriveVisibility(s: UIInput): Visibility {
  const datasetSelected = Boolean(s.dataset);
  const datasetReady = Boolean(s.dataset && s.datasetVersion);
  const graphRequested = datasetReady && s.seedCount > 0;
  const graphReady = graphRequested && (s.neighborhoodState === "ready" || s.neighborhoodState === "empty");
  // Keep the list visible when the region is dirty so the stale-region banner can appear.
  const candidatesRequested = graphReady && s.committedScope;
  const candidatesFresh = candidatesRequested && !s.scopeDirty;
  const candidatesReady =
    candidatesFresh && (s.candidateState === "ready" || s.candidateState === "empty" || s.candidateState === "loading");
  const selected = Boolean(candidatesReady && s.selectedInCurrentScope && s.selectedKey);
  return {
    showGetStarted: !datasetSelected,
    showSearch: datasetSelected,
    showGraph: graphRequested,
    showRegionControls: graphReady || (datasetSelected && s.seedCount === 0) || (datasetReady && s.seedCount > 0 && !graphReady),
    showCandidates: candidatesRequested,
    showGenerationEvidence: selected && s.stage === "generation",
    showStructural: selected && s.stage === "structural",
    showStructuralResult: selected && s.stage === "structural" && s.revealStructural,
    showSemantic: selected && s.stage === "semantic",
    showSemanticResult: selected && s.stage === "semantic" && s.revealSemantic,
    showReview: selected && s.stage === "refinement",
    canInspect: selected,
  };
}
