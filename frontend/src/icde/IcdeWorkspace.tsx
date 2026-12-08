/**
 * The ICDE workspace shell: header, compact stepper, a contextual left sidebar, one large main area and a
 * right inspector that exists only once a candidate triple is explicitly selected.
 *
 * What is mounted is derived from one pure workflow state (deriveUI in visibility.ts): nothing appears before
 * it can be used, a stage opens only when its prerequisites hold, and nothing advances by itself. Guided
 * scenarios and free exploration use this same shell; Graph Explorer is a presentation mode of the same
 * mounted state (see layout.ts), never another pipeline.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./icde.css";
import { CandidateList, CandidatePicker, GenerationPanel, NodeInspector, ReviewPanel } from "./components/CandidatePanels";
import { EvaluationView } from "./components/EvaluationView";
import { GraphToolbar } from "./components/GraphToolbar";
import { freeExplore, GuideBar, guided } from "./components/GuideBar";
import { GraphCounts, GraphLegend, useGraphModel, useGraphUi, useWorkspaceSpec, WorkspaceGraph } from "./components/IcdeGraph";
import { AdaptationView } from "./components/RefinementView";
import { Sidebar } from "./components/ScopePanel";
import { SemanticPanel, StructuralPanel } from "./components/StepViews";
import { HeaderNav, StageBackBtn } from "./components/StageNav";
import { SummaryView } from "./components/SummaryView";
import { WorkflowStepper } from "./components/WorkflowStepper";
import { Btn, Notice, Spinner } from "./components/ui";
import { STAGE_LABEL, STAGE_ORDER, UI } from "./copy";
import { exitFullscreen, useLayout } from "./layout";
import { navigateFromUrl, readUrl, syncUrl, useIcde } from "./store";
import { deriveUI, type WorkflowUI } from "./visibility";

export { freeExplore, guided };

export const DISCLOSURE = UI.disclosure;

// ------------------------------------------------------------------ header

function Header({ expanded }: { expanded: boolean }) {
  const s = useIcde();
  const n = STAGE_ORDER.indexOf(s.stage) + 1;
  return (
    <header className={`relative flex items-center gap-2 border-b border-slate-200 bg-white ${expanded ? "px-3 py-1.5" : "px-4 py-2"}`} data-testid="icde-header">
      <a href="/paper-demo" className="text-[18px] font-bold tracking-tight text-slate-900 hover:text-blue-800" data-testid="brand-home" title={UI.home}>
        OMNIA+
      </a>
      {expanded ? (
        <span className="min-w-0 truncate text-[14px] text-slate-600" data-testid="x-context">
          {UI.graphExplorer} · {n}. {STAGE_LABEL[s.stage]}
        </span>
      ) : null}
      {expanded ? (
        <div className="ml-auto">
          <Btn small variant="primary" onClick={exitFullscreen} testId="x-exit">
            {UI.backToWorkflow}
          </Btn>
        </div>
      ) : (
        <HeaderNav />
      )}
    </header>
  );
}

// ------------------------------------------------------------------ main area

/** The one contextual instruction of the current state (replaced by the guide's hint during a scenario). */
function instructionText(ui: WorkflowUI): string | null {
  const s = useIcde.getState();
  // Prefer the current scientific stage once a candidate population is loaded.
  if (ui.hasCandidates) {
    if (s.stage === "structural") return UI.structuralPrompt;
    if (s.stage === "semantic") return UI.semanticPrompt;
    if (s.stage === "refinement") return (s.session?.decisions.length ?? 0) > 0 ? UI.reviewDonePrompt : UI.reviewPrompt;
    return UI.candidatePrompt;
  }
  switch (ui.phase) {
    case "no-dataset":
      return UI.datasetPrompt;
    case "dataset-ready":
      return UI.entityPrompt;
    case "observed-ready":
      return s.committed && s.scopeDirty() ? UI.regionChanged : UI.regionPrompt;
    case "candidates-ready":
    case "candidate-selected":
      return UI.candidatePrompt;
    case "structural-ready":
    case "structural-resolved":
      return UI.structuralPrompt;
    case "semantic-ready":
    case "semantic-resolved":
      return UI.semanticPrompt;
    case "review-ready":
      return UI.reviewPrompt;
    case "review-resolved":
      return UI.reviewDonePrompt;
    default:
      return null; // loading, empty and error states speak for themselves below
  }
}

/** Visible graph heading: empty on the initial observed view; keep Original/Refined labels only where comparison needs them. */
function graphTitle(ui: WorkflowUI, stage: string): string {
  const s = useIcde.getState();
  if (stage === "refinement" && (s.session?.decisions.length ?? 0) > 0) return UI.refinedGraph;
  if (stage === "refinement") return "Observed knowledge graph";
  if (stage === "structural") return "Structural filtering on the observed graph";
  if (stage === "semantic") return "Semantic validation on the observed graph";
  if (stage === "generation" && ui.hasCandidates) return "Candidate triples on the observed graph";
  return "";
}

