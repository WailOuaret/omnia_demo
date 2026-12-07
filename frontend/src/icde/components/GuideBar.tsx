/**
 * Guided scenarios: short scripts over the SAME interaction code as free exploration. Each step only
 * reads recorded results (region, proposals, evidence, recorded assessments) or changes the attendee's
 * session; nothing is generated, scored or judged. Cases come from GUIDED_CASES.json, selected for
 * evidence availability — they are examples, not representative random samples.
 */
import { tripleKey } from "../archiveTypes";
import { display } from "../selectors";
import { useIcde } from "../store";
import { Btn } from "./ui";

type Case = { kind: string; triple: [string, string, string]; labels?: (string | null)[] };

function caseOf(kind: string): Case | null {
  const det = useIcde.getState().detailDs.value;
  const cs = (det?.guided_cases ?? []) as Case[];
  return cs.find((x) => x.kind === kind) ?? null;
}

async function waitFor(pred: () => boolean, ms = 15000) {
  const t0 = Date.now();
  while (!pred() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100));
  return pred();
}

/** Open a dataset around one entity: the original observed neighbourhood only (no proposals yet). */
async function openAround(ds: string, kind: string): Promise<Case | null> {
  const st = useIcde.getState;
  st().setGraphExplore("entity");
  await st().openDataset(ds, { reload: true });
  const c = caseOf(kind) ?? caseOf("generation+rule+llm");
  if (!c) return null;
  useIcde.setState({ seeds: [{ id: c.triple[0], label: c.labels?.[0] ?? null }], selection: [], branches: [], retained: [], graphMode: "before", stage: "generation", page: "workspace" });
  await st().loadNeighborhood();
  return c;
}

/** Confirm the region (the case entity, head-in-region, top-ranked) and select the case proposal. */
async function exploreCase(c: Case) {
  const st = useIcde.getState;
  st().setScope({ scopeMode: "seeds", policy: "head", population: "global_topB", candidateRelations: [] });
  await st().commitScope();
  await st().selectCandidate(tripleKey(...c.triple), "guided");
}

export async function guided(n: 1 | 2) {
  const st = useIcde.getState;
  st().setGuide(null);
  st().setExploreMode("guided");
  const c = await openAround(n === 1 ? "WD-singer" : "CoDEx-M", "generation+rule+llm");
  if (!c) return;
  if (n === 1) {
    st().setGuide({ scenario: 1, step: 0 });
    return;
  }
  await exploreCase(c);
  st().setStage("refinement");
  st().setTray("session");
  st().setGuide({ scenario: 2, step: 0 });
}

/** The separate NELL23K example: a different candidate whose records happen to exist in every track. */
export async function completeChainExample() {
  const st = useIcde.getState;
  const c = await openAround("NELL23K", "complete-chain");
  if (!c) return;
  await exploreCase(c);
  st().setStage("structural");
  st().setGuide({ scenario: 1, step: 3, note: "Different dataset and candidate: its structural and LLM records are independent assessments, not one sequentially gated run." });
}

