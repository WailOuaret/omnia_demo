import { useEffect } from "react";
import "./icde.css";
import { Link } from "react-router-dom";
import { DatasetPicker } from "./components/DatasetPicker";
import { EvaluationView } from "./components/EvaluationView";
import { RefinementView } from "./components/RefinementView";
import { StageStrip } from "./components/StageStrip";
import { GenerationView, SemanticView, StructuralView } from "./components/StepViews";
import { Notice } from "./components/ui";
import { useIcde, type Step } from "./store";

const STEPS: { key: Step; label: string; subtitle: string }[] = [
  {
    key: "candidateGeneration",
    label: "Candidate Generation",
    subtitle: "Search entities, choose a scope and explore missing facts proposed by OMNIA and OMNIA+, with their evidence.",
  },
  { key: "structuralValidation", label: "Structural Validation", subtitle: "Check whether candidates fit the graph structure (TransE)." },
  { key: "semanticValidation", label: "Semantic Validation", subtitle: "Ask the LLM whether the proposed relation makes sense." },
  { key: "graphRefinement", label: "Graph Refinement", subtitle: "Accept, reject or correct candidates, then optionally learn from this feedback." },
];

export function IcdeWorkspace() {
  const st = useIcde();
  useEffect(() => {
    void st.boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("dataset", st.dataset);
    p.set("step", st.step);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [st.dataset, st.step]);
  const idx = STEPS.findIndex((s) => s.key === st.step);
  const cur = STEPS[idx];
  return (
    <div
      className="omnia-presentation icde-workspace min-h-screen bg-slate-50 text-slate-900"
      data-dataset={st.dataset}
      data-session-dataset={st.session?.dataset ?? ""}
      data-seeds={st.seeds.map((x) => x.id).join(",")}
    >
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-6 py-2.5">
          <div className="flex items-center gap-3">
            <Link to="/paper-demo" className="text-lg font-bold tracking-tight text-slate-900" title="Back to the presentation demo">
              OMNIA+
            </Link>
            <span className="hidden text-xs text-slate-500 2xl:inline">Interactive KG completion · local workspace</span>
            <span className="rounded-md border border-yellow-300 bg-yellow-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-yellow-900" title="Feature-flagged local build; not deployed">
              local preview
            </span>
            <DatasetPicker />
          </div>
          <nav aria-label="Workflow steps" className="flex flex-wrap items-center gap-1">
            {STEPS.map((s, i) => (
              <button
                key={s.key}
                type="button"
                data-testid={`step-${s.key}`}
                aria-current={st.step === s.key ? "page" : undefined}
                onClick={() => st.setStep(s.key)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                  st.step === s.key ? "border-blue-500 bg-blue-50 text-blue-900" : "border-transparent text-slate-600 hover:bg-slate-100"
                }`}
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${st.step === s.key ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-600"}`}>{i + 1}</span>
                {s.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="step-evaluation"
              aria-current={st.step === "evaluation" ? "page" : undefined}
              onClick={() => st.setStep("evaluation")}
              className={`ml-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${st.step === "evaluation" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`}
            >
              Evaluation Performance
            </button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1440px] space-y-4 px-6 py-5">
        {st.bootError ? (
          <Notice tone="rose">
            The local ICDE backend is not reachable ({st.bootError}). Start it with <code className="font-mono">OMNIA_ICDE_ENABLE=1</code> (see DEMO_WALKTHROUGH.md in the repository root).
          </Notice>
        ) : null}
        {st.datasetError ? (
          <Notice tone="rose">
            {st.datasetError}. Nothing from this dataset is shown; re-run <code className="font-mono">scripts/import_icde_artifacts.py</code> and choose another dataset meanwhile.
          </Notice>
        ) : null}
        {st.step === "evaluation" ? (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Evaluation Performance</h1>
              <p className="mt-1 text-sm text-slate-600">Matched-budget results of the archived campaign for all ten datasets, including negative and missing results.</p>
            </div>
            <EvaluationView />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight" data-testid="step-title">{cur?.label}</h1>
                <p className="mt-1 text-sm text-slate-600">{cur?.subtitle}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={idx <= 0} onClick={() => st.setStep(STEPS[idx - 1].key)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 disabled:opacity-40">
                  Previous
                </button>
                <button
                  type="button"
                  disabled={idx >= STEPS.length - 1}
                  onClick={() => st.setStep(STEPS[idx + 1].key)}
                  className="rounded-lg border border-slate-900 bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                >
                  {idx < STEPS.length - 1 ? `Next: ${STEPS[idx + 1].label}` : "Next"}
                </button>
              </div>
            </div>
            <StageStrip />
            {st.step === "candidateGeneration" ? <GenerationView /> : null}
            {st.step === "structuralValidation" ? <StructuralView /> : null}
            {st.step === "semanticValidation" ? <SemanticView /> : null}
            {st.step === "graphRefinement" ? <RefinementView /> : null}
          </>
        )}
      </main>
    </div>
  );
}
