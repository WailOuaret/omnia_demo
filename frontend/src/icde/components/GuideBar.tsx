/**
 * Guided scenarios: hints over the SAME workspace and interaction code as free exploration. A scenario only
 * opens its dataset around the case entity; every later step (retrieval, candidate selection, assessments,
 * review) is done by the attendee. The hint is derived from the workflow state, so it can never describe
 * another screen. Cases come from GUIDED_CASES.json and were chosen because their evidence was recorded —
 * they are examples, not random samples.
 */
import { tripleKey, type GuidedCase } from "../archiveTypes";
import { UI } from "../copy";
import { display } from "../selectors";
import { useIcde } from "../store";
import type { WorkflowUI } from "../visibility";
import { Btn } from "./ui";

function caseOf(kind: string): GuidedCase | null {
  const det = useIcde.getState().detailDs.value;
  return (det?.guided_cases ?? []).find((x) => x.kind === kind) ?? null;
}

async function openAround(ds: string, kind: string) {
  const st = useIcde.getState;
  await st().openDataset(ds, { reload: true });
  const c = caseOf(kind);
  if (!c || !st().datasetVersion) return;
  useIcde.setState({ seeds: [{ id: c.triple[0], label: c.labels?.[0] ?? null }] });
  await st().loadNeighborhood({ fit: true });
}

/** Start a scenario: a fresh workspace on the scenario dataset, centred on the case entity. */
export async function guided(n: 1 | 2) {
  const st = useIcde.getState;
  st().resetWorkspace();
  st().setGuide({ scenario: n, paused: false, example: n === 1 ? "complete-chain" : undefined });
  // Scenario 1 primary = NELL23K flowers→insects (complete chain). Scenario 2 = CoDEx-M review.
  await openAround(n === 1 ? "NELL23K" : "CoDEx-M", n === 1 ? "complete-chain" : "generation+rule+llm");
}

/** Scenario 1: optional secondary sparse example (WD-singer) when the attendee asks for another case. */
export async function completeChainExample() {
  const st = useIcde.getState;
  const g = st().guide;
  st().setGuide({ scenario: g?.scenario ?? 1, paused: false });
  await openAround("WD-singer", "generation+rule+llm");
}

export function freeExplore() {
  const st = useIcde.getState();
  st.setGuide(null);
  st.setExploreMode("free");
}

const tripleName = (c: GuidedCase | null) => (c ? `${display(c.triple[0], c.labels?.[0])} — ${display(c.triple[1], c.labels?.[1])} → ${display(c.triple[2], c.labels?.[2])}` : "the example candidate");

/** The hint for the current state of the workflow. */
function hint(ui: WorkflowUI, scenario: 1 | 2, example: boolean): { text: string; alt?: "complete-chain" } {
  const s = useIcde.getState();
  const c = caseOf(example ? "complete-chain" : "generation+rule+llm");
  const head = c ? display(c.triple[0], c.labels?.[0]) : "the example entity";
  const isCase = Boolean(c && s.selectedKey === tripleKey(...c.triple));
  if (s.page === "summary")
    return { text: scenario === 1 ? "Original KG and refined KG side by side: only accepted or corrected triples are added. Review another candidate, or exit the guide." : "Your decisions refine this graph only. Inspect the refinement experiments recorded on CoDEx-M." };
  if (s.page === "adaptation") return { text: "Select a recorded run to compare average precision before and after its update. Your decisions in this demo do not retrain the model." };
  if (s.page === "evaluation") return { text: "Experimental Evaluation is separate from the workflow; your graph and review are kept." };
  switch (ui.phase) {
    case "no-dataset":
    case "dataset-loading":
    case "dataset-ready":
    case "graph-loading":
      return { text: `Opening the observed graph around ${head}…` };
    case "graph-error":
    case "graph-empty":
      return { text: "The observed graph could not be shown. Select another entity." };
    case "observed-ready":
      return { text: `This is the observed knowledge graph around ${head}. Choose Explore candidates to retrieve candidate triples for this region.` };
    case "candidates-loading":
      return { text: UI.retrievingCandidates };
    case "candidates-error":
    case "candidates-empty":
      return { text: "No candidate triples for this selection. Choose another entity or region." };
    case "candidates-ready":
      return { text: `Dashed edges are proposed triples. Select ${tripleName(c)} in the list or on the graph.` };
    case "candidate-selected":
      return { text: isCase ? "Inspect how this candidate was generated, then continue to structural filtering." : "You chose another candidate; the guide continues with your choice." };
    case "structural-ready":
      return { text: UI.structuralPrompt };
    case "structural-resolved":
      return s.assess.structural === "available"
        ? { text: `${UI.lowerDistance} Continue to semantic validation.` }
        : { text: "Structural Filtering was skipped for this candidate. Continue to semantic validation, or open a complete-chain example.", alt: scenario === 1 && !example ? "complete-chain" : undefined };
    case "semantic-ready":
      return { text: UI.semanticPrompt };
    case "semantic-resolved":
      return { text: `${UI.precomputedAssessment} Continue to graph refinement.` };
    case "review-ready":
      return { text: scenario === 2 ? "Accept, reject, mark as uncertain, or correct. Only accepted or corrected triples are added to the refined KG." : UI.reviewPrompt };
    case "review-resolved":
      return { text: UI.reviewDonePrompt };
    default:
      return { text: "" };
  }
}

export function GuideBar({ ui }: { ui: WorkflowUI }) {
  const s = useIcde();
  const g = s.guide;
  if (!g) return null;
  const title = g.scenario === 1 ? UI.scenario1Title : UI.scenario2Title;
  if (g.paused) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700" data-testid="guide-bar" data-paused="true" role="region" aria-label="Guided scenario">
        <span className="font-medium">
          Scenario {g.scenario} paused · {title}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Btn small onClick={() => s.setGuide({ ...g, paused: false })} testId="guide-resume">
            Resume guide
          </Btn>
          <button type="button" className="text-[12.5px] text-slate-600 underline" onClick={freeExplore} data-testid="guide-exit">
            Exit guide
          </button>
        </span>
      </div>
    );
  }
  const h = hint(ui, g.scenario, g.example === "complete-chain");
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[13.5px] text-blue-950" data-testid="guide-bar" role="region" aria-label="Guided scenario">
      <span className="shrink-0 text-[12px] font-semibold uppercase tracking-wide text-blue-800">Scenario {g.scenario}</span>
      <span className="min-w-0 flex-1" data-testid="guide-text" aria-live="polite">
        {h.text}
        {h.alt ? (
          <button type="button" className="ml-1 font-medium text-blue-800 underline" onClick={() => void completeChainExample()} data-testid="guide-alt-example">
            Open the NELL23K example
          </button>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <button type="button" className="text-[12.5px] text-blue-800 underline" onClick={() => s.setGuide({ ...g, paused: true })} data-testid="guide-pause">
          Pause
        </button>
        <button type="button" className="text-[12.5px] text-blue-800 underline" onClick={freeExplore} data-testid="guide-exit">
          Exit guide
        </button>
      </span>
    </div>
  );
}
