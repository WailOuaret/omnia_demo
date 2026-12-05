import { useEffect, useState } from "react";
import "@xyflow/react/dist/style.css";
import "./icde.css";
import { tripleKey } from "./archiveTypes";
import { OVERLAY_K_OPTIONS } from "./graphConfig";
import { CandidateList, EdgeInspector, EvidencePanel, NodeInspector } from "./components/CandidatePanels";
import { DatasetPicker } from "./components/DatasetPicker";
import { EvaluationView } from "./components/EvaluationView";
import { GraphCounts, GraphLegend, WorkspaceGraph } from "./components/IcdeGraph";
import { AdaptationPanel, S7Panel, SessionPanel } from "./components/RefinementView";
import { ScopePanel } from "./components/ScopePanel";
import { StageStrip } from "./components/StageStrip";
import { SemanticInspector, StructuralInspector, TrackBrowser } from "./components/StepViews";
import { Badge, Btn, Notice, Segmented, Spinner } from "./components/ui";
import { STAGES, syncUrl, useIcde, type Stage, type Tray } from "./store";

const STAGE_TEXT: Record<Stage, { n: number; label: string; hint: string }> = {
  generation: { n: 1, label: "Candidate Generation", hint: "Explore the observed graph and the candidates the HPC run already produced for a region." },
  structural: { n: 2, label: "Structural Validation", hint: "View the TransE assessment recorded by the campaign, where one exists." },
  semantic: { n: 3, label: "Semantic Validation", hint: "View the recorded LLM assessment: verdict, exact prompt and raw answer." },
  refinement: { n: 4, label: "Graph Refinement", hint: "Review candidates in your session graph, and inspect recorded feedback-adaptation runs." },
};
const TRAYS: Record<Stage, { key: Tray; label: string }[]> = {
  generation: [{ key: "candidates", label: "Archived candidates" }],
  structural: [
    { key: "candidates", label: "Archived candidates" },
    { key: "structuralTrack", label: "Recorded TransE sample" },
  ],
  semantic: [
    { key: "candidates", label: "Archived candidates" },
    { key: "semanticTrack", label: "Recorded LLM sample" },
  ],
  refinement: [
    { key: "candidates", label: "Archived candidates" },
    { key: "session", label: "Your review session" },
    { key: "adaptation", label: "Recorded adaptation (HPC)" },
    { key: "s7", label: "S7 regeneration track" },
  ],
};

export async function guided(n: 1 | 2) {
  const st = useIcde.getState;
  const ds = n === 1 ? "WD-singer" : "CoDEx-M";
  st().setExploreMode("guided");
  st().setGraphExplore("entity");
  await st().openDataset(ds, { reload: true });
  const det = st().detailDs.value;
  const c = det?.guided_cases.find((x) => x.kind === "generation+rule+llm") ?? det?.guided_cases[0];
  if (!c) return;
  st().setScope({ scopeMode: "seeds", policy: "head", population: "global_topB", candidateRelations: [] });
  if (!st().seeds.some((x) => x.id === c.triple[0])) st().addSeed({ id: c.triple[0], label: c.labels?.[0] ?? null });
  await st().commitScope();
  await st().selectCandidate(tripleKey(...c.triple), "guided");
  st().setStage(n === 1 ? "generation" : "refinement");
  if (n === 2) st().setTray("session");
}

