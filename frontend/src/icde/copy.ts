/**
 * Attendee-facing copy. Terminology follows the attached ICDE manuscript (paper.md).
 * Internal IDs / API contracts are unchanged.
 */
import type { Stage } from "./store";

export const STAGE_ORDER: readonly Stage[] = ["generation", "structural", "semantic", "refinement"];

export const STAGE_LABEL: Record<Stage, string> = {
  generation: "Candidate Generation",
  structural: "Structural Filtering",
  semantic: "Semantic Validation",
  refinement: "Interactive Validation",
};

export const STAGE_QUESTION: Record<Stage, string> = {
  generation: "Why was this triple proposed?",
  structural: "Does it fit the graph structure?",
  semantic: "How did the LLM assess this triple?",
  refinement: "How should this candidate be reviewed?",
};

export const STAGE_HINT: Record<Stage, string> = {
  generation: "Select a candidate triple to inspect its recorded generation evidence.",
  structural: "Inspect the recorded structural assessment for the selected triple.",
  semantic: "Inspect the recorded semantic assessment for the selected triple.",
  refinement: "Accept, reject, mark uncertain, or correct the selected candidate. The original graph stays unchanged.",
};

export const UI = {
  datasetPrompt: "Select a dataset to begin.",
  entityPrompt: "Select an entity to explore its neighborhood.",
  regionPrompt: "Choose a region and inspect candidate triples.",
  candidatePrompt: "Select a candidate triple to inspect its evidence.",
  exploreCandidates: "Explore candidate triples",
  updateCandidates: "Update candidates",
  retrievingCandidates: "Retrieving candidate triples…",
  loadingGraph: "Loading graph…",
  emptyCandidates: "No recorded candidate triples in this region.",
  missingStructural: "No structural assessment available for this candidate.",
  missingSemantic: "No semantic assessment available for this candidate.",
  graphExplorer: "Graph Explorer",
  backToWorkflow: "Back to Workflow",
  fitGraph: "Fit graph",
  refinedGraph: "Refined knowledge graph",
  originalKg: "Original KG",
  refinedKg: "Refined KG",
  viewGraphChanges: "View graph changes",
  inspectRefinementExperiments: "Inspect refinement experiments",
  disclosure: "This demonstration uses precomputed experimental results.",
  scenario1Title: "Exploring and Validating Missing Candidates",
  scenario2Title: "KG Refinement through User Feedback",
  evaluationNav: "Experimental Evaluation",
  whyProposed: "Why was this triple proposed?",
  inspectStructural: "Inspect structural assessment",
  inspectSemantic: "Inspect semantic assessment",
  continueWithoutAssessment: "Continue without assessment",
  filteringDecisionMissing: "Filtering decision not recorded.",
  precomputedAssessment: "Precomputed model assessment.",
  noReviewYet: "No candidate triples reviewed yet.",
  noAdditions: "No new triples added.",
} as const;

export const GET_STARTED_STEPS = [
  {
    n: 1,
    title: "Select a dataset",
    detail: "Choose a knowledge graph.",
  },
  {
    n: 2,
    title: "Explore candidate triples",
    detail: "Inspect missing triples.",
  },
  {
    n: 3,
    title: "Validate candidate triples",
    detail: "Inspect structural filtering and semantic validation.",
  },
  {
    n: 4,
    title: "Refine the knowledge graph",
    detail: "Review proposed candidates and inspect the refinement experiments separately.",
  },
] as const;
