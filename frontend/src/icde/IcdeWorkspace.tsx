import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Info } from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./icde.css";
import { CandidateList, EdgeInspector, EvidencePanel, NodeInspector } from "./components/CandidatePanels";
import { DatasetDetails, DatasetPicker } from "./components/DatasetPicker";
import { EvaluationView } from "./components/EvaluationView";
import { GraphToolbar } from "./components/GraphToolbar";
import { freeExplore, GuideBar, guided } from "./components/GuideBar";
import { GraphCounts, GraphLegend, useGraphUi, WorkspaceGraph } from "./components/IcdeGraph";
import { AdaptationPanel, S7Panel, SessionPanel } from "./components/RefinementView";
import { ScopePanel } from "./components/ScopePanel";
import { StageStrip } from "./components/StageStrip";
import { SemanticInspector, StructuralInspector, TrackBrowser } from "./components/StepViews";
import { SummaryView } from "./components/SummaryView";
import { Btn, Notice, Spinner } from "./components/ui";
import { exitFullscreen, panelOpen, setPanel, togglePanel, useLayout } from "./layout";
import { GET_STARTED_STEPS, STAGE_HINT, STAGE_LABEL, STAGE_QUESTION, UI } from "./copy";
import { STAGES, syncUrl, useIcde, type Stage, type Tray } from "./store";
import { deriveVisibility } from "./visibility";
import { WorkflowStepper, type StageProgress } from "./components/WorkflowStepper";

export { freeExplore, guided };

export const DISCLOSURE = UI.disclosure;

const STAGE_TEXT: Record<Stage, { n: number; label: string; question: string; hint: string }> = {
  generation: { n: 1, label: STAGE_LABEL.generation, question: STAGE_QUESTION.generation, hint: STAGE_HINT.generation },
  structural: { n: 2, label: STAGE_LABEL.structural, question: STAGE_QUESTION.structural, hint: STAGE_HINT.structural },
  semantic: { n: 3, label: STAGE_LABEL.semantic, question: STAGE_QUESTION.semantic, hint: STAGE_HINT.semantic },
  refinement: { n: 4, label: STAGE_LABEL.refinement, question: STAGE_QUESTION.refinement, hint: STAGE_HINT.refinement },
};
const TRAYS: Record<Stage, { key: Tray; label: string }[]> = {
  generation: [{ key: "candidates", label: "Candidates" }],
  structural: [
    { key: "candidates", label: "Candidates" },
    { key: "structuralTrack", label: "Recorded structural examples" },
  ],
  semantic: [
    { key: "candidates", label: "Candidates" },
    { key: "semanticTrack", label: "Recorded LLM examples" },
  ],
  refinement: [
    { key: "candidates", label: "Candidates" },
    { key: "session", label: "Your review" },
    { key: "adaptation", label: "Recorded feedback experiments" },
    { key: "s7", label: "Regeneration track (simulated)" },
  ],
};