export function freeExplore() {
  const st = useIcde.getState();
  st.setExploreMode("free");
  const p = new URLSearchParams(window.location.search);
  p.delete("scenario");
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${p.toString()}`);
}

function SourceDrawer({ onClose }: { onClose: () => void }) {
  const s = useIcde();
  const h = s.health;
  const det = s.detailDs.value;
  return (
    <div role="dialog" aria-label="Archive source" className="absolute right-3 top-14 z-50 w-[min(460px,calc(100vw-24px))] rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl" data-testid="source-drawer">
      <div className="mb-1 flex justify-between">
        <strong className="text-sm">Recorded source</strong>
        <button type="button" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      <p>
        Mode <strong>{h?.mode}</strong> · compute {h?.compute} · archive {h?.archive_id} ({h?.archive_version}) built {h?.built_at}
      </p>
      <p>Campaign {h?.campaign} · dataset version {det?.dataset_version ?? "—"}</p>
      <p>Integrity: {h?.status === "OK" ? "all archive files match their sha256" : (h?.problems ?? []).join("; ")}</p>
      <p>Research or model modules loaded by the service: {h?.loaded_research_or_model_modules.length ? h.loaded_research_or_model_modules.join(", ") : "none"}</p>
      <p className="mt-1 text-slate-600">Nothing is generated, scored, judged or trained during the presentation. Missing artifacts are listed in MISSING_HPC_ARTIFACTS.md.</p>
    </div>
  );
}

export function IcdeWorkspace() {
  const s = useIcde();
  const [explorer, setExplorer] = useState(true);
  const [presenter, setPresenter] = useState(false);
  const [source, setSource] = useState(false);
  const [mobileTab, setMobileTab] = useState<"inspect" | "tray" | "explore">("inspect");
  const [trayTall, setTrayTall] = useState(false);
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && presenter && setPresenter(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presenter]);

  const idx = STAGES.indexOf(s.stage);
  const st = STAGE_TEXT[s.stage];
  const trays = TRAYS[s.stage];
  const tray = trays.some((t) => t.key === s.tray) ? s.tray : trays[0].key;

  const inspector = (
    <div className="space-y-3">
      <NodeInspector />
      <EdgeInspector />
      {s.stage === "generation" || s.stage === "refinement" ? <EvidencePanel /> : null}
      {s.stage === "structural" ? <StructuralInspector /> : null}
      {s.stage === "semantic" ? <SemanticInspector /> : null}
    </div>
  );
  const trayBody =
    tray === "candidates" ? <CandidateList /> : tray === "structuralTrack" ? <TrackBrowser kind="structural" /> : tray === "semanticTrack" ? <TrackBrowser kind="semantic" /> : tray === "session" ? <SessionPanel /> : tray === "adaptation" ? <AdaptationPanel /> : <S7Panel />;

  return (
    <div
      className={`omnia-presentation icde-workspace flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:h-[100dvh] lg:min-h-0 ${presenter ? "icde-presenter" : ""}`}
      data-dataset={s.dataset}
      data-session-dataset={s.session?.dataset ?? ""}
      data-seeds={s.seeds.map((x) => x.id).join(",")}
      data-selected={s.selectedKey ?? ""}
      data-stage={s.stage}
      data-session-revision={s.session ? `${s.session.id}:${s.session.revision}` : ""}
    >
      <header className="relative flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <span className="text-lg font-bold tracking-tight text-slate-900">OMNIA+</span>
        <DatasetPicker />
        <button type="button" onClick={() => setSource(!source)} className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-900" data-testid="recorded-badge" aria-expanded={source}>
          Recorded HPC results{s.health?.status === "INTEGRITY_FAILED" ? " · integrity problem" : ""}
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Btn small variant={s.exploreMode === "free" ? "primary" : "secondary"} onClick={() => freeExplore()} testId="free-explore" title="Explore any dataset without a fixed scenario sequence">
            Free explore
          </Btn>
          <Btn small onClick={() => void guided(1)} testId="scenario-1" title="WD-singer: explore and validate a sparse-graph candidate">
            Scenario 1
          </Btn>
          <Btn small onClick={() => void guided(2)} testId="scenario-2" title="CoDEx-M: review, refine, then inspect a recorded adaptation run">
            Scenario 2
          </Btn>
          <Btn small variant={s.page === "evaluation" ? "primary" : "secondary"} onClick={() => s.setPage(s.page === "evaluation" ? "workspace" : "evaluation")} testId="nav-evaluation">
            {s.page === "evaluation" ? "Back to workspace" : "Evaluation"}
          </Btn>
          <Btn small variant="ghost" pressed={presenter} onClick={() => setPresenter(!presenter)} testId="presenter-toggle" title="Collapse side panels (Esc to exit)">
            Presenter
          </Btn>
        </div>
        {source ? <SourceDrawer onClose={() => setSource(false)} /> : null}
      </header>

      {s.bootState === "error" ? (
        <div className="p-4">
          <Notice tone="rose" testId="backend-unavailable" live="assertive">
            The local archive service is not reachable ({s.bootError}). Start it with <code className="font-mono">python scripts/run_archive_server.py</code> in the demo folder, then{" "}
            <button type="button" className="underline" onClick={() => (useIcde.setState({ bootState: "idle" }), void s.boot())} data-testid="retry-boot">
              retry
            </button>
            . No data is shown until the archive answers.
          </Notice>
        </div>
      ) : null}
      {s.bootState === "loading" ? (
        <div className="p-4">
          <Spinner label="Opening the recorded archive…" />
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
          <nav aria-label="Workflow stages" className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-1.5">
            <label className="sm:hidden">
              <span className="sr-only">Workflow stage</span>
              <select value={s.stage} onChange={(e) => s.setStage(e.target.value as Stage)} className="min-h-[36px] rounded-lg border border-blue-500 bg-blue-50 px-2 text-sm font-semibold text-blue-900" data-testid="stage-select">
                {STAGES.map((k) => (
                  <option key={k} value={k}>
                    {STAGE_TEXT[k].n}. {STAGE_TEXT[k].label}
                  </option>
                ))}
              </select>
            </label>
            <ol className="hidden flex-wrap gap-1 sm:flex">
              {STAGES.map((k) => (
                <li key={k}>
                  <button
                    type="button"
                    data-testid={`step-${k}`}
                    aria-current={s.stage === k ? "step" : undefined}
                    onClick={() => s.setStage(k)}
                    className={`flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium ${s.stage === k ? "bg-blue-50 text-blue-900 ring-1 ring-blue-500" : "text-slate-700 hover:bg-slate-100"}`}
                  >
                    <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${s.stage === k ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-700"}`}>{STAGE_TEXT[k].n}</span>
                    {STAGE_TEXT[k].label}
                  </button>
                </li>
              ))}
            </ol>
            <span className="ml-auto flex gap-1">
              <Btn small disabled={idx === 0} onClick={() => s.setStage(STAGES[idx - 1])}>
                Previous
              </Btn>
              <Btn small variant="primary" disabled={idx === STAGES.length - 1} onClick={() => s.setStage(STAGES[idx + 1])} testId="next-stage">
                Next
              </Btn>
            </span>
            {!presenter ? (
              <div className="hidden w-full sm:block">
                <StageStrip />
              </div>
            ) : null}
          </nav>

          <main className={`grid min-h-0 flex-1 gap-0 ${presenter ? "lg:grid-cols-[minmax(0,1fr)_340px]" : explorer ? "lg:grid-cols-[264px_minmax(0,1fr)_350px]" : "lg:grid-cols-[minmax(0,1fr)_350px]"}`}>
            {!presenter && explorer ? (
              <aside className={`min-h-0 overflow-auto border-r border-slate-200 bg-white p-3 lg:order-none ${mobileTab === "explore" ? "order-3" : "hidden lg:block"}`} aria-label="Explorer" data-testid="explorer">
                <ScopePanel />
              </aside>
            ) : null}
            <section className="order-1 flex min-h-0 min-w-0 flex-col lg:order-none" aria-label="Graph">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-2 py-1.5" data-testid="graph-toolbar">
                <Segmented
                  small
                  label="Explore mode"
                  value={s.graphExplore}
                  onChange={(v) => s.setGraphExplore(v)}
                  options={[
                    { value: "overview", label: "Overview" },
                    { value: "entity", label: "Entity" },
                    { value: "completion", label: "Completion" },
                  ]}
                  testId="graph-explore"
                />
                <Segmented small label="Graph view" value={s.graphMode} onChange={(v) => s.setDisplay({ graphMode: v })} options={[{ value: "before", label: "Observed" }, { value: "candidates", label: "+ candidates" }, { value: "review", label: "Review overlay" }, { value: "refined", label: "Refined" }]} testId="graph-mode-toolbar" />
                <label className="hidden items-center gap-1 text-xs text-slate-600 sm:flex">
                  draw top
                  <select value={s.overlayK} onChange={(e) => s.setDisplay({ overlayK: Number(e.target.value) })} className="rounded border border-slate-300 px-1 py-0.5 text-xs" aria-label="Archived candidates drawn per method" data-testid="overlay-k">
                    {OVERLAY_K_OPTIONS.map((k) => (
                      <option key={k} value={k}>
                        {k === 0 ? "none" : k}
                      </option>
                    ))}
                  </select>
                  per method
                </label>
                <span className="hidden sm:inline-flex">
                <Segmented small label="Comparison layout" value={s.compareLayout} onChange={(v) => s.setDisplay({ compareLayout: v })} options={[{ value: "overlay", label: "overlay" }, { value: "split", label: "side by side", disabled: s.method !== "compare" }]} testId="compare-layout" />
                </span>
                <Btn small pressed={s.labelsOn} onClick={() => s.setDisplay({ labelsOn: !s.labelsOn })} testId="labels-toggle">
                  Relation labels
                </Btn>
                <Btn small onClick={s.requestFit} testId="fit">
                  Fit
                </Btn>
                <Btn small onClick={s.relayout} title="Re-place unpinned nodes" testId="relayout">
                  Re-layout
                </Btn>
                <Btn small disabled={!s.viewHistory.length} onClick={s.back} title={s.viewHistory.length ? `Undo the last view change (${s.viewHistory[s.viewHistory.length - 1].label}); review decisions are not affected` : "No earlier view"} testId="view-back">
                  Back
                </Btn>
                {s.seeds.length && (!s.committed || s.scopeDirty()) ? (
                  <Btn small variant="primary" disabled={!s.draftScope() || s.cand.state === "loading"} onClick={() => void s.commitScope()} testId="show-archived-near-graph" title="Read the candidates the HPC run already produced for the scope chosen in the explorer">
                    {s.committed ? "Scope changed · reload archived candidates" : "Show archived candidates"}
                  </Btn>
                ) : null}
                {s.focus ? (
                  <Btn small variant="primary" onClick={s.clearFocus} testId="exit-focus">
                    Exit evidence focus
                  </Btn>
                ) : null}
              </div>
              <div className="relative h-[340px] min-h-[300px] bg-white sm:h-[440px] lg:h-auto lg:min-h-[300px] lg:flex-1">
                <WorkspaceGraph />
                {!s.seeds.length && s.nb.state !== "loading" ? <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-slate-500">Search an entity, open Overview, or start a scenario.</div> : null}
              </div>
              <div className="border-t border-slate-200 bg-white px-3 py-1">
                <GraphCounts />
                <GraphLegend />
              </div>
              {!presenter ? (
                <div className={`min-h-0 flex-col border-t border-slate-200 bg-white p-2 ${mobileTab === "tray" ? "flex" : "hidden lg:flex"} ${trayTall ? "lg:h-[52vh]" : "lg:h-[30vh]"}`} data-testid="tray">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                    <div role="tablist" aria-label="Lower panel" className="flex flex-wrap gap-1">
                      {trays.map((t) => (
                        <button key={t.key} role="tab" type="button" aria-selected={tray === t.key} data-testid={`tray-${t.key}`} onClick={() => s.setTray(t.key)} className={`rounded-md px-2 py-1 text-xs font-medium ${tray === t.key ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <span className="hidden gap-1 lg:flex">
                      <Btn small variant="ghost" onClick={() => setTrayTall(!trayTall)}>
                        {trayTall ? "▾ smaller" : "▴ taller"}
                      </Btn>
                      <Btn small variant="ghost" onClick={() => setExplorer(!explorer)}>
                        {explorer ? "Hide explorer" : "Show explorer"}
                      </Btn>
                    </span>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto">{trayBody}</div>
                </div>
              ) : null}
            </section>
            <aside className={`min-h-0 overflow-auto border-l border-slate-200 bg-white p-3 lg:order-none ${mobileTab === "inspect" ? "order-2" : "hidden lg:block"}`} aria-label="Inspector" data-testid="inspector">
              <div className="mb-2 text-[11px] text-slate-500">{st.hint}</div>
              {inspector}
            </aside>
          </main>
          <nav aria-label="Panels" className="sticky bottom-0 z-20 flex border-t border-slate-200 bg-white lg:hidden">
            {(["inspect", "tray", "explore"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={mobileTab === k} onClick={() => (setMobileTab(k), k === "explore" && setExplorer(true))} className={`min-h-[44px] flex-1 text-sm font-medium ${mobileTab === k ? "bg-slate-900 text-white" : "text-slate-700"}`} data-testid={`mobile-${k}`}>
                {k === "inspect" ? "Details" : k === "tray" ? "Lists" : "Explore"}
              </button>
            ))}
          </nav>
        </>
      ) : null}
      <footer data-testid="footer" className="hidden border-t border-slate-200 bg-white px-3 py-1 text-[11px] text-slate-500 lg:block">
        Recorded HPC results only · campaign {s.health?.campaign ?? "—"} · archive {s.health?.archive_id ?? "—"} · explore {s.exploreMode} · graph {s.graphExplore} · {s.session ? `review session ${s.session.id} (this tab)` : "no session"} ·{" "}
        <Badge tone="slate">{typeof window !== "undefined" && /vercel\.app|omnia-plus-demo/i.test(window.location.hostname) ? "public demo" : "local archive"}</Badge>
      </footer>
    </div>
  );
}
