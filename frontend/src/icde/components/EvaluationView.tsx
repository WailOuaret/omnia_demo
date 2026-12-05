import { useEffect, useMemo, useState } from "react";
import { api, type EvalRow, type EvalSummary } from "../api";
import { Badge, Card, Notice, Status, fmt } from "./ui";

const ARM_LABEL: Record<string, string> = {
  A0_cluster: "OMNIA (L0)",
  RULE_only: "Rules only (L1)",
  V1_matched: "OMNIA+ (L0+L1)",
  S7_adaptive: "OMNIA+ S7 (feedback track)",
};

// Emphasis form: OMNIA+ in the accent hue, OMNIA in the de-emphasis gray (validated: CVD ΔE 14.0, normal 16.3).
const C_PLUS = "#257de0";
const C_BASE = "#8b95a5";

function Dumbbell({ rows }: { rows: EvalRow[] }) {
  const data = useMemo(() => {
    const by = new Map<string, Record<string, EvalRow>>();
    rows.forEach((r) => by.set(r.dataset, { ...(by.get(r.dataset) ?? {}), [r.arm]: r }));
    return Array.from(by.entries()).map(([ds, arms]) => ({ ds, arms }));
  }, [rows]);
  const [hover, setHover] = useState<string | null>(null);
  const dataMax = Math.max(1, ...rows.filter((r) => r.arm === "A0_cluster" || r.arm === "V1_matched").map((r) => r.hits_at_B_recomputed ?? 0));
  // round the axis to a nice step so gridlines fall on readable values (0, 10, 20, …)
  const step = dataMax <= 10 ? 2 : dataMax <= 25 ? 5 : dataMax <= 60 ? 10 : 20;
  const max = Math.ceil(dataMax / step) * step;
  const W = 640;
  const L = 130;
  const R = 40;
  const rowH = 30;
  const H = data.length * rowH + 36;
  const x = (v: number) => L + ((W - L - R) * v) / max;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const hv = data.find((d) => d.ds === hover);
  return (
    <div className="relative" data-testid="eval-chart">
      <div className="mb-2 flex items-center gap-4 text-[11px] text-slate-700">
        <span className="inline-flex items-center gap-1.5"><svg width="10" height="10" aria-hidden><circle cx="5" cy="5" r="4.5" fill={C_BASE} /></svg> OMNIA (L0)</span>
        <span className="inline-flex items-center gap-1.5"><svg width="10" height="10" aria-hidden><circle cx="5" cy="5" r="4.5" fill={C_PLUS} /></svg> OMNIA+ (L0+L1, matched budget)</span>
        <span className="text-slate-500">Reference hits in the top-200 (recomputed), per dataset</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Hits at 200 for OMNIA and OMNIA+ per dataset">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={8} y2={H - 24} stroke="#e2e8f0" strokeWidth={1} />
            <text x={x(t)} y={H - 8} textAnchor="middle" fontSize={10} fill="#64748b">{t}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const y = 20 + i * rowH;
          const a = d.arms.A0_cluster?.hits_at_B_recomputed;
          const v = d.arms.V1_matched?.hits_at_B_recomputed;
          const has = a != null && v != null;
          return (
            <g key={d.ds} onMouseEnter={() => setHover(d.ds)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(d.ds)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${d.ds}: OMNIA ${a ?? "missing"}, OMNIA+ ${v ?? "missing"}`}>
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill={hover === d.ds ? "#f1f5f9" : "transparent"} />
              <text x={L - 10} y={y + 4} textAnchor="end" fontSize={11} fill="#1e293b" fontWeight={600}>{d.ds}</text>
              {has ? (
                <>
                  <line x1={x(a!)} x2={x(v!)} y1={y} y2={y} stroke="#cbd5e1" strokeWidth={2} />
                  <circle cx={x(a!)} cy={y} r={5} fill={C_BASE} stroke="#fff" strokeWidth={2} />
                  <circle cx={x(v!)} cy={y} r={5} fill={C_PLUS} stroke="#fff" strokeWidth={2} />
                  <text x={Math.max(x(a!), x(v!)) + 10} y={y + 4} fontSize={10} fill="#334155">
                    {a} → {v}
                  </text>
                </>
              ) : (
                <text x={L} y={y + 4} fontSize={10} fill="#be123c">missing</text>
              )}
            </g>
          );
        })}
      </svg>
      {hv ? (
        <div className="pointer-events-none absolute right-2 top-8 w-64 rounded-lg border border-slate-200 bg-white p-2 text-[11px] shadow-lg" role="tooltip">
          <p className="font-semibold text-slate-900">{hv.ds}</p>
          {Object.keys(ARM_LABEL).map((k) => {
            const r = hv.arms[k];
            return (
              <p key={k} className="flex justify-between text-slate-700">
                <span>{ARM_LABEL[k]}</span>
                <span className="font-medium">{r && r.status === "PRESENT" ? `${r.hits_at_B_recomputed} (${fmt((r.recall_at_B ?? 0) * 100, 2)}%)` : "missing"}</span>
              </p>
            );
          })}
          <p className="mt-1 text-slate-500">eligible reference positives: {hv.arms.V1_matched?.eligible_reference_positives?.toLocaleString() ?? "—"}</p>
        </div>
      ) : null}
    </div>
  );
}

function OutcomeSummary({ rows }: { rows: EvalRow[] }) {
  const ds = Array.from(new Set(rows.map((r) => r.dataset)));
  const pairs = ds.map((d) => {
    const a = rows.find((r) => r.dataset === d && r.arm === "A0_cluster")?.hits_at_B_recomputed;
    const v = rows.find((r) => r.dataset === d && r.arm === "V1_matched")?.hits_at_B_recomputed;
    return { d, a, v };
  });
  const both = pairs.filter((p) => p.a != null && p.v != null);
  const up = both.filter((p) => p.v! > p.a!);
  const tie = both.filter((p) => p.v === p.a);
  const down = both.filter((p) => p.v! < p.a!);
  return (
    <p className="mt-2 text-[11px] text-slate-700" data-testid="eval-outcome">
      OMNIA+ is higher on <strong>{up.length}</strong> of {both.length} datasets{tie.length ? `, equal on ${tie.length}` : ""} and <strong className="text-rose-700">lower on {down.length}</strong>
      {down.length ? ` (${down.map((p) => `${p.d}: ${p.a} → ${p.v}`).join("; ")})` : ""}. Single seed (42) with no variance estimate, so small differences should not be over-read.
    </p>
  );
}

export function EvaluationView() {
  const [ev, setEv] = useState<EvalSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.evaluation().then(setEv).catch((e) => setErr(String(e)));
  }, []);
  if (err) return <Notice tone="rose">{err}</Notice>;
  if (!ev) return <p className="text-sm text-slate-500">Loading evaluation…</p>;
  const datasets = Array.from(new Set(ev.rows.map((r) => r.dataset)));
  const proto = ev.adaptation_protocol_local;
  return (
    <div className="space-y-4" data-testid="view-evaluation">
      <Notice tone="sky">
        All numbers come from the archived campaign (seed 42, B = 200, P = 10,000) and are <strong>recomputed</strong> locally from the archived candidate files against the canonical
        reference split. Hits@200 counts held-out reference positives among the 200 top-ranked candidates; unlabelled candidates are not negatives, so this is not precision. Missing artifacts
        are shown as <em>missing</em>, never as zero. <a className="text-blue-700 underline" href={api.evaluationCsvUrl()} download>Download CSV</a>
      </Notice>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card title="OMNIA → OMNIA+ at matched budget (hits@200)">
          <Dumbbell rows={ev.rows} />
          <OutcomeSummary rows={ev.rows} />
        </Card>
        <Card title="Learn from feedback — local evidence">
          {proto ? (
            <div className="space-y-1 text-xs text-slate-700">
              <p>
                <Status s="LIVE_LOCAL_UPDATE" /> CoDEx-M, validated <code>calibrated_signed</code> update with the protocol's {proto.protocol?.budget ?? 100} labelled reviews (D_review, seed 42), local
                checkpoint {proto.checkpoint_sha256.slice(0, 10)}…
              </p>
              <p className="text-sm font-semibold text-emerald-800">
                AP on D_dev {fmt(proto.dev_evaluation.ap_before, 4)} → {fmt(proto.dev_evaluation.ap_after, 4)} ({proto.dev_evaluation.delta_ap_pp != null ? `${proto.dev_evaluation.delta_ap_pp >= 0 ? "+" : ""}${proto.dev_evaluation.delta_ap_pp.toFixed(2)} pp` : "—"})
              </p>
              <p className="text-[11px] text-slate-500">
                Single review seed on this machine. The lock's multi-seed mean (+3.80 pp) was measured on a different checkpoint and is not claimed here.
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Not run yet on this machine. Run it from Graph Refinement → “Validated protocol” on CoDEx-M.</p>
          )}
        </Card>
      </div>
      <Card title="Per dataset and method (recorded vs recomputed)">
        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-testid="eval-table">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-1 font-medium">Dataset</th>
                <th className="font-medium">Method</th>
                <th className="text-right font-medium">hits@200</th>
                <th className="text-right font-medium">recomputed</th>
                <th className="text-right font-medium">recall@200</th>
                <th className="text-right font-medium">in pool (P)</th>
                <th className="text-right font-medium">vs OMNIA</th>
                <th className="text-right font-medium">generated union</th>
                <th className="pl-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {datasets.map((ds) =>
                ev.rows
                  .filter((r) => r.dataset === ds)
                  .map((r, i) => {
                    const a0 = ev.rows.find((x) => x.dataset === ds && x.arm === "A0_cluster")?.hits_at_B_recomputed;
                    const v1 = ev.rows.find((x) => x.dataset === ds && x.arm === "V1_matched")?.hits_at_B_recomputed;
                    const present = r.status === "PRESENT";
                    const d = present && a0 != null && r.arm !== "A0_cluster" ? (r.hits_at_B_recomputed ?? 0) - a0 : null;
                    // negative result = below the method this arm is meant to improve on, at the same budget
                    const ref = r.arm === "S7_adaptive" ? v1 : r.arm === "V1_matched" ? a0 : null;
                    const refName = r.arm === "S7_adaptive" ? "OMNIA+ (L0+L1)" : "OMNIA (L0)";
                    const neg = present && ref != null && (r.hits_at_B_recomputed ?? 0) < ref;
                    return (
                      <tr key={ds + r.arm} className={`border-t ${i === 0 ? "border-slate-300" : "border-slate-100"} ${r.arm === "V1_matched" ? "bg-blue-50/40" : ""}`}>
                        <td className="py-1 font-semibold text-slate-900">{i === 0 ? `${ds} · ${r.regime}` : ""}</td>
                        <td className="text-slate-700">{ARM_LABEL[r.arm]}</td>
                        <td className="text-right">{present ? r.hits_at_B_recorded : <span className="text-rose-700">missing</span>}</td>
                        <td className="text-right">{present ? r.hits_at_B_recomputed : "—"}</td>
                        <td className="text-right">{present && r.recall_at_B != null ? `${(r.recall_at_B * 100).toFixed(2)}%` : "—"}</td>
                        <td className="text-right">{present ? r.pool_reachable_recomputed : "—"}</td>
                        <td className={`text-right ${d != null && d < 0 ? "text-rose-700" : ""}`}>{d == null ? "" : `${d > 0 ? "+" : ""}${d}`}</td>
                        <td className="text-right">{present ? fmt(r.generated_union) : "—"}</td>
                        <td className="pl-3">
                          {present ? <Status s="RECORDED" /> : <Status s={r.status === "INTEGRITY_FAILED" || r.status === "NOT_IMPORTED" ? r.status : "MISSING"} />} {neg ? <Badge tone="rose" title={`Lower than ${refName} at the same budget`}>negative result</Badge> : null}
                        </td>
                      </tr>
                    );
                  }),
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Recorded validation stages and feedback track (S7)">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-1 font-medium">Dataset</th>
                <th className="font-medium">TransE (S7 pool)</th>
                <th className="font-medium">LLM (top-40 OMNIA+)</th>
                <th className="font-medium">Feedback track: hits@200 before → after</th>
                <th className="font-medium">Residual re-ranker</th>
              </tr>
            </thead>
            <tbody>
              {ev.feedback_track.map((f) => (
                <tr key={f.dataset} className="border-t border-slate-100">
                  <td className="py-1 font-semibold">{f.dataset}</td>
                  <td>{f.structural ? `${fmt(f.structural.n_kept)} / ${fmt(f.structural.n_scored)} kept (thr ${fmt(f.structural.threshold, 3)})` : <span className="text-rose-700">missing</span>}</td>
                  <td>
                    {f.semantic && f.semantic.verdict_counts
                      ? Object.entries(f.semantic.verdict_counts).map(([k, v]) => `${v} ${k}`).join(", ")
                      : <span className="text-rose-700">missing</span>}
                  </td>
                  <td>{f.status === "RECORDED" ? `${f.hits_topB_before} → ${f.hits_topB_after} (Δ ${f.delta}) · eval pool ${f.n_eval}` : <span className="text-rose-700">missing</span>}</td>
                  <td>{f.residual_status ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          The S7 feedback track uses simulated oracle labels on a fixed hash-split pool and graph regeneration; its residual re-ranker was not fitted in these runs. It is reported as recorded and
          is not TransE embedding learning.
        </p>
      </Card>
    </div>
  );
}
