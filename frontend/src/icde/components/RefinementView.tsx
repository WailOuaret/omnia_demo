import { useEffect, useMemo, useState } from "react";
import { api, type AdaptResult, type EvalSummary } from "../api";
import { display, useIcde } from "../store";
import { ProvenancePanel } from "./CandidatePanels";
import { WorkspaceGraph } from "./StepViews";
import { Badge, Btn, Card, Kv, Notice, Status, fmt } from "./ui";

function DecisionsTable() {
  const st = useIcde();
  const s = st.session;
  if (!s) return <Notice>Creating review session…</Notice>;
  return (
    <Card
      title={`Review session · ${s.decisions.length} decision(s)`}
      testId="decisions"
      actions={
        <span className="flex gap-1.5">
          <Btn small onClick={() => void st.undo()} disabled={!s.can_undo} testId="undo">Undo</Btn>
          <Btn small variant="danger" onClick={() => void st.resetSession()} disabled={!s.decisions.length} testId="reset-session">Reset</Btn>
          <a className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50" href={api.exportUrl(s.id, "json")} download data-testid="export-json">Export JSON</a>
          <a className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50" href={api.exportUrl(s.id, "csv")} download data-testid="export-csv">CSV</a>
        </span>
      }
    >
      <div className="mb-2 flex flex-wrap gap-1 text-[11px]">
        <Badge tone="emerald">{s.counts.accept} accepted</Badge>
        <Badge tone="rose">{s.counts.reject} rejected</Badge>
        <Badge tone="purple">{s.counts.correct} corrected</Badge>
        <Badge tone="yellow">{s.counts.uncertain} uncertain</Badge>
        <span className="text-slate-500">Refined graph (session view): +{s.overlay.added.length} added · {s.overlay.rejected.length} kept out</span>
      </div>
      {s.decisions.length === 0 ? (
        <Notice>No decision yet. Select a candidate (here or in Candidate Generation) and accept, reject, correct or mark it uncertain.</Notice>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1 font-medium">Triple</th>
              <th className="font-medium">Decision</th>
              <th className="font-medium">Correction / note</th>
            </tr>
          </thead>
          <tbody>
            {[...s.decisions].reverse().map((d, i) => (
              <tr key={i} className="border-t border-slate-100 align-top">
                <td className="py-1.5 pr-2">
                  <strong>{display(d.triple[0], d.labels[0])}</strong> — <span className="text-blue-800">{display(d.triple[1], d.labels[1])}</span> → <strong>{display(d.triple[2], d.labels[2])}</strong>
                </td>
                <td>
                  <Badge tone={d.decision === "accept" ? "emerald" : d.decision === "reject" ? "rose" : d.decision === "correct" ? "purple" : "yellow"}>{d.decision}</Badge>
                </td>
                <td className="text-slate-600">
                  {d.corrected ? <span className="font-mono text-[10px]">({d.corrected.join(", ")})</span> : null} {d.note}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function AdaptationResults({ r }: { r: AdaptResult }) {
  const movers = useMemo(
    () =>
      [...r.probes.rows]
        .sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0) || Math.abs(b.rank_before - b.rank_after) - Math.abs(a.rank_before - a.rank_after))
        .slice(0, 8),
    [r],
  );
  const accD = r.reviewed.filter((x) => x.label === "accept").map((x) => x.delta ?? 0);
  const rejD = r.reviewed.filter((x) => x.label === "reject").map((x) => x.delta ?? 0);
  const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const dev = r.dev_evaluation;
  return (
    <div className="space-y-3" data-testid="adapt-results">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 p-2">
          <p className="text-[10px] uppercase text-slate-500">Reviewed triples (trained on)</p>
          <p className="text-sm font-semibold text-slate-900">
            accepted Δs {fmt(mean(accD), 3)} · rejected Δs {fmt(mean(rejD), 3)}
          </p>
          <p className="text-[10px] text-slate-500">{r.n_accepted} accepted / {r.n_rejected} rejected; score s = −‖h+r−t‖₂</p>
        </div>
        <div className="rounded-lg border border-slate-200 p-2">
          <p className="text-[10px] uppercase text-slate-500">Frozen unreviewed probes</p>
          <p className="text-sm font-semibold text-slate-900">{r.probes.n} probes · ρ(before, after) {fmt(r.probes.spearman_before_after, 3)}</p>
          <p className="text-[10px] text-slate-500">mean Δs {fmt(r.probes.mean_delta, 4)} · never used for training</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2">
          <p className="text-[10px] uppercase text-emerald-800">Independent check: AP on D_dev</p>
          <p className="text-sm font-semibold text-emerald-900" data-testid="delta-ap">
            {fmt(dev.ap_before, 4)} → {fmt(dev.ap_after, 4)} ({dev.delta_ap_pp != null ? `${dev.delta_ap_pp >= 0 ? "+" : ""}${dev.delta_ap_pp.toFixed(2)} pp` : "—"})
          </p>
          <p className="text-[10px] text-emerald-800">{dev.n.toLocaleString()} labelled CoDEx-M valid triples (role “dev”, seed 42)</p>
        </div>
      </div>
      {movers.length ? (
        <div>
          <p className="mb-1 text-[11px] font-semibold text-slate-700">Largest score changes among frozen probes</p>
          <p className="mb-1 text-[10px] text-slate-500">
            Only embeddings that appear in reviewed triples receive gradients, so a probe that shares no entity or relation with them keeps exactly the same score; its rank can still move when other probes change.
          </p>
          <table className="w-full text-[11px]">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="font-medium">Probe triple</th>
                <th className="font-medium">rank before → after</th>
                <th className="font-medium">Δ score</th>
              </tr>
            </thead>
            <tbody>
              {movers.map((m, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="py-1 font-mono text-[10px]">{m.triple.join(" · ")}</td>
                  <td>
                    {m.rank_before} → {m.rank_after}
                  </td>
                  <td className="font-mono">{m.delta == null ? "—" : `${m.delta >= 0 ? "+" : ""}${m.delta.toFixed(4)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <details className="text-[11px] text-slate-600">
        <summary className="cursor-pointer text-blue-700">Objective, configuration and normalization</summary>
        <div className="mt-1 space-y-0.5">
          <Kv k="Objective" v={r.objective} />
          <Kv k="Method" v={r.method} />
          {Object.entries(r.config).map(([k, v]) => (
            <Kv key={k} k={k} v={typeof v === "number" ? fmt(v, 4) : String(v)} />
          ))}
          <Kv k="b, T used (recomputed on D_cal)" v={`${fmt(r.normalization.used.b, 4)}, ${fmt(r.normalization.used.T, 4)} (n=${r.normalization.used.n})`} />
          <Kv k="b, T in lock (other checkpoint)" v={r.normalization.lock ? `${fmt(r.normalization.lock.b, 4)}, ${fmt(r.normalization.lock.T, 4)} · ${r.normalization.lock_ckpt_sha256?.slice(0, 10)}…` : "—"} />
          <Kv k="Checkpoint (local)" v={`${r.checkpoint_sha256.slice(0, 12)}… · ${r.device}`} mono />
          <Kv k="Update" v={`${r.update.steps} steps · mean loss ${fmt(r.update.loss_mean, 4)} · ${r.update_seconds}s`} />
          <Kv k="Weight drift ‖θ−θ₀‖ (entities / relations)" v={`${fmt(r.weight_drift_l2.entities, 4)} / ${fmt(r.weight_drift_l2.relations, 4)}`} />
        </div>
      </details>
    </div>
  );
}

function RecordedFeedbackTrack() {
  const dataset = useIcde((s) => s.dataset);
  const [ev, setEv] = useState<EvalSummary | null>(null);
  useEffect(() => {
    api.evaluation().then(setEv).catch(() => setEv(null));
  }, []);
  const f = ev?.feedback_track.find((x) => x.dataset === dataset);
  if (!f) return null;
  return (
    <div className="rounded-lg border border-slate-200 p-2 text-[11px] text-slate-700">
      <p className="font-semibold">
        Recorded feedback track (S7) for {dataset} <Status s={f.status === "RECORDED" ? "RECORDED" : "MISSING"} />
      </p>
      {f.status === "RECORDED" ? (
        <p>
          Reference hits in top-200 on the fixed evaluation pool: {f.hits_topB_before} → {f.hits_topB_after} (Δ {f.delta}), after {f.regeneration?.accepted_edges ?? "—"} simulated-oracle
          acceptances; residual re-ranker status {f.residual_status}. This is graph regeneration with simulated labels, not TransE embedding adaptation.
        </p>
      ) : (
        <p>Not available: the S7 artifacts for this dataset are missing (shown as missing, not zero).</p>
      )}
    </div>
  );
}

export function AdaptationPanel() {
  const st = useIcde();
  const ds = st.datasets.find((d) => d.id === st.dataset);
  const s = st.session;
  const job = st.adaptJob;
  const running = job && ["queued", "running"].includes(job.state);
  const nTrain = s ? s.counts.accept + s.counts.reject + s.counts.correct : 0;
  const res = job?.result as AdaptResult | undefined;
  return (
    <Card title="Learn from feedback" testId="adaptation">
      <div className="space-y-3 text-xs text-slate-700">
        <Notice tone="sky">
          Recording a decision is <strong>not</strong> learning. Learning is a separate step that updates the KGE model with the validated signed, normalized objective:
          <span className="mt-1 block font-mono text-[11px]">L(θ) = mean softplus(−(s⁺−b)/T) + mean softplus((s⁻−b)/T) + γ‖θ−θ₀‖²</span>
          with fixed normalization statistics (b = median, T = IQR of the frozen model's scores on D_cal), anchoring γ = 1e-4, Adam lr 1e-4, 50 steps. Unreviewed candidates are frozen as
          probes and evaluated before/after; AP on held-out labelled D_dev is reported as an independent check.
        </Notice>
        {!ds?.adaptation_live ? (
          <>
            <Notice>
              <Status s="UNAVAILABLE" /> Live adaptation needs a local kge_torch checkpoint; on this machine only <strong>CoDEx-M</strong> has one. Your decisions for {st.dataset} are still
              recorded and exportable.
            </Notice>
            <RecordedFeedbackTrack />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="primary" disabled={!nTrain || Boolean(running)} onClick={() => void st.learn("session")} testId="learn-session">
                {running ? "Updating…" : `Learn from my ${nTrain} decision(s)`}
              </Btn>
              <Btn disabled={Boolean(running)} onClick={() => void st.learn("protocol_replay")} testId="learn-protocol" title="Same update with the validated protocol's 100 labelled reviews from D_review">
                Validated protocol (100 labelled reviews)
              </Btn>
              {s?.adaptation ? <Btn small variant="ghost" onClick={() => void st.resetAdaptation()}>Reset model</Btn> : null}
              {job ? <Status s={job.state} /> : null}
              {s?.adaptation?.stale ? <Badge tone="yellow">stale: decisions changed since the update</Badge> : null}
            </div>
            {!nTrain ? <p className="text-[11px] text-slate-500">Accept, reject or correct at least one candidate to learn from your own decisions.</p> : null}
            {job?.state === "failed" ? <Notice tone="rose">{job.error}</Notice> : null}
            {res?.status === "SUCCEEDED" ? <AdaptationResults r={res} /> : null}
            {res && res.status !== "SUCCEEDED" ? <Notice tone="rose">{res.reason ?? res.status}</Notice> : null}
          </>
        )}
      </div>
    </Card>
  );
}

export function RefinementView() {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]" data-testid="view-refinement">
      <div className="space-y-4">
        <WorkspaceGraph height={420} />
        <DecisionsTable />
        <AdaptationPanel />
      </div>
      <div className="space-y-4">
        <ProvenancePanel />
      </div>
    </div>
  );
}
