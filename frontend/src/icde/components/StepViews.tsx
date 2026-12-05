import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { activeRows, overlay, useIcde } from "../store";
import { CandidateList, NodeInspector, ProvenancePanel, SourceBadge } from "./CandidatePanels";
import { buildGraphModel, IcdeGraph } from "./IcdeGraph";
import { ScopePanel } from "./ScopePanel";
import { Badge, Btn, Card, Notice, Segmented, Status, TripleText, fmt } from "./ui";

export function WorkspaceGraph({ height }: { height: number }) {
  const st = useIcde();
  const [fitKey, setFitKey] = useState(0);
  const ov = useMemo(
    () => overlay({ runMode: st.runMode, method: st.method, replay: st.replay, liveRows: st.liveRows }),
    [st.runMode, st.method, st.replay, st.liveRows],
  );
  const scope = useMemo(
    () => new Set(st.scopeMode === "displayed" && st.neighborhood ? st.neighborhood.nodes.map((n) => n.id) : st.seeds.map((s) => s.id)),
    [st.scopeMode, st.neighborhood, st.seeds],
  );
  const model = useMemo(
    () =>
      buildGraphModel({
        nb: st.neighborhood,
        candidates: ov.rows,
        selected: st.selected,
        selectedNode: st.selectedNode,
        kinds: ov.kinds,
        session: st.session,
        scope,
      }),
    [st.neighborhood, ov, st.selected, st.selectedNode, st.session, scope],
  );
  useEffect(() => setFitKey((k) => k + 1), [st.neighborhood, ov]);
  const nb = st.neighborhood;
  return (
    <IcdeGraph
      model={model}
      height={height}
      fitKey={fitKey}
      onNode={(id) => st.selectNode(id)}
      onEdge={(id) => {
        const cid = model.candidateEdgeIds[id];
        if (cid) {
          const row = ov.rows.find((r) => r.cid === cid);
          if (row) void st.selectCandidate(row);
        }
      }}
      onPane={() => st.selectNode(null)}
      caption={
        nb ? (
          <span>
            {nb.counts.displayed_nodes}/{nb.counts.available_nodes.toLocaleString()}
            {nb.counts.available_is_lower_bound ? "+" : ""} nodes · {nb.counts.displayed_edges} edges · {ov.rows.length} candidate edges drawn
            {st.nbLoading ? " · loading…" : ""}
          </span>
        ) : st.nbLoading ? (
          "loading…"
        ) : undefined
      }
      empty={st.nbLoading ? "Loading neighbourhood…" : "Search an entity to start exploring."}
    />
  );
}

export function GenerationView() {
  const [filter, setFilter] = useState<string | null>(null);
  return (
    <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)_400px]" data-testid="view-generation">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <ScopePanel />
      </div>
      <div className="min-w-0 space-y-4">
        <WorkspaceGraph height={500} />
        <CandidateList filterEntity={filter} onClearFilter={() => setFilter(null)} />
      </div>
      <div className="space-y-4 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:self-start xl:overflow-y-auto" aria-label="Details">
        <NodeInspector onFilter={setFilter} />
        <ProvenancePanel />
      </div>
    </div>
  );
}

function useRows(n: number) {
  const st = useIcde();
  return activeRows(st).slice(0, n);
}