function ScenarioMenu() {
  const s = useIcde();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const pick = (n: 1 | 2) => {
    setOpen(false);
    void guided(n);
  };
  return (
    <div ref={box} className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="scenarios-menu"
        className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 text-sm font-medium ${s.exploreMode === "guided" ? "border-blue-500 bg-blue-50 text-blue-900" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`}
      >
        Guided scenarios <ChevronDown className="h-4 w-4" aria-hidden />
      </button>
      {open ? (
        <div role="menu" aria-label="Guided scenarios" className="absolute left-0 z-50 mt-1 w-[min(340px,calc(100vw-24px))] rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
          <button role="menuitem" type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => pick(1)} data-testid="scenario-1">
            <span className="block text-sm font-semibold text-slate-900">1 · {UI.scenario1Title}</span>
            <span className="block text-xs text-slate-600">Sparse KG · observe neighborhood · inspect missing candidates · validate</span>
          </button>
          <button role="menuitem" type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => pick(2)} data-testid="scenario-2">
            <span className="block text-sm font-semibold text-slate-900">2 · {UI.scenario2Title}</span>
            <span className="block text-xs text-slate-600">Review candidates · refined knowledge graph · recorded adaptation experiments</span>
          </button>
          <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-500">Examples chosen because their evidence was recorded; not random samples.</p>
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
      className="absolute right-3 top-12 z-50 max-h-[75vh] w-[min(520px,calc(100vw-24px))] overflow-auto rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xl"
      data-testid="about-panel"
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
    >
      <div className="mb-2 flex items-center justify-between">
        <strong className="text-base">About this demonstration</strong>
        <button ref={first} type="button" aria-label="Close" className="rounded px-1.5 hover:bg-slate-100" onClick={onClose}>
          ✕
        </button>
      </div>
      <p className="text-slate-700">{DISCLOSURE}</p>
      <p className="mt-1 text-slate-700">
        Every proposal, rule, score, verdict and adaptation result shown here was recorded by earlier HPC runs. Nothing is generated, scored, judged or trained while you explore. A missing record is not a negative verdict; a plausible
        prediction is not a verified fact; a triple you accept is not automatically ground truth.
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer font-semibold text-slate-800">Data availability{s.dataset ? ` for ${s.dataset}` : ""}</summary>
        <div className="mt-2 space-y-2 text-xs">
          <StageStrip />
          <DatasetDetails />
        </div>
      </details>
      <details className="mt-2">
        <summary className="cursor-pointer font-semibold text-slate-800">Technical details</summary>
        <div className="mt-1 space-y-0.5 text-xs text-slate-600" data-testid="source-drawer">
          <p>
            Mode {h?.mode} · compute {h?.compute} · archive {h?.archive_id} ({h?.archive_version}) built {h?.built_at}
          </p>
          <p>
            Campaign {h?.campaign} · dataset version {det?.dataset_version ?? "—"}
          </p>
          <p>Integrity: {h?.status === "OK" ? "all archive files match their sha256" : (h?.problems ?? []).join("; ")}</p>
          <p>Research or model modules loaded by the service: {h?.loaded_research_or_model_modules.length ? h.loaded_research_or_model_modules.join(", ") : "none"}</p>
          <p>{s.session ? "A private review session is open in this tab." : "No review session yet."} Missing artifacts are listed in MISSING_HPC_ARTIFACTS.md.</p>
        </div>
      </details>
    </div>
  );
}

function Inspector() {
  const s = useIcde();
  const st = STAGE_TEXT[s.stage];
  const selected = Boolean(s.selectedKey);
  return (
    <div className="space-y-3">
      {selected ? (
        <div>
          <h2 className="text-[15px] font-semibold text-slate-900">{st.question}</h2>
          <p className="text-[12.5px] text-slate-600">{st.hint}</p>
        </div>
      ) : (
        <div>
          <h2 className="text-[15px] font-semibold text-slate-900">{STAGE_LABEL[s.stage]}</h2>
          <p className="text-[12.5px] text-slate-600">{UI.candidatePrompt}</p>
        </div>
      )}
      <NodeInspector />
      <EdgeInspector />
      {selected && s.stage === "generation" ? <EvidencePanel /> : null}
      {selected && s.stage === "refinement" ? <EvidencePanel review /> : null}
      {selected && s.stage === "structural" ? <StructuralInspector /> : null}
      {selected && s.stage === "semantic" ? <SemanticInspector /> : null}
      {selected && s.stage === "refinement" ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
          <p className="text-[12.5px] text-emerald-950">When you are done reviewing, compare the original and refined knowledge graph.</p>
          <Btn variant="primary" onClick={s.openSummary} disabled={!s.committed} testId="open-summary" title={s.committed ? "Original vs refined knowledge graph" : "Confirm a region with Explore candidate triples first"}>
            {UI.viewGraphChanges}
          </Btn>
        </div>
      ) : null}
    </div>
  );
}

function EmptyStart() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3 px-6 py-16 text-center" data-testid="empty-start">
      <h2 className="text-xl font-semibold text-slate-900">How to get started</h2>
      <ol className="space-y-2 text-left text-sm text-slate-700">
        {GET_STARTED_STEPS.map((step) => (
          <li key={step.n}>
            <strong>{step.n}. {step.title}</strong> — {step.detail}
          </li>
        ))}
      </ol>
      <p className="text-sm font-medium text-blue-800">{UI.datasetPrompt}</p>
      <p className="text-xs text-slate-500">{UI.disclosure}</p>
    </div>
  );
}

export function IcdeWorkspace() {
  const s = useIcde();
  const l = useLayout();
  const root = useRef<HTMLDivElement>(null);
  const [about, setAbout] = useState(false);
  const [mobileTab, setMobileTab] = useState<"inspect" | "tray" | "explore">("inspect");
  const expanded = l.expanded;
  useEffect(() => {
    void s.boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (s.bootState !== "ready") return;
    const p = new URLSearchParams(window.location.search);
    const sc = p.get("scenario");
    if (sc !== "1" && sc !== "2") return;
    p.delete("scenario");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${p.toString()}`);
    void guided(sc === "2" ? 2 : 1);
  }, [s.bootState]);
  useEffect(() => {
    syncUrl({ dataset: s.dataset, stage: s.stage, page: s.page, exploreMode: s.exploreMode, graphExplore: s.graphExplore });
  }, [s.dataset, s.stage, s.page, s.exploreMode, s.graphExplore]);

  // full screen: register the root, follow the native state, Escape exits (after closing an open dialog/menu first), cleanup on route change
  useEffect(() => {
    useLayout.setState({ root: root.current });
    const onChange = () => {
      if (!document.fullscreenElement && useLayout.getState().native) exitFullscreen();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !useLayout.getState().expanded) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return; // typing: let the field handle Escape
      const ui = useGraphUi.getState();
      if (ui.previewNode || ui.menu || document.querySelector('.icde-workspace [role="dialog"], .icde-workspace [role="menu"], [data-testid="graph-more-panel"]')) return; // the open dialog or menu closes first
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
  // leaving the graph pages (evaluation) leaves full screen; the summary keeps it
  useEffect(() => {
    if (s.page === "evaluation") exitFullscreen();
  }, [s.page]);

  // full screen: the drawers open below the graph toolbar, so its toggles stay visible and usable
  const [barH, setBarH] = useState(0);
  const barsRo = useRef<ResizeObserver | null>(null);
  // callback ref: the toolbar mounts after boot and again when returning from the summary
  const bars = useCallback((el: HTMLDivElement | null) => {
    barsRo.current?.disconnect();
    barsRo.current = null;
    if (!el) return;
    setBarH(el.offsetHeight);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBarH(el.offsetHeight));
    ro.observe(el);
    barsRo.current = ro;
  }, []);

  const idx = STAGES.indexOf(s.stage);
  const vis = deriveVisibility({
    dataset: s.dataset,
    datasetVersion: s.datasetVersion,
    seedCount: s.seeds.length,
    neighborhoodState: s.nb.state,
    committedScope: Boolean(s.committed),
    scopeDirty: s.scopeDirty(),
    candidateState: s.cand.state,
    selectedKey: s.selectedKey,
    selectedInCurrentScope: Boolean(s.selectedKey && s.rowsByKey[s.selectedKey]),
    stage: s.stage,
    revealStructural: s.revealStructural,
    revealSemantic: s.revealSemantic,
  });
  const trays = TRAYS[s.stage].filter((t) => {
    if (t.key === "candidates") return vis.showCandidates;
    if (t.key === "structuralTrack") return vis.showStructural;
    if (t.key === "semanticTrack") return vis.showSemantic;
    if (t.key === "session" || t.key === "adaptation" || t.key === "s7") return vis.showReview;
    return true;
  });
  const tray = trays.some((t) => t.key === s.tray) ? s.tray : trays[0]?.key ?? "candidates";
  const trayBody =
    tray === "candidates" ? <CandidateList /> : tray === "structuralTrack" ? <TrackBrowser kind="structural" /> : tray === "semanticTrack" ? <TrackBrowser kind="semantic" /> : tray === "session" ? <SessionPanel /> : tray === "adaptation" ? <AdaptationPanel /> : <S7Panel />;
  const explorerOpen = panelOpen(l, "explorer");
  const inspectorOpen = panelOpen(l, "inspector");
  const drawerOpen = panelOpen(l, "drawer");
  const region = s.committed ? `${s.committed.entityIds.length} entit${s.committed.entityIds.length === 1 ? "y" : "ies"}` : null;
  const candTotal = s.cand.value?.total;
  const stageProgress: Partial<Record<Stage, StageProgress>> = {
    generation: s.selectedKey && s.detail.state === "ready" ? "complete" : "pending",
    structural: s.revealStructural ? (s.selectedKey && s.rowsByKey[s.selectedKey]?.structural?.state === "recorded" ? "complete" : "unavailable") : "pending",
    semantic: s.revealSemantic ? (s.selectedKey && (s.rowsByKey[s.selectedKey]?.semantic?.state === "recorded" || s.rowsByKey[s.selectedKey]?.semantic?.state === "failed") ? "complete" : "unavailable") : "pending",
    refinement: s.session && s.session.decisions.length ? "complete" : "pending",
  };
  return (
    <div
      ref={root}
      className={`omnia-presentation icde-workspace flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:h-[100dvh] lg:min-h-0 ${expanded ? "icde-expanded" : ""}`}
      data-dataset={s.dataset}
      data-session-dataset={s.session?.dataset ?? ""}
      data-seeds={s.seeds.map((x) => x.id).join(",")}
      data-selected={s.selectedKey ?? ""}
      data-stage={s.stage}
      data-page={s.page}
      data-expanded={expanded ? "true" : "false"}
      data-session-revision={s.session ? `${s.session.id}:${s.session.revision}` : ""}
    >
      <header className={`relative flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white ${expanded ? "px-2 py-1" : "px-3 py-2"}`}>
        <span className={`font-bold tracking-tight text-slate-900 ${expanded ? "text-base" : "text-lg"}`}>OMNIA+</span>
        <DatasetPicker />
        {!expanded ? (
          <>
            <ScenarioMenu />
            <Btn small variant={s.exploreMode === "free" ? "primary" : "secondary"} onClick={() => freeExplore()} testId="free-explore" title="Explore any entity of any dataset">
              Free explore
            </Btn>
          </>
        ) : (
          <span className="text-xs text-slate-600" data-testid="x-context">
            {STAGE_TEXT[s.stage].n}. {STAGE_TEXT[s.stage].label}
            {region ? ` · region: ${region}` : ""}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {!expanded ? (
            <Btn small variant={s.page === "evaluation" ? "primary" : "secondary"} onClick={() => s.setPage(s.page === "evaluation" ? "workspace" : "evaluation")} testId="nav-evaluation">
              {s.page === "evaluation" ? "Back to workspace" : UI.evaluationNav}
            </Btn>
          ) : (
            <Btn small variant="primary" onClick={exitFullscreen} testId="x-exit">
              {UI.backToWorkflow}
            </Btn>
          )}
          <button type="button" onClick={() => setAbout(!about)} aria-expanded={about} aria-label="About this demonstration" className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" data-testid="about">
            <Info className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {about ? <AboutPanel onClose={() => setAbout(false)} /> : null}
      </header>

      {s.bootState === "error" ? (
        <div className="p-4">
          <Notice tone="rose" testId="backend-unavailable" live="assertive">
            The recorded-results service is not reachable ({s.bootError}). It may be waking up; wait a moment and{" "}
            <button type="button" className="underline" onClick={() => (useIcde.setState({ bootState: "idle" }), void s.boot())} data-testid="retry-boot">
              retry
            </button>
            . No data is shown until the archive answers (locally: <code className="font-mono">python scripts/run_archive_server.py</code>).
          </Notice>
        </div>
      ) : null}
      {s.bootState === "loading" ? (
        <div className="p-4">
          <Spinner label="Opening the recorded results…" />
        </div>
      ) : null}
      {s.health && s.health.loaded_research_or_model_modules.length ? <Notice tone="rose">Warning: the service reports loaded research/model modules ({s.health.loaded_research_or_model_modules.join(", ")}).</Notice> : null}
      {s.detailDs.state === "error" ? (
        <div className="p-3">
          <Notice tone="rose" testId="dataset-error">
            {s.detailDs.error}. Nothing from this dataset is shown; choose another dataset.
          </Notice>
        </div>
      ) : null}
      {s.notice ? (
        <div className="px-3 pt-2">
          <Notice tone="yellow" live="polite">
            {s.notice}{" "}
            <button type="button" className="underline" onClick={s.dismissNotice}>
              dismiss
            </button>
          </Notice>
        </div>
      ) : null}

      {s.page === "evaluation" && s.bootState === "ready" ? (
        <main className="min-h-0 flex-1 overflow-auto">
          <EvaluationView />
        </main>
      ) : s.bootState === "ready" ? (
        <>
          <div className={`border-b border-slate-200 bg-white ${expanded ? "px-2 py-1" : "px-3 py-1.5"}`}>
            <WorkflowStepper
              stage={s.stage}
              progress={stageProgress}
              canVisit={() => true}
              onVisit={(st) => s.setStage(st)}
            />
            <div className="mx-auto flex max-w-[980px] flex-wrap items-center justify-center gap-2 pb-1">
              {s.page === "summary" ? (
                <Btn small onClick={() => s.setStage("refinement")} testId="summary-back">
                  Back to review
                </Btn>
              ) : (
                <>
                  <Btn small disabled={idx === 0} onClick={() => s.setStage(STAGES[idx - 1])}>
                    Previous
                  </Btn>
                  {idx === STAGES.length - 1 ? (
                    <Btn small variant="primary" disabled={!s.committed} onClick={s.openSummary} testId="next-stage">
                      {UI.viewGraphChanges}
                    </Btn>
                  ) : (
                    <Btn small variant="primary" onClick={() => s.setStage(STAGES[idx + 1])} testId="next-stage">
                      Next: {STAGE_LABEL[STAGES[idx + 1]]}
                    </Btn>
                  )}
                </>
              )}
              <span className="w-full text-center text-[11px] text-slate-500" data-testid="disclosure">
                {DISCLOSURE}
              </span>
            </div>
          </div>

          {s.page === "summary" ? (
            <SummaryView />
          ) : (
            <main className={`relative grid min-h-0 flex-1 gap-0 ${expanded ? "grid-cols-1" : "lg:grid-cols-[auto_minmax(0,1fr)_auto]"}`}>
              <aside
                key="explorer"
                className={
                  expanded
                    ? `absolute bottom-0 left-0 z-30 w-[min(320px,92vw)] overflow-auto border-r border-t border-slate-200 bg-white p-3 shadow-xl ${explorerOpen ? "block" : "hidden"}`
                    : `min-h-0 overflow-auto border-r border-slate-200 bg-white p-3 lg:col-start-1 lg:row-start-1 lg:w-[256px] ${mobileTab === "explore" ? "order-3 block" : "hidden"} ${explorerOpen ? "lg:block" : "lg:hidden"} lg:order-none`
                }
                aria-label="Search and region"
                data-testid="explorer"
                style={expanded ? { top: barH } : undefined}
              >
                <div className="mb-2 hidden items-center justify-between lg:flex">
                  <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Explore</span>
                  <button type="button" className="rounded px-1 text-xs text-slate-500 hover:bg-slate-100" onClick={() => setPanel("explorer", false)} aria-label="Hide search and region panel">
                    Hide ‹
                  </button>
                </div>
                <ScopePanel />
              </aside>
              <section key="graph" className={`order-1 flex min-h-0 min-w-0 flex-col lg:order-none ${expanded ? "" : "lg:col-start-2 lg:row-start-1"}`} aria-label="Graph">
                <div ref={bars}>
                  <GraphToolbar />
                  <GuideBar />
                </div>
                <div className={`relative bg-white ${expanded ? "min-h-0 flex-1" : "h-[58vh] min-h-[300px] sm:h-[460px] lg:h-auto lg:min-h-[280px] lg:flex-1"}`} data-testid="graph-canvas">
                  {vis.showGraph ? <WorkspaceGraph /> : null}
                  {vis.showGetStarted ? <EmptyStart /> : null}
                  {vis.showSearch && !vis.showGraph && s.nb.state !== "loading" ? (
                    <div className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-sm text-slate-500">{UI.entityPrompt}</div>
                  ) : null}
                </div>
                {vis.showGraph ? (
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-200 bg-white px-3 py-1">
                    <GraphCounts />
                    <GraphLegend />
                  </div>
                ) : null}
                {trays.length ? (
                  <div
                    className={`flex-col border-t border-slate-200 bg-white ${expanded ? `flex ${drawerOpen ? "h-[38vh]" : ""}` : `${mobileTab === "tray" ? "flex" : "hidden lg:flex"} ${drawerOpen ? "lg:h-[32vh]" : ""}`}`}
                    data-testid="tray"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-1">
                      <div role="tablist" aria-label="Lists" className="flex flex-wrap gap-1">
                        {trays.map((t) => (
                          <button
                            key={t.key}
                            role="tab"
                            type="button"
                            aria-selected={tray === t.key}
                            data-testid={`tray-${t.key}`}
                            onClick={() => (s.setTray(t.key), setPanel("drawer", true))}
                            className={`rounded-md px-2 py-1 text-[12.5px] font-medium ${tray === t.key ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
                          >
                            {t.label}
                            {t.key === "candidates" && typeof candTotal === "number" ? ` (${candTotal})` : ""}
                          </button>
                        ))}
                      </div>
                      <button type="button" className="hidden items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-100 lg:inline-flex" onClick={() => togglePanel("drawer")} aria-expanded={drawerOpen} data-testid="drawer-toggle">
                        {drawerOpen ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronUp className="h-4 w-4" aria-hidden />}
                        {drawerOpen ? "Hide list" : "Show list"}
                      </button>
                    </div>
                    {drawerOpen || (!expanded && mobileTab === "tray") ? <div className="min-h-0 flex-1 overflow-auto px-2 pb-2" data-testid="candidate-list">{trayBody}</div> : null}
                  </div>
                ) : null}
              </section>
              <aside
                key="inspector"
                className={
                  expanded
                    ? `absolute bottom-0 right-0 z-30 w-[min(360px,92vw)] overflow-auto border-l border-t border-slate-200 bg-white p-3 shadow-xl ${inspectorOpen ? "block" : "hidden"}`
                    : `min-h-0 overflow-auto border-l border-slate-200 bg-white p-3 lg:col-start-3 lg:row-start-1 lg:w-[330px] ${mobileTab === "inspect" ? "order-2 block" : "hidden"} ${inspectorOpen ? "lg:block" : "lg:hidden"} lg:order-none`
                }
                aria-label="Details"
                data-testid="inspector"
                style={expanded ? { top: barH } : undefined}
              >
                <div className="mb-1 hidden justify-end lg:flex">
                  <button type="button" className="rounded px-1 text-xs text-slate-500 hover:bg-slate-100" onClick={() => setPanel("inspector", false)} aria-label="Hide details panel">
                    Hide ›
                  </button>
                </div>
                <Inspector />
              </aside>
            </main>
          )}
          {!expanded && s.page === "workspace" ? (
            <nav aria-label="Panels" className="sticky bottom-0 z-20 flex border-t border-slate-200 bg-white lg:hidden">
              {(["inspect", "tray", "explore"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={mobileTab === k} onClick={() => setMobileTab(k)} className={`min-h-[44px] flex-1 text-sm font-medium ${mobileTab === k ? "bg-slate-900 text-white" : "text-slate-700"}`} data-testid={`mobile-${k}`}>
                  {k === "inspect" ? "Details" : k === "tray" ? "Candidates" : "Search & region"}
                </button>
              ))}
            </nav>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
