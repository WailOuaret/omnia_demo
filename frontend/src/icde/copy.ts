/**
 * Attendee-facing copy, in one place. Terminology follows the ICDE demo paper:
 * Candidate Generation, Structural Filtering, Semantic Validation, Graph Refinement;
 * scenarios Exploring and Validating Missing Candidates / KG Refinement through User Feedback.
 * Internal identifiers and API contracts are unchanged.
 */
import type { Stage } from "./store";

export const STAGE_ORDER: readonly Stage[] = ["generation", "structural", "semantic", "refinement"];

export const STAGE_LABEL: Record<Stage, string> = {
  generation: "Candidate Generation",
  structural: "Structural Filtering",
  semantic: "Semantic Validation",
  refinement: "Graph Refinement",
};

/** Contextual label of the single forward action of each stage (shown only when its prerequisites hold). */
export const NEXT_LABEL: Record<Exclude<Stage, "refinement">, string> = {
  generation: "Next: Structural Filtering",
  structural: "Next: Semantic Validation",
  semantic: "Next: Graph Refinement",
};

export const UI = {
  // entry pages — paper title / abstract wording
  landingTitle: "OMNIA+",
  landingSubtitle: "Interactive LLM-Based Knowledge Graph Completion System",
  start: "Start",
  getStartedTitle: "Get Started",
  getStartedIntro: "Explore missing triples, examine their supporting evidence, and refine the knowledge graph.",
  startDemo: "Start demo",

  // workspace prompts — Demonstration Outline wording
  datasetPrompt: "Select a knowledge graph to begin.",
  entityPrompt: "Search for an entity, or choose a suggested starting point.",
  regionPrompt: "Choose the neighbourhood depth, then explore candidate triples for the selected region.",
  candidatePrompt: "Review the generated candidate set, then continue with the full population.",
  structuralPrompt: "Review retained and filtered-out candidates with their TransE distances and the verified threshold.",
  semanticPrompt: "Review LLM verdicts for the structurally retained candidates. Selection is optional.",
  reviewPrompt: "Review the eligible candidate queue. Accept, reject, mark uncertain, or correct — selection opens the decision controls.",
  reviewDonePrompt: "Compare the original and refined knowledge graph, or review another candidate.",
  loadingGraph: "Loading graph…",

  // candidate generation
  exploreCandidates: "Explore candidates",
  updateCandidates: "Refresh candidates",
  retrievingCandidates: "Retrieving candidates…",
  emptyCandidates: "No candidate triples for this selection.",
  regionTooltip: "Uses the entities selected when you explore candidates.",
  neighborhoodHelp: "Choose how far to explore from the selected entity. 1 hop = direct connections; 2 hops = up to two connections; 3 hops = up to three connections.",
  scopeHelp: "Selected entities: candidate triples involving a selected entity (as head or tail). Visible neighbourhood: candidate triples involving any entity shown in the graph.",
  regionChanged: "The graph selection has changed.",
  whyProposed: "Supporting evidence",
  showEvidence: "Highlight on graph",
  hideEvidence: "Clear graph highlight",
  cohortReadyHint: "Candidates for this region are ready. Continue with the full set, or select a triple to inspect its evidence.",
  structuralBatchHint: "Candidates with TransE distance below the verified threshold are retained for semantic validation.",
  semanticBatchHint: "Recorded LLM verdicts for structurally retained candidates. Selection is optional.",
  ruleDetails: "Rule details",
  clusteringLabel: "Clustering",
  twoHopRuleLabel: "Two-hop rule",
  bothMethodsLabel: "Both methods",

  // structural filtering
  inspectStructural: "Inspect structural assessment",
  missingStructural: "No structural assessment is available for this candidate.",
  continueWithoutStructural: "Continue without structural assessment",
  filteringDecisionMissing: "Filtering decision not recorded.",
  lowerDistance: "Lower TransE distance indicates greater structural plausibility.",

  // semantic validation
  inspectSemantic: "Inspect semantic assessment",
  missingSemantic: "No semantic assessment is available for this candidate.",
  continueWithoutSemantic: "Continue without semantic assessment",
  precomputedAssessment: "Prepared result — not a confirmed fact.",

  // graph refinement through user feedback
  viewGraphChanges: "View refined knowledge graph",
  reviewAnother: "Review another candidate",
  chooseAnother: "Choose another candidate",
  inspectRefinementExperiments: "Inspect embedding adaptation experiments",
  refinementTitle: "KG refinement through user feedback",
  originalKg: "Original KG",
  refinedKg: "Refined KG",
  refinedGraph: "Refined knowledge graph",
  noAdditions: "No new triples added",
  addedStatus: "Accepted and added to the knowledge graph.",
  rejectedStatus: "Rejected. The candidate is not added; the original graph is unchanged.",
  uncertainStatus: "Marked uncertain and kept for further review.",
  correctedStatus: "Correction confirmed. The replacement is added to the knowledge graph.",
  correctedObservedStatus: "Correction confirmed. The replacement is already in the original graph.",
  recordedExperiment: "Recorded experiment. Your review does not retrain the embedding model here.",
  refinementExperimentsTitle: "Embedding adaptation experiments",

  // graph
  graphExplorer: "Graph Explorer",
  backToWorkflow: "Back to workflow",
  backTo: "Back:",
  home: "Home",
  startOver: "Start over",
  startOverConfirm: "Start a new exploration? Your review decisions stay saved for this dataset.",
  cancel: "Cancel",
  fitGraph: "Fit graph",
  noIncoming: "No incoming relationships in this neighbourhood.",
  noOutgoing: "No outgoing relationships in this neighbourhood.",
  noRelationships: "No relationships in this neighbourhood.",
  showBothDirections: "Show both directions",
  // header / evaluation copy still used by EvaluationView and GuideBar
  disclosure: "Prepared results.",
  scenarios: "Demonstration scenarios",
  scenario1Title: "Exploring and Validating Missing Candidates",
  scenario2Title: "KG Refinement through User Feedback",
  freeExplore: "Browse freely",
  evaluationNav: "Experimental Evaluation",
  evaluationSparse: "Candidate Generation on Sparse Graphs",
  evaluationAdaptation: "Embedding Adaptation from User Feedback",
  comparisonUnavailable: "Comparison unavailable",
} as const;

/** Get Started outline aligned with the demonstration paper. */
export const GET_STARTED_STEPS = ["Explore candidate triples", "Validate candidates", "Refine the knowledge graph"] as const;

export const VERDICT_LABEL: Record<string, string> = {
  plausible: "Plausible",
  implausible: "Implausible",
  insufficient: "Insufficient evidence",
  uncertain: "Uncertain",
};