export function StructuralView() {
  const st = useIcde();
  const [n, setN] = useState(50);
  const rows = useRows(n);
  const ds = st.datasets.find((d) => d.id === st.dataset);
  const meta = st.localStructuralMeta;
  const [rep, setRep] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    api.dataset(st.dataset).then((m) => setRep(m)).catch(() => setRep(null));
  }, [st.dataset]);
  const structStatus = (rep?.structural_status ?? null) as null | {
    recorded: { available: boolean; n_recorded_scores: number; threshold: number; scope: string };
    local_reproduction: { available: boolean; report: null | { threshold_local: number; score_agreement_on_recorded_S7_pool: { spearman_rho: number; keep_decision_agreement: number; mean_abs_diff: number }; checkpoint_sha256: string } };
  };
  const agree = structStatus?.local_reproduction.report?.score_agreement_on_recorded_S7_pool;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]" data-testid="view-structural">
      <div className="space-y-4">
        <Card title="Structural validation — TransE distance ‖h + r − t‖₂ (lower = more plausible)">
          <div className="space-y-2 text-xs text-slate-700">
            <p>
              <Status s="RECORDED" /> The campaign saved TransE distances for the S7 scoring pool only ({structStatus?.recorded.n_recorded_scores?.toLocaleString() ?? "—"} triples,
              threshold {fmt(structStatus?.recorded.threshold)}). OMNIA and OMNIA+ rankings do not use TransE; most top-ranked candidates therefore have no recorded score.
            </p>
            {structStatus?.local_reproduction.available ? (
              <Notice tone="yellow">
                <strong>LOCAL_REPRODUCTION available.</strong> Same research code, graph and hyper-parameters, re-trained on this machine (checkpoint{" "}
                <span className="font-mono">{structStatus.local_reproduction.report?.checkpoint_sha256.slice(0, 12)}…</span>). Measured agreement with the recorded scores:
                Spearman ρ = {fmt(agree?.spearman_rho, 3)}, keep/filter agreement {fmt((agree?.keep_decision_agreement ?? 0) * 100, 1)}%, mean |Δ| = {fmt(agree?.mean_abs_diff, 3)}. The
                weights differ from the campaign checkpoint; use local scores as illustrative, not as campaign results.
              </Notice>
            ) : (
              <Notice>
                No local TransE checkpoint for {st.dataset}. Live structural scoring is unavailable (no fallback). It can be reproduced locally with{" "}
                <code className="font-mono">python scripts/reproduce_transe_checkpoint.py --dataset {st.dataset}</code>.
              </Notice>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Segmented label="How many" value={String(n)} onChange={(v) => setN(Number(v))} options={[{ value: "25", label: "top 25" }, { value: "50", label: "top 50" }, { value: "200", label: "top 200" }]} />
              <Btn
                variant="primary"
                disabled={!ds?.structural_local_reproduction || !rows.length || st.structuralLoading}
                onClick={() => void st.scoreStructural(rows)}
                testId="score-structural"
              >
                {st.structuralLoading ? "Scoring…" : "Score with local reproduction"}
              </Btn>
              {meta ? <Status s={meta.status} /> : null}
            </div>
          </div>
        </Card>
        <Card title={`Candidates (${rows.length})`}>
          {rows.length === 0 ? (
            <Notice>Run “Prepared results” or “Run live” in Candidate Generation first.</Notice>
          ) : (
            <table className="w-full text-xs" data-testid="structural-table">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="py-1 font-medium">Candidate</th>
                  <th className="font-medium">Source</th>
                  <th className="font-medium">Recorded TransE</th>
                  <th className="font-medium">Local reproduction</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const l = st.localStructural[r.cid];
                  return (
                    <tr key={r.cid} className={`cursor-pointer border-t border-slate-100 ${st.selected?.cid === r.cid ? "bg-blue-50" : "hover:bg-slate-50"}`} onClick={() => void st.selectCandidate(r)}>
                      <td className="py-1.5 pr-2"><TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} /></td>
                      <td><SourceBadge r={r} /></td>
                      <td>
                        {r.structural?.status === "RECORDED" ? (
                          <span>{fmt(r.structural.transe_l2, 3)} <Badge tone={r.structural.keep ? "emerald" : "rose"}>{r.structural.keep ? "keep" : "filter"}</Badge></span>
                        ) : (
                          <span className="text-slate-400">not recorded</span>
                        )}
                      </td>
                      <td>
                        {l?.transe_l2 != null ? (
                          <span>{fmt(l.transe_l2, 3)} <Badge tone={l.keep ? "emerald" : "rose"}>{l.keep ? "keep" : "filter"}</Badge></span>
                        ) : (
                          <span className="text-slate-400">{l ? l.status.toLowerCase() : "—"}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <div className="space-y-4">
        <WorkspaceGraph height={340} />
        <ProvenancePanel />
      </div>
    </div>
  );
}

export function SemanticView() {
  const st = useIcde();
  const [budget, setBudget] = useState(5);
  const [gate, setGate] = useState<"structural_keep" | "none">("structural_keep");
  const rows = useRows(200);
  const ds = st.datasets.find((d) => d.id === st.dataset);
  const [oll, setOll] = useState(st.health?.ollama ?? null);
  useEffect(() => {
    api.ollama().then(setOll).catch(() => undefined);
  }, []);
  const canGate = Boolean(ds?.structural_local_reproduction);
  const effGate = canGate ? gate : "none";
  const recorded = rows.filter((r) => r.semantic?.status === "RECORDED");
  // rows without a live verdict, or whose live call failed (retry), are the next to send
  const target = rows.filter((r) => !st.semanticLive[r.cid] || st.semanticLive[r.cid].error).slice(0, budget);
  const failed = rows.map((r) => st.semanticLive[r.cid]).filter((l) => l?.error);
  const job = st.semanticJob;
  const running = job && ["queued", "running"].includes(job.state);
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]" data-testid="view-semantic">
      <div className="space-y-4">
        <Card title={`Semantic validation — LLM plausibility (recorded: ${oll?.recorded_model ?? "mistral:latest"})`}>
          <div className="space-y-2 text-xs text-slate-700">
            <p>
              <Status s="RECORDED" /> {recorded.length} of the {rows.length} candidates in view have a recorded campaign trace (top-40 OMNIA+ candidates, temperature 0.1, prompt with
              provenance identifiers only). In the recorded campaign the LLM stage was <strong>not</strong> gated by the structural filter.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span>Ollama:</span>
              {oll?.available ? (
                oll.model_present ? <Status s="LIVE" title={oll.host} /> : <Badge tone="rose">model {oll.model} not pulled</Badge>
              ) : (
                <Status s="UNAVAILABLE" title={oll?.reason} />
              )}
              <span className="text-slate-500">{oll?.host}</span>
            </div>
            {!oll?.available ? (
              <Notice>
                Live LLM validation needs a local Ollama daemon (<code className="font-mono">ollama serve</code>) with <code className="font-mono">{oll?.model ?? "mistral:latest"}</code>. No
                fallback or simulated verdict is shown.
              </Notice>
            ) : !oll.model_present ? (
              <Notice tone="yellow">
                Ollama is running but <code className="font-mono">{oll.model}</code> is not installed (installed: {oll.models?.length ? oll.models.join(", ") : "none"}). It is not downloaded
                automatically: run <code className="font-mono">ollama pull {oll.model}</code>, or start the backend with{" "}
                <code className="font-mono">OMNIA_ICDE_OLLAMA_MODEL=&lt;installed model&gt;</code>; verdicts from another model are labelled as such. No fallback verdict is shown.
              </Notice>
            ) : oll.matches_recorded_model === false ? (
              <Notice tone="yellow">
                Live verdicts use <code className="font-mono">{oll.model}</code>, not the campaign&apos;s <code className="font-mono">{oll.recorded_model}</code>: same prompt and parser, but
                not comparable with the recorded verdicts.
              </Notice>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="Gate"
                value={effGate}
                onChange={(v) => setGate(v)}
                options={[
                  { value: "structural_keep", label: "only structurally kept", title: canGate ? "Use the local TransE reproduction as gate" : "No local TransE for this dataset" },
                  { value: "none", label: "no gate (as recorded)" },
                ]}
              />
              <label className="flex items-center gap-1">
                budget
                <input type="number" min={1} max={40} value={budget} onChange={(e) => setBudget(Math.max(1, Math.min(40, Number(e.target.value))))} className="w-14 rounded border border-slate-300 px-1 py-0.5" aria-label="LLM call budget" />
              </label>
              <Btn variant="primary" disabled={!oll?.available || !oll.model_present || !target.length || Boolean(running)} onClick={() => void st.runSemantic(target, effGate, budget)} testId="run-semantic">
                {running ? "Asking the LLM…" : `Validate next ${target.length} live`}
              </Btn>
              {job ? <Status s={job.state} /> : null}
            </div>
            {!canGate ? <p className="text-[11px] text-slate-500">Structural gating needs a local TransE reproduction; for {st.dataset} the run is explicitly ungated.</p> : null}
            {job?.result && (job.result as { filtered_by_gate?: unknown[] }).filtered_by_gate?.length ? (
              <Notice tone="yellow">{(job.result as { filtered_by_gate: unknown[] }).filtered_by_gate.length} candidate(s) were filtered by the structural gate and not sent to the LLM.</Notice>
            ) : null}
            {failed.length ? (
              <Notice tone="rose" testId="semantic-errors">
                {failed.length} live call(s) failed and have no verdict. First error: <code className="break-all font-mono">{failed[0]?.error}</code>. Free GPU memory or check
                Ollama, then press the button again to retry them.
              </Notice>
            ) : null}
          </div>
        </Card>
        <Card title="Verdicts">
          {rows.length === 0 ? (
            <Notice>Run candidate generation first.</Notice>
          ) : (
            <table className="w-full text-xs" data-testid="semantic-table">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="py-1 font-medium">Candidate</th>
                  <th className="font-medium">Recorded</th>
                  <th className="font-medium">Live</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 60).map((r) => {
                  const l = st.semanticLive[r.cid];
                  return (
                    <tr key={r.cid} className={`cursor-pointer border-t border-slate-100 ${st.selected?.cid === r.cid ? "bg-blue-50" : "hover:bg-slate-50"}`} onClick={() => void st.selectCandidate(r)}>
                      <td className="py-1.5 pr-2"><TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} /></td>
                      <td>{r.semantic?.status === "RECORDED" ? <Badge tone={r.semantic.verdict === "plausible" ? "emerald" : r.semantic.verdict === "implausible" ? "rose" : "yellow"}>{r.semantic.verdict}</Badge> : <span className="text-slate-400">—</span>}</td>
                      <td>
                        {l?.error ? (
                          <span title={l.error}>
                            <Badge tone="rose">call failed</Badge>
                          </span>
                        ) : l ? (
                          <span className="inline-flex items-center gap-1">
                            <Badge tone={l.verdict === "plausible" ? "emerald" : l.verdict === "implausible" ? "rose" : "yellow"}>{l.verdict}</Badge>
                            {l.model ? <span className={`font-mono text-[10px] ${l.matches_recorded_model === false ? "text-yellow-800" : "text-slate-500"}`}>{l.model}</span> : null}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <div className="space-y-4">
        <WorkspaceGraph height={340} />
        <ProvenancePanel />
      </div>
    </div>
  );
}