function WorkspaceMain({ ui }: { ui: WorkflowUI }) {
  const s = useIcde();
  const expanded = useLayout((l) => l.expanded);
  const model = useGraphModel(useWorkspaceSpec());
  const text = instructionText(ui);
  return (
    <main className={`icde-main ${expanded ? "icde-main-expanded" : ""}`} aria-label="Workspace" data-testid="workspace-main">
      {!expanded && s.guide ? (
        <GuideBar ui={ui} />
      ) : !expanded && text ? (
        <p className="text-[15px] leading-snug text-slate-700" data-testid="instruction" aria-live="polite">
          {text}
        </p>
      ) : null}
      {s.detailDs.state === "error" ? (
        <Notice tone="rose" testId="dataset-error">
          {s.detailDs.error}. Nothing from this dataset is shown; choose another dataset.
        </Notice>
      ) : null}
      {ui.phase === "dataset-loading" && s.detailDs.state !== "error" ? <Spinner label={`Opening ${s.dataset}…`} /> : null}
      {ui.phase === "graph-loading" && !ui.showGraph ? <Spinner label={UI.loadingGraph} /> : null}
      {ui.phase === "graph-error" ? (
        <Notice tone="rose" testId="graph-error" live="polite">
          The observed graph could not be read: {s.nb.error}{" "}
          <button type="button" className="underline" onClick={() => void s.loadNeighborhood({ fit: true })} data-testid="graph-retry">
            Retry
          </button>
        </Notice>
      ) : null}
      {ui.phase === "graph-empty" ? (
        <Notice testId="graph-empty" live="polite">
          {UI.noRelationships} Select another entity.
        </Notice>
      ) : null}
      {ui.showGraph ? (
        <section className="icde-graph-card" aria-label="Graph">
          <GraphToolbar title={graphTitle(ui, s.stage)} />
          <div className="icde-graph-canvas" data-testid="graph-canvas">
            <WorkspaceGraph model={model} />
            {s.nb.state === "loading" ? (
              <div className="pointer-events-none absolute right-3 top-3 z-10 rounded-md border border-slate-200 bg-white px-2 py-1 shadow-sm">
                <Spinner label={UI.loadingGraph} />
              </div>
            ) : null}
            {s.selectedNode ? (
              <div className="absolute left-3 top-3 z-20">
                <NodeInspector />
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-200 px-3 py-1.5">
            {/* steps 2–4: the legend only; drawing statistics stay in Candidate Generation and Graph Explorer */}
            {s.stage === "generation" || expanded ? <GraphCounts model={model} details={expanded} /> : null}
            <GraphLegend model={model} />
          </div>
        </section>
      ) : null}
      {!expanded && ui.showCandidateSection ? (
        <section className="icde-candidates" aria-label="Candidate triples">
          <CandidateList />
        </section>
      ) : null}
    </main>
  );
}

/** The right inspector: the panel of the current stage for the explicitly selected candidate. */
function Inspector({ ui }: { ui: WorkflowUI }) {
  const s = useIcde();
  const body = ui.showGenerationInspector ? (
    <GenerationPanel />
  ) : ui.showStructural ? (
    <StructuralPanel />
  ) : ui.showSemantic ? (
    <SemanticPanel />
  ) : ui.showReview ? (
    <ReviewPanel />
  ) : s.stage === "refinement" && s.pickerOpen ? (
    <CandidatePicker />
  ) : null;
  if (!body) return null;
  return (
    <aside className="icde-inspector" aria-label={`${STAGE_LABEL[s.stage]} details`} data-testid="inspector">
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-500" data-testid="inspector-stage">
          {STAGE_ORDER.indexOf(s.stage) + 1}. {STAGE_LABEL[s.stage]}
        </span>
        {ui.showGenerationInspector ? (
          <button type="button" aria-label="Clear the selected candidate" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => void s.selectCandidate(null)} data-testid="inspector-close">
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{body}</div>
    </aside>
  );
}

// ------------------------------------------------------------------ shell

export function IcdeWorkspace() {
  const s = useIcde();
  const expanded = useLayout((l) => l.expanded);
  const root = useRef<HTMLDivElement>(null);

  // A normal entry (no deep link) starts genuinely empty, also when the tab still holds an earlier visit.
  useLayoutEffect(() => {
    const st = useIcde.getState();
    const req = readUrl();
    const scenario = new URLSearchParams(window.location.search).get("scenario");
    if (st.bootState !== "ready" || req.dataset || scenario) return;
    if (st.dataset || st.guide || st.page !== "workspace") st.resetWorkspace();
    if (req.page === "evaluation") st.setPage("evaluation");
  }, []);
  useEffect(() => {
    void useIcde.getState().boot();
  }, []);
  // ?scenario=1|2 starts that guided scenario once the archive answered
  useEffect(() => {
    if (s.bootState !== "ready") return;
    const p = new URLSearchParams(window.location.search);
    const sc = p.get("scenario");
    if (sc !== "1" && sc !== "2") return;
    p.delete("scenario");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${p.toString()}`);
    void guided(sc === "2" ? 2 : 1);
  }, [s.bootState]);
  // the address bar mirrors the request (dataset, entities, candidate, stage); it is validated on reload
  useEffect(() => {
    if (s.bootState !== "ready") return;
    const st = useIcde.getState();
    syncUrl({ dataset: st.dataset, stage: st.stage, page: st.page, entities: st.seeds.map((x) => x.id), candidate: st.selectedKey, scenario: st.guide?.scenario ?? null });
  }, [s.bootState, s.dataset, s.stage, s.page, s.seeds, s.selectedKey, s.guide]);

  // Browser Back/Forward move between workflow stages (each stage change is a history entry).
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname.startsWith("/icde")) navigateFromUrl();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Graph Explorer: register the root, follow the native state, Escape returns (after an open dialog/menu closes)
  useEffect(() => {
    useLayout.setState({ root: root.current });
    const onChange = () => {
      if (!document.fullscreenElement && useLayout.getState().native) exitFullscreen();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !useLayout.getState().expanded) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const g = useGraphUi.getState();
      if (g.previewNode || g.menu || document.querySelector('.icde-workspace [role="dialog"], .icde-workspace [role="menu"], [data-testid="graph-more-panel"]')) return;
      exitFullscreen();
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("keydown", onKey, true);
      exitFullscreen();
      useLayout.setState({ root: null });
    };
  }, []);
  useEffect(() => {
    if (s.page === "evaluation" || s.page === "adaptation") exitFullscreen();
  }, [s.page]);

  const ui = deriveUI(s.workflowFacts());
  const graphPages = s.page === "workspace" || s.page === "summary";
  const showInspector = s.page === "workspace" && (ui.showStagePanel || (s.stage === "refinement" && s.pickerOpen));
  // a guided scenario keeps its hint on the pages outside the workflow view (summary, experiments, evaluation)
  const guideSlot = s.guide ? (
    <div className="mx-auto w-full max-w-6xl shrink-0 px-4 pt-4">
      <GuideBar ui={ui} />
    </div>
  ) : null;
  return (
    <div
      ref={root}
      className={`omnia-presentation icde-workspace icde-shell ${expanded ? "icde-expanded" : ""}`}
      data-dataset={s.dataset}
      data-session-dataset={s.session?.dataset ?? ""}
      data-seeds={s.seeds.map((x) => x.id).join(",")}
      data-selected={s.selectedKey ?? ""}
      data-stage={s.stage}
      data-page={s.page}
      data-phase={ui.phase}
      data-expanded={expanded ? "true" : "false"}
      data-session-revision={s.session ? `${s.session.id}:${s.session.revision}` : ""}
    >
      <Header expanded={expanded} />
      {s.health && s.health.loaded_research_or_model_modules.length ? (
        <Notice tone="rose">Warning: the service reports loaded research/model modules ({s.health.loaded_research_or_model_modules.join(", ")}).</Notice>
      ) : null}
      {s.notice ? (
        <div className="border-b border-yellow-200 bg-yellow-50 px-4 py-2 text-[14px] text-yellow-950" role="status" data-testid="notice">
          {s.notice}{" "}
          <button type="button" className="underline" onClick={s.dismissNotice}>
            Dismiss
          </button>
        </div>
      ) : null}
      {s.bootState === "error" ? (
        <div className="p-4">
          <Notice tone="rose" testId="backend-unavailable" live="assertive">
            The recorded-results service is not reachable ({s.bootError}). It may be waking up; wait a moment and{" "}
            <button type="button" className="underline" onClick={() => (useIcde.setState({ bootState: "idle" }), void s.boot())} data-testid="retry-boot">
              retry
            </button>
            . No data is shown until the archive answers.
          </Notice>
        </div>
      ) : s.bootState !== "ready" ? (
        <div className="p-4">
          <Spinner label="Opening the recorded results…" />
        </div>
      ) : s.page === "evaluation" ? (
        <main className="icde-page" aria-label={UI.evaluationNav}>
          {guideSlot}
          <EvaluationView />
        </main>
      ) : s.page === "adaptation" ? (
        <main className="icde-page" aria-label={UI.refinementExperimentsTitle}>
          {guideSlot}
          <AdaptationView />
        </main>
      ) : graphPages ? (
        <>
          {ui.showStepper && !expanded ? (
            <div className="icde-stepper-row border-b border-slate-200 bg-white" data-testid="stepper-row">
              <div className="icde-stepper-back">{s.page === "workspace" ? <StageBackBtn small /> : null}</div>
              <WorkflowStepper stage={s.stage} status={ui.status} reachable={ui.reachable} onVisit={(st) => s.goToStage(st)} />
              <div className="icde-stepper-back" aria-hidden />
            </div>
          ) : null}
          <div className={`icde-body ${expanded ? "no-sidebar" : ""} ${showInspector && !expanded ? "has-inspector" : ""}`}>
            {!expanded ? (
              <aside className="icde-sidebar" aria-label="Dataset and region">
                <Sidebar ui={ui} />
              </aside>
            ) : null}
            {s.page === "summary" ? (
              <div className="icde-page-area">
                {expanded ? null : guideSlot}
                <SummaryView />
              </div>
            ) : (
              <WorkspaceMain ui={ui} />
            )}
            {showInspector && !expanded ? <Inspector ui={ui} /> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
