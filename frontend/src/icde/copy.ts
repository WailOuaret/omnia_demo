/**
 * Attendee-facing copy, in one place. Terminology follows the ICDE manuscript (paper.md):
 * System Overview modules (Candidate Generation, Structural Filtering, Semantic Validation, Interactive
 * Validation), the two Demonstration Outline scenarios and the two Experimental Evaluation subsections.
 * Internal identifiers and API contracts are unchanged.
 */
import type { Stage } from "./store";

export const STAGE_ORDER: readonly Stage[] = ["generation", "structural", "semantic", "refinement"];

export const STAGE_LABEL: Record<Stage, string> = {
  generation: "Candidate Generation",
  structural: "Structural Filtering",
  semantic: "Semantic Validation",
  refinement: "Interactive Validation",
};

/** Contextual label of the single forward action of each stage (shown only when its prerequisites hold). */
export const NEXT_LABEL: Record<Exclude<Stage, "refinement">, string> = {
  generation: "Next: Structural Filtering",
  structural: "Next: Semantic Validation",
  semantic: "Next: Interactive Validation",
};

export const UI = {
  // entry pages
  landingTitle: "OMNIA+",
  landingSubtitle: "Interactive LLM-Based Knowledge Graph Completion System",
  start: "Start",
  getStartedTitle: "Get Started",
  getStartedIntro: "Explore missing relations, validate them, and refine the knowledge graph.",
  startDemo: "Start demo",

  // workspace prompts (one instruction per state)
  datasetPrompt: "Select a dataset to begin.",
  entityPrompt: "Select an entity to explore.",
  regionPrompt: "Choose the neighborhood, then explore its candidate triples.",
  candidatePrompt: "Select a candidate triple to continue.",
  structuralPrompt: "Inspect the recorded structural assessment of the selected candidate.",
  semanticPrompt: "Inspect the recorded semantic assessment of the selected candidate.",
  reviewPrompt: "Accept, reject, mark uncertain or correct the selected candidate.",
  reviewDonePrompt: "View the refined knowledge graph, or review another candidate.",
  loadingGraph: "Loading graph…",

  // candidate generation
  exploreCandidates: "Explore candidate triples",
  updateCandidates: "Refresh candidate triples",
  retrievingCandidates: "Retrieving candidate triples…",
  emptyCandidates: "No candidate triples available for this selection.",
  regionTooltip: "Uses the entities selected when you explore candidates.",
  neighborhoodHelp: "Choose how far to explore from the selected entity. 1 hop = direct connections; 2 hops = up to two connections; 3 hops = up to three connections. The graph display is bounded.",
  scopeHelp: "Selected entities: candidates involving the selected entities. Visible neighborhood: candidates involving entities currently included in the displayed graph.",
  regionChanged: "The graph selection has changed.",
  whyProposed: "Why was this triple proposed?",
  showEvidence: "Show supporting evidence",
  hideEvidence: "Hide supporting evidence",

  // structural filtering
  inspectStructural: "Inspect structural assessment",
  missingStructural: "No structural assessment available for this candidate.",
  continueWithoutStructural: "Continue without structural assessment",
  filteringDecisionMissing: "Filtering decision not recorded.",
  lowerDistance: "Lower distance indicates greater structural plausibility.",

  // semantic validation
  inspectSemantic: "Inspect semantic assessment",
  missingSemantic: "No semantic assessment available for this candidate.",
  continueWithoutSemantic: "Continue without semantic assessment",
  precomputedAssessment: "Precomputed model assessment, not a confirmed fact.",

  // interactive validation and refinement
  viewGraphChanges: "View Refined Knowledge Graph",
  reviewAnother: "Review another candidate",
  chooseAnother: "Choose another candidate",
  inspectRefinementExperiments: "Inspect refinement experiments",
  refinementTitle: "Knowledge Graph Refinement",
  originalKg: "Original KG",
  refinedKg: "Refined KG",
  refinedGraph: "Refined knowledge graph",
  noAdditions: "No new triples added",
  addedStatus: "Added to the refined KG.",
  rejectedStatus: "Candidate rejected. Nothing is added; the original graph is unchanged.",
  uncertainStatus: "Marked uncertain. Nothing is added.",
  correctedStatus: "Correction confirmed. The replacement is added to the refined KG.",
  correctedObservedStatus: "Correction confirmed. The replacement is already in the original graph, so nothing is added.",
  recordedExperiment: "Recorded experiment; your review does not retrain the model.",
  refinementExperimentsTitle: "Refinement experiments",

  // graph
  graphExplorer: "Graph Explorer",
  backToWorkflow: "Back to Workflow",
  fitGraph: "Fit graph",
  noIncoming: "No incoming relationships in this neighborhood.",
  noOutgoing: "No outgoing relationships in this neighborhood.",
  noRelationships: "No relationships in this neighborhood.",
  showBothDirections: "Show both directions",
  advancedOptions: "Advanced options",

  // header, scenarios, evaluation
  disclosure: "Precomputed experimental results.",
  scenarios: "Guided scenarios",
  scenario1Title: "Exploring and Validating Missing Candidates",
  scenario2Title: "KG Refinement through User Feedback",
  freeExplore: "Free explore",
  evaluationNav: "Experimental Evaluation",
  evaluationSparse: "Candidate Generation on Sparse Graphs",
  evaluationAdaptation: "Embedding Adaptation from User Feedback",
  comparisonUnavailable: "Comparison unavailable",
} as const;

/** Get Started: optional short outline (dataset selection happens in the workspace). */
export const GET_STARTED_STEPS = ["Explore candidate triples", "Validate candidate triples", "Refine the knowledge graph"] as const;

export const VERDICT_LABEL: Record<string, string> = {
  plausible: "Plausible",
  implausible: "Implausible",
  insufficient: "Insufficient evidence",
};
