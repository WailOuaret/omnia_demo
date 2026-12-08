/**
 * The ICDE workspace shell: header, compact stepper, a contextual left sidebar, one large main area and a
 * right inspector that exists only once a candidate triple is explicitly selected.
 *
 * What is mounted is derived from one pure workflow state (deriveUI in visibility.ts): nothing appears before
 * it can be used, a stage opens only when its prerequisites hold, and nothing advances by itself. Guided
 * scenarios and free exploration use this same shell; Graph Explorer is a presentation mode of the same
 * mounted state (see layout.ts), never another pipeline.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronDown, Info, X } from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./icde.css";
import { CandidateList, CandidatePicker, GenerationPanel, NodeInspector, ReviewPanel } from "./components/CandidatePanels";
import { DatasetDetails } from "./components/DatasetPicker";
import { EvaluationView } from "./components/EvaluationView";
import { GraphToolbar } from "./components/GraphToolbar";
import { freeExplore, GuideBar, guided } from "./components/GuideBar";
import { GraphCounts, GraphLegend, useGraphModel, useGraphUi, useWorkspaceSpec, WorkspaceGraph } from "./components/IcdeGraph";
import { AdaptationView } from "./components/RefinementView";
import { Sidebar } from "./components/ScopePanel";
import { StageStrip } from "./components/StageStrip";
import { SemanticPanel, StructuralPanel } from "./components/StepViews";
import { SummaryView } from "./components/SummaryView";
import { WorkflowStepper } from "./components/WorkflowStepper";
import { Btn, Notice, Spinner } from "./components/ui";
import { GET_STARTED_STEPS, STAGE_LABEL, STAGE_ORDER, UI } from "./copy";
import { exitFullscreen, useLayout } from "./layout";
import { readUrl, syncUrl, useIcde } from "./store";
import { deriveUI, type WorkflowUI } from "./visibility";

export { freeExplore, guided };

export const DISCLOSURE = UI.disclosure;

// ------------------------------------------------------------------ header

function ScenarioMenu() {
  const guide = useIcde((s) => s.guide);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };
  const pick = (n: 1 | 2) => {
    close(false);
    void guided(n);
  };
  const item = "block w-full px-3 py-2 text-left text-[14px] text-slate-900 hover:bg-slate-50 focus:bg-slate-50";
  return (
    <div ref={box} className="relative" onKeyDown={onKey}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="scenarios-menu"
        className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-2.5 text-[14px] font-medium ${guide ? "bg-blue-50 text-blue-900" : "text-slate-800 hover:bg-slate-100"}`}
      >
        <span className="hidden sm:inline">{UI.scenarios}</span>
        <span className="sm:hidden">Scenarios</span>
        {guide ? (
          <span className="rounded bg-blue-600 px-1.5 text-[12px] font-semibold text-white" data-testid="scenario-mode" aria-label={`Scenario ${guide.scenario} active`}>
            {guide.scenario}
          </span>
        ) : null}
        <ChevronDown className="h-4 w-4" aria-hidden />
      </button>
      {open ? (
        <div role="menu" aria-label={UI.scenarios} className="absolute right-0 z-50 mt-1 w-[min(360px,calc(100vw-24px))] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          <button role="menuitem" type="button" className={item} onClick={() => pick(1)} data-testid="scenario-1">
            1. {UI.scenario1Title}
          </button>
          <button role="menuitem" type="button" className={item} onClick={() => pick(2)} data-testid="scenario-2">
            2. {UI.scenario2Title}
          </button>
          {guide ? (
            <button
              role="menuitem"
              type="button"
              className={`${item} border-t border-slate-100 text-slate-700`}
              onClick={() => {
                close(true);
                freeExplore();
              }}
              data-testid="free-explore"
            >
              {UI.freeExplore}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AboutPanel({ onClose }: { onClose: () => void }) {
  const s = useIcde();
  const h = s.health;
  const det = s.detailDs.value;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div
      role="dialog"
      aria-label="About this demonstration"
      className="absolute right-3 top-full z-50 mt-1 max-h-[75vh] w-[min(480px,calc(100vw-24px))] overflow-auto rounded-lg border border-slate-200 bg-white p-4 text-[14px] shadow-lg"
      data-testid="about-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="mb-2 flex items-center justify-between">
        <strong className="text-[15px]">About this demonstration</strong>
        <button ref={first} type="button" aria-label="Close" className="rounded p-1 text-slate-600 hover:bg-slate-100" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="font-medium text-slate-800" data-testid="about-disclosure">
        {UI.disclosure}
      </p>
      <p className="mt-1 text-slate-700">
        Candidate triples, rules, TransE distances, LLM verdicts, and experiment results are prepared results. Nothing is generated, scored, or trained while you explore. Your review changes only this session's refined graph.
      </p>
      <ol className="mt-3 space-y-1 text-slate-700" aria-label="Steps">
        {GET_STARTED_STEPS.map((t, i) => (
          <li key={t}>
            {i + 1}. {t}
          </li>
        ))}
      </ol>
      {s.dataset ? (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium text-slate-800">Recorded data for {s.dataset}</summary>
          <div className="mt-2 space-y-2 text-[13px]">
            <StageStrip />
            <DatasetDetails />
          </div>
        </details>
      ) : null}
      <details className="mt-2">
        <summary className="cursor-pointer font-medium text-slate-800">Technical details</summary>
        <div className="mt-1 space-y-0.5 text-[13px] text-slate-600" data-testid="source-drawer">
          <p>
            Mode {h?.mode} · compute {h?.compute} · archive {h?.archive_id} ({h?.archive_version}) built {h?.built_at}
          </p>
          <p>
            Campaign {h?.campaign} · dataset version {det?.dataset_version ?? "—"}
          </p>
          <p>Integrity: {h?.status === "OK" ? "all archive files match their sha256" : (h?.problems ?? []).join("; ")}</p>
          <p>Research or model modules loaded by the service: {h?.loaded_research_or_model_modules.length ? h.loaded_research_or_model_modules.join(", ") : "none"}</p>
        </div>
      </details>
    </div>
  );
}

function Header({ expanded }: { expanded: boolean }) {
  const s = useIcde();
  const [about, setAbout] = useState(false);
  const aboutBtn = useRef<HTMLButtonElement>(null);
  const n = STAGE_ORDER.indexOf(s.stage) + 1;
  return (
    <header className={`relative flex items-center gap-2 border-b border-slate-200 bg-white ${expanded ? "px-3 py-1.5" : "px-4 py-2"}`} data-testid="icde-header">
      <span className="text-[18px] font-bold tracking-tight text-slate-900">OMNIA+</span>
      {expanded ? (
        <span className="min-w-0 truncate text-[14px] text-slate-600" data-testid="x-context">
          {UI.graphExplorer} · {n}. {STAGE_LABEL[s.stage]}
        </span>
      ) : null}
      <nav className="ml-auto flex items-center gap-1 sm:gap-2" aria-label="Main">
        {expanded ? (
          <Btn small variant="primary" onClick={exitFullscreen} testId="x-exit">
            {UI.backToWorkflow}
          </Btn>
        ) : (
          <>
            <ScenarioMenu />
            <button
              type="button"
              onClick={() => s.setPage("evaluation")}
              aria-current={s.page === "evaluation" ? "page" : undefined}
              data-testid="nav-evaluation"
              className={`inline-flex min-h-[36px] items-center rounded-md px-2.5 text-[14px] font-medium ${s.page === "evaluation" ? "bg-slate-900 text-white" : "text-slate-800 hover:bg-slate-100"}`}
            >
              <span className="hidden sm:inline">{UI.evaluationNav}</span>
              <span className="sm:hidden">Evaluation</span>
            </button>
          </>
        )}
        <button
          ref={aboutBtn}
          type="button"
          onClick={() => setAbout(!about)}
          aria-expanded={about}
          aria-label="About this demonstration"
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
          data-testid="about"
        >
          <Info className="h-5 w-5" aria-hidden />
        </button>
      </nav>
      {about ? (
        <AboutPanel
          onClose={() => {
            setAbout(false);
            aboutBtn.current?.focus();
          }}
        />
      ) : null}
    </header>
  );
}

// ------------------------------------------------------------------ main area

/** The one contextual instruction of the current state (replaced by the guide's hint during a scenario). */
function instructionText(ui: WorkflowUI): string | null {
  const s = useIcde.getState();
  switch (ui.phase) {
    case "no-dataset":
      return UI.datasetPrompt;
    case "dataset-ready":
      return UI.entityPrompt;
    case "observed-ready":
      return s.committed && s.scopeDirty() ? UI.regionChanged : UI.regionPrompt;
    case "candidates-ready":
      return UI.candidatePrompt;
    case "candidate-selected":
      return "Read why this triple was proposed, then inspect structural filtering.";
    case "structural-ready":
      return UI.structuralPrompt;
    case "structural-resolved":
      return s.assess.structural === "unavailable" || s.assess.structural === "skipped"
        ? "Structural Filtering skipped for this candidate. Continue to the next available assessment."
        : s.assess.semantic === "skipped"
          ? "Continue to review the candidate."
          : "Continue to the semantic assessment.";
    case "semantic-ready":
      return UI.semanticPrompt;
    case "semantic-resolved":
      return s.assess.semantic === "unavailable" ? "Continue without the semantic assessment, or choose another candidate." : "Continue to review the candidate.";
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
    <main className="icde-main" aria-label="Workspace" data-testid="workspace-main">
      {s.guide ? (
        <GuideBar ui={ui} />
      ) : text ? (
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
            <GraphCounts model={model} details={expanded} />
            <GraphLegend model={model} />
          </div>
        </section>
      ) : null}
      {ui.showCandidateSection ? (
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
          {ui.showStepper ? (
            <div className="border-b border-slate-200 bg-white" data-testid="stepper-row">
              <WorkflowStepper stage={s.stage} status={ui.status} reachable={ui.reachable} onVisit={(st) => s.goToStage(st)} />
            </div>
          ) : null}
          <div className={`icde-body ${expanded ? "no-sidebar" : ""} ${showInspector ? "has-inspector" : ""}`}>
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
            {showInspector ? <Inspector ui={ui} /> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
