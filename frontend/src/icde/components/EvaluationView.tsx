/**
 * Experimental Evaluation (separate from the workflow; the workspace state is kept).
 * Two sections in the manuscript's terms. Every value is read from the archive service: the matched
 * OMNIA/OMNIA+ pairs of the evaluation campaign and the recorded CoDEx-M adaptation runs. A recorded zero
 * is drawn as zero; a pair that cannot be compared says "Comparison unavailable" and is never drawn as zero.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { archiveApi } from "../archiveApi";
import type { AdaptationListItem, MatchedPair } from "../archiveTypes";
import { UI } from "../copy";
import { fmtInt, fmtNum, fmtSigned, isNum } from "../selectors";
import { useIcde } from "../store";
import { Btn, Segmented, Spinner } from "./ui";

const OMNIA_C = "#64748b"; // neutral comparator (slate-500)
const PLUS_C = "#2563eb"; // OMNIA+ (blue-600)

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((e) => setW(Math.max(280, Math.floor(e[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Integer-friendly axis: a 1/2/5 step giving about five intervals, and a maximum that is a multiple of it. */
function niceScale(v: number): { max: number; step: number } {
  const rough = Math.max(v, 1) / 5;
  const p = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * p).find((s) => s >= rough) ?? 10 * p);
  return { max: Math.max(step, Math.ceil(v / step) * step), step };
}

const comparable = (p: MatchedPair) => (p.status === "matched" || p.status === "mismatch_recorded_vs_recomputed") && isNum(p.A0_hits) && isNum(p.V1_hits);