export function freeExplore() {
  const st = useIcde.getState();
  st.setGuide(null);
  st.setExploreMode("free");
  // Keep the current dataset/region; only leave the guided script.
  const p = new URLSearchParams(window.location.search);
  p.delete("scenario");
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${p.toString()}`);
}

async function next() {
  const st = useIcde.getState;
  const g = st().guide;
  if (!g) return;
  const c = caseOf(g.note ? "complete-chain" : "generation+rule+llm") ?? caseOf("generation+rule+llm");
  if (g.scenario === 1) {
    if (g.step === 0 && c) {
      await exploreCase(c);
      st().setGuide({ scenario: 1, step: 1 });
    } else if (g.step === 1) {
      await waitFor(() => st().detail.state === "ready" || st().detail.state === "error");
      st().showEvidence();
      st().setGuide({ ...g, step: 2 });
    } else if (g.step === 2) {
      st().setStage("structural");
      st().setRevealStructural(true);
      st().setGuide({ ...g, step: 3 });
    } else if (g.step === 3) {
      st().setStage("semantic");
      st().setRevealSemantic(true);
      st().setGuide({ ...g, step: 4 });
    } else if (g.step === 4) {
      st().setStage("refinement");
      st().setGuide({ ...g, step: 5 });
    } else if (g.step === 5) {
      st().openSummary();
      st().setGuide({ ...g, step: 6 });
    } else st().setGuide(null);
    return;
  }
  if (g.step === 0) {
    st().openSummary();
    st().setGuide({ scenario: 2, step: 1 });
  } else if (g.step === 1) {
    st().setStage("refinement");
    st().setTray("adaptation");
    st().setGuide({ scenario: 2, step: 2 });
  } else st().setGuide(null);
}

export function GuideBar() {
  const s = useIcde();
  const g = s.guide;
  if (!g) return null;
  const c = caseOf(g.note ? "complete-chain" : "generation+rule+llm");
  const head = c ? display(c.triple[0], c.labels?.[0]) : "the selected entity";
  const triple = c ? `${display(c.triple[0], c.labels?.[0])} → ${display(c.triple[1], c.labels?.[1])} → ${display(c.triple[2], c.labels?.[2])}` : "the selected proposal";
  type Where = "generation" | "structural" | "semantic" | "refinement" | "summary";
  const S1: { text: string; action: string; at: Where }[] = [
    { text: `This is the original graph around ${head}. Choose an entity or explore its neighbours, then retrieve the candidate triples recorded for this region.`, action: "Explore candidate triples", at: "generation" },
    { text: `Dashed edges are recorded proposals for this region. Selected: ${triple}. Compare OMNIA and OMNIA+ in the list below, then see why it was proposed.`, action: "Show evidence", at: "generation" },
    { text: "Highlighted: observed edges that support the recorded proposal. Reconstructed paths are labelled as such; a rule is a statistical pattern, not proof.", action: "Structural Filtering", at: "generation" },
    { text: "Structural Filtering shows the TransE distance recorded for this exact triple, or says that none was recorded (missing is not a rejection).", action: "Semantic Validation", at: "structural" },
    { text: "Semantic Validation shows the recorded LLM verdict for the same triple. A plausible verdict is not a verified fact.", action: "Interactive Validation", at: "semantic" },
    { text: "Your turn: accept, reject, mark uncertain or correct proposals in the Details panel. Review updates the refined knowledge graph overlay only.", action: "View graph changes", at: "refinement" },
    { text: "Original graph versus your refined graph, and what OMNIA and OMNIA+ proposed for this region — exact counts from the recorded results.", action: "Finish", at: "summary" },
  ];
  const S2: { text: string; action: string; at: Where }[] = [
    { text: `CoDEx-M review: the proposal ${triple} is selected. Review it (and others) in the Details panel; decisions update the refined knowledge graph overlay only.`, action: "View graph changes", at: "refinement" },
    { text: "Before and after: the original graph and your refined graph, with exact counts of what you added.", action: "Recorded adaptation experiments", at: "summary" },
    { text: "Archived CoDEx-M feedback experiments, including negative outcomes. Your session did not produce or change these records; nothing is trained here.", action: "Finish", at: "refinement" },
  ];
  const steps = g.scenario === 1 ? S1 : S2;
  const step = steps[Math.min(g.step, steps.length - 1)];
  const where: Where = s.page === "summary" ? "summary" : s.stage;
  if (where !== step.at) {
    // the attendee navigated on their own: never show a step text that describes another screen
    return (
      <div className="flex flex-wrap items-center gap-2 border-b border-blue-100 bg-blue-50/70 px-3 py-1.5 text-[13px] text-blue-950" data-testid="guide-bar" data-paused="true" role="region" aria-label="Guided scenario">
        <span className="shrink-0 rounded bg-slate-500 px-1.5 py-0.5 text-[11px] font-semibold text-white">Scenario {g.scenario} paused</span>
        <span className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1" data-testid="guide-text">
          You are exploring freely. Your region, selection and decisions are kept.
        </span>
        <Btn small variant="primary" onClick={() => (step.at === "summary" ? s.openSummary() : s.setStage(step.at))} testId="guide-resume">
          Resume guide
        </Btn>
        <button type="button" className="text-xs text-blue-800 underline" onClick={() => s.setGuide(null)} data-testid="guide-exit">
          Exit guide
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-blue-100 bg-blue-50/70 px-3 py-1.5 text-[13px] text-blue-950" data-testid="guide-bar" role="region" aria-label="Guided scenario">
      <span className="shrink-0 rounded bg-blue-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
        Scenario {g.scenario} · {Math.min(g.step, steps.length - 1) + 1}/{steps.length}
      </span>
      <span className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1" data-testid="guide-text">
        {step.text}
        {g.note ? <em className="ml-1 text-blue-800">{g.note}</em> : null}
      </span>
      {g.scenario === 1 && g.step === 3 && !g.note ? (
        <button type="button" className="text-xs text-blue-800 underline" onClick={() => void completeChainExample()} data-testid="guide-alt-example">
          Another example with every recorded assessment
        </button>
      ) : null}
      <span className="flex-1 sm:hidden" aria-hidden />
      <Btn small variant="primary" onClick={() => void next()} testId="guide-next">
        {step.action}
      </Btn>
      <button type="button" className="text-xs text-blue-800 underline" onClick={() => s.setGuide(null)} data-testid="guide-exit">
        Exit guide
      </button>
    </div>
  );
}