/** Paired horizontal bars from one zero baseline: OMNIA (neutral) and OMNIA+ (blue) per dataset. */
function PairedBars({ rows, onFocus }: { rows: MatchedPair[]; onFocus: (p: MatchedPair | null) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const vals = rows.filter(comparable).flatMap((p) => [p.A0_hits as number, p.V1_hits as number]);
  const { max, step } = niceScale(Math.max(1, ...vals));
  const labelW = Math.min(132, Math.max(96, w * 0.26));
  const right = 40;
  const bar = 12;
  const gap = 2;
  const rowH = bar * 2 + gap + 16;
  const top = 22;
  const H = top + rows.length * rowH + 6;
  const x = (v: number) => labelW + ((w - labelW - right) * v) / max;
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  // 4px rounded data end, square at the baseline
  const barPath = (x0: number, y: number, len: number) => {
    if (len <= 0) return "";
    const r = Math.min(4, len);
    return `M${x0},${y} H${x0 + len - r} Q${x0 + len},${y} ${x0 + len},${y + r} V${y + bar - r} Q${x0 + len},${y + bar} ${x0 + len - r},${y + bar} H${x0} Z`;
  };
  return (
    <div ref={ref} className="w-full" data-testid="eval-chart">
      <svg width={w} height={H} role="img" aria-label="Held-out reference triples recovered in the top-200 candidates, OMNIA and OMNIA+, per dataset (values also in the table)">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} y1={top - 6} x2={x(t)} y2={H - 4} stroke="#e2e8f0" strokeWidth={1} />
            <text x={x(t)} y={top - 10} fontSize="11" fill="#64748b" textAnchor="middle">
              {fmtInt(t)}
            </text>
          </g>
        ))}
        <line x1={x(0)} y1={top - 6} x2={x(0)} y2={H - 4} stroke="#94a3b8" strokeWidth={1} />
        {rows.map((p, i) => {
          const y = top + i * rowH + 6;
          const ok = comparable(p);
          return (
            <g
              key={p.dataset}
              tabIndex={0}
              aria-label={ok ? `${p.dataset}: OMNIA ${p.A0_hits}, OMNIA+ ${p.V1_hits} of ${p.eligible} held-out triples` : `${p.dataset}: ${UI.comparisonUnavailable}`}
              onMouseEnter={() => onFocus(p)}
              onFocus={() => onFocus(p)}
              onMouseLeave={() => onFocus(null)}
              onBlur={() => onFocus(null)}
              style={{ outline: "none" }}
              data-testid={`eval-row-${p.dataset}`}
            >
              <rect x={0} y={y - 4} width={w} height={rowH - 4} fill="transparent" />
              <text x={labelW - 10} y={y + bar + 4} fontSize="12.5" fill="#0f172a" textAnchor="end">
                {p.dataset}
              </text>
              {ok ? (
                <>
                  <path d={barPath(x(0), y, x(p.A0_hits as number) - x(0))} fill={OMNIA_C} />
                  <text x={x(p.A0_hits as number) + 5} y={y + bar - 2} fontSize="11.5" fill="#334155">
                    {fmtInt(p.A0_hits)}
                  </text>
                  <path d={barPath(x(0), y + bar + gap, x(p.V1_hits as number) - x(0))} fill={PLUS_C} />
                  <text x={x(p.V1_hits as number) + 5} y={y + 2 * bar + gap - 2} fontSize="11.5" fill="#0f172a" fontWeight={600}>
                    {fmtInt(p.V1_hits)}
                  </text>
                </>
              ) : (
                <text x={labelW + 4} y={y + bar + 4} fontSize="12" fill="#92400e">
                  {UI.comparisonUnavailable}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SparseSection() {
  const s = useIcde();
  const ev = s.evaluation.value;
  const [regime, setRegime] = useState<"sparse" | "full" | "all">("sparse");
  const [table, setTable] = useState(false);
  const [focus, setFocus] = useState<MatchedPair | null>(null);
  const rows = useMemo(() => (ev?.pairs ?? []).filter((p) => regime === "all" || p.regime === regime), [ev, regime]);
  const cmp = rows.filter(comparable);
  const higher = cmp.filter((p) => (p.V1_hits as number) > (p.A0_hits as number)).length;
  const lower = cmp.filter((p) => (p.V1_hits as number) < (p.A0_hits as number)).length;
  const tied = cmp.length - higher - lower;
  const run = rows[0];
  return (
    <section className="rounded-md border border-slate-200 bg-white p-4" aria-labelledby="eval-sparse-title" data-testid="eval-sparse">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="eval-sparse-title" className="text-lg font-semibold text-slate-900">
            {UI.evaluationSparse}
          </h2>
          <p className="mt-0.5 max-w-3xl text-[13.5px] text-slate-600">
            Held-out reference triples recovered among each method's globally ranked top-{run?.B ?? 200} candidates, at the same budget on the same graph. This is not link-prediction Hits@K or precision. Values below come from the extended demonstration campaign ({run?.campaign ?? "demo_readiness_20261201"}); they are related to, but not identical with, the earlier sparse/full recovery numbers reported in the manuscript Table I.
          </p>
        </div>
        <Segmented
          small
          label="Benchmarks"
          value={regime}
          onChange={setRegime}
          options={[
            { value: "sparse", label: "Sparse" },
            { value: "full", label: "Full" },
            { value: "all", label: "All ten" },
          ]}
          testId="eval-regime"
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px] text-slate-700" data-testid="eval-legend">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: OMNIA_C }} aria-hidden />
          OMNIA
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: PLUS_C }} aria-hidden />
          OMNIA+
        </span>
        <span className="text-slate-500" data-testid="eval-outcome">
          OMNIA+ higher on {higher}, lower on {lower}
          {tied ? `, tied on ${tied}` : ""} of {cmp.length} benchmark{cmp.length === 1 ? "" : "s"}
          {rows.length - cmp.length ? ` · ${rows.length - cmp.length} ${UI.comparisonUnavailable.toLowerCase()}` : ""}.
        </span>
        <button type="button" className="ml-auto text-[13px] text-blue-700 underline-offset-2 hover:underline" aria-pressed={table} onClick={() => setTable(!table)} data-testid="eval-table-toggle">
          {table ? "Show chart" : "Show as table"}
        </button>
      </div>
      {table ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]" data-testid="eval-table">
            <thead className="text-left text-[12px] text-slate-500">
              <tr>
                <th className="py-1 font-medium">Benchmark</th>
                <th className="py-1 font-medium">Regime</th>
                <th className="py-1 text-right font-medium">Held-out triples</th>
                <th className="py-1 text-right font-medium">OMNIA</th>
                <th className="py-1 text-right font-medium">OMNIA+</th>
                <th className="py-1 text-right font-medium">Difference</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((p) => (
                <tr key={p.dataset} className="border-t border-slate-100">
                  <td className="py-1">{p.dataset}</td>
                  <td className="py-1 text-slate-600">{p.regime ?? "—"}</td>
                  <td className="py-1 text-right">{fmtInt(p.eligible)}</td>
                  {comparable(p) ? (
                    <>
                      <td className="py-1 text-right">{fmtInt(p.A0_hits)}</td>
                      <td className="py-1 text-right font-semibold">{fmtInt(p.V1_hits)}</td>
                      <td className={`py-1 text-right ${(p.V1_hits as number) < (p.A0_hits as number) ? "text-rose-700" : ""}`}>{fmtSigned((p.V1_hits as number) - (p.A0_hits as number), 0)}</td>
                    </>
                  ) : (
                    <td className="py-1 text-right text-amber-800" colSpan={3}>
                      {UI.comparisonUnavailable}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <PairedBars rows={rows} onFocus={setFocus} />
          <p className="min-h-[1.5rem] text-[12.5px] text-slate-700" aria-live="polite" data-testid="eval-tooltip">
            {focus
              ? comparable(focus)
                ? `${focus.dataset}: OMNIA ${fmtInt(focus.A0_hits)}, OMNIA+ ${fmtInt(focus.V1_hits)} of ${fmtInt(focus.eligible)} held-out triples (recall ${fmtNum((focus.A0_recall ?? 0) * 100, 2)}% → ${fmtNum((focus.V1_recall ?? 0) * 100, 2)}%).`
                : `${focus.dataset}: ${UI.comparisonUnavailable} (${focus.status.replace(/_/g, " ")}).`
              : "Point at or tab to a benchmark for its exact values."}
          </p>
        </>
      )}
      <details className="mt-2 text-[12.5px] text-slate-600">
        <summary className="cursor-pointer text-slate-700">Campaign details</summary>
        <p className="mt-1">
          Campaign {run?.campaign ?? "—"} · seed {run?.seed ?? "—"} · top-{run?.B ?? "—"} candidates per method · stored pool {fmtInt(run?.P ?? null)} · pairs are compared only when dataset version, seed, budget and held-out set match. One seed; no confidence interval is claimed. A recorded zero is shown as 0; a missing value is never drawn as zero.
        </p>
        <a className="mt-1 inline-block text-blue-700 underline" href={archiveApi.evaluationCsvUrl()} download data-testid="eval-csv">
          Download all pairs (CSV)
        </a>
      </details>
    </section>
  );
}

/** Manuscript Table II matched modes (three review seeds, budget 100); presentation labels only. */
const TABLE_II: { id: string; text: string; note?: string }[] = [
  { id: "frozen", text: "No adaptation (frozen)", note: "control" },
  { id: "matched_replay_only", text: "Replay without feedback", note: "control" },
  { id: "rejected_only", text: "Rejected triples + replay" },
  { id: "distill", text: "Feedback + distillation" },
];

const OTHER_MODES: { id: string; text: string }[] = [
  { id: "naive", text: "Naive update" },
  { id: "replay", text: "Replay (mixed)" },
  { id: "accepted_only", text: "Accepted only" },
];

function meanDelta(runs: AdaptationListItem[], mode: string): number | null {
  const vals = runs.filter((r) => r.mode_requested === mode && isNum(r.delta_ap_pp)).map((r) => r.delta_ap_pp as number);
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function AdaptationSection() {
  const s = useIcde();
  const withRecords = s.datasets.filter((d) => (d.adaptation_records ?? 0) > 0).map((d) => d.id);
  const ds = withRecords[0] ?? null;
  useEffect(() => {
    if (ds && (s.adaptDataset !== ds || s.adaptList.state === "idle")) void s.loadAdaptationList(ds);
  }, [ds]); // eslint-disable-line react-hooks/exhaustive-deps
  const list: AdaptationListItem[] = s.adaptDataset === ds ? s.adaptList.value?.records ?? [] : [];
  const runs = list.filter((r) => r.level === "candidate" && r.family === "icde_corrected_disjoint_roles" && r.budget === 100);
  const seeds = [...new Set(runs.map((r) => r.seed).filter(isNum))].sort((a, b) => a - b);
  const tableII = TABLE_II.filter((m) => runs.some((r) => r.mode_requested === m.id));
  const others = OTHER_MODES.filter((m) => runs.some((r) => r.mode_requested === m.id));
  const cell = (m: string, seed: number) => runs.find((r) => r.mode_requested === m && r.seed === seed) ?? null;
  return (
    <section className="rounded-md border border-slate-200 bg-white p-4" aria-labelledby="eval-adapt-title" data-testid="eval-adaptation">
      <h2 id="eval-adapt-title" className="text-lg font-semibold text-slate-900">
        {UI.evaluationAdaptation}
      </h2>
      <p className="mt-0.5 max-w-3xl text-[13.5px] text-slate-600">
        {ds ?? "—"}: three-run summary matching manuscript Table II (review seeds 42–44; 100 simulated reviews; corrected disjoint-role test evaluation). Means below are primary; per-seed detail follows. Development-split selection metrics stay separate.
      </p>
      {ds && (s.adaptList.state === "loading" || s.adaptDataset !== ds) ? <Spinner label="Reading the recorded experiments…" /> : null}
      {tableII.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-[13px]" data-testid="eval-adapt-table-ii">
            <thead className="text-left text-[12px] text-slate-500">
              <tr>
                <th className="py-1 font-medium">Table II mode</th>
                <th className="py-1 text-right font-medium">Δ AP pp (mean of seeds)</th>
                <th className="py-1 text-right font-medium">Seeds</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {tableII.map((m) => {
                const modeRuns = runs.filter((r) => r.mode_requested === m.id);
                const d = meanDelta(runs, m.id);
                return (
                  <tr key={m.id} className="border-t border-slate-100">
                    <th scope="row" className="py-1 text-left font-normal text-slate-800">
                      {m.text}
                      {m.note ? <span className="ml-1 text-[11px] text-slate-500">({m.note})</span> : null}
                    </th>
                    <td className={`py-1 text-right font-semibold ${isNum(d) && d < 0 ? "text-rose-700" : ""}`}>{d !== null ? fmtSigned(d, 2) : "—"}</td>
                    <td className="py-1 text-right text-slate-600">{modeRuns.map((r) => r.seed).filter(isNum).sort((a, b) => a - b).join(", ") || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-[12px] text-slate-500">Shared AP before adaptation on these archived runs is 66.54%. Exact per-seed AP values remain in the recorded experiment pages.</p>
        </div>
      ) : null}
      {runs.length ? (
        <details className="mt-3 text-[13px]" data-testid="eval-adapt-per-seed">
          <summary className="cursor-pointer text-slate-700">Per-seed Δ AP (pp) and other recorded modes</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-[13px]" data-testid="eval-adapt-table">
              <thead className="text-left text-[12px] text-slate-500">
                <tr>
                  <th className="py-1 font-medium">Update mode</th>
                  {seeds.map((x) => (
                    <th key={x} className="py-1 text-right font-medium">
                      Seed {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...tableII, ...others].map((m) => (
                  <tr key={m.id} className="border-t border-slate-100">
                    <th scope="row" className="py-1 text-left font-normal text-slate-800">
                      {m.text}
                    </th>
                    {seeds.map((x) => {
                      const r = cell(m.id, x);
                      const d = r?.delta_ap_pp;
                      return (
                        <td key={x} className={`py-1 text-right ${isNum(d) && d < 0 ? "text-rose-700" : ""}`}>
                          {r ? fmtSigned(d, 2) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
      {ds ? (
        <div className="mt-3">
          <Btn onClick={() => s.openAdaptation("evaluation", ds)} testId="eval-open-adaptation">
            {UI.inspectRefinementExperiments}
          </Btn>
        </div>
      ) : null}
    </section>
  );
}

export function EvaluationView() {
  const s = useIcde();
  useEffect(() => {
    if (s.evaluation.state === "idle") void s.loadEvaluation();
  }, [s.evaluation.state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="view-evaluation">
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">{UI.evaluationNav}</h1>
            <p className="mt-0.5 text-[14px] text-slate-600">{UI.disclosure}</p>
          </div>
          <Btn onClick={() => s.setPage("workspace")} testId="eval-back">
            {UI.backToWorkflow}
          </Btn>
        </header>
        {s.evaluation.state === "loading" || s.evaluation.state === "idle" ? <Spinner label="Reading the recorded evaluation…" /> : null}
        {s.evaluation.state === "error" ? (
          <p className="text-[13px] text-rose-700" role="alert">
            {s.evaluation.error}{" "}
            <button type="button" className="underline" onClick={() => void s.loadEvaluation()}>
              Retry
            </button>
          </p>
        ) : null}
        {s.evaluation.value ? <SparseSection /> : null}
        <AdaptationSection />
      </div>
    </div>
  );
}
