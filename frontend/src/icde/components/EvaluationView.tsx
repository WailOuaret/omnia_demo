import { useEffect, useMemo, useRef, useState } from "react";
import { archiveApi } from "../archiveApi";
import { fmtInt, fmtNum, fmtSigned, isNum, outcomeCounts, pairViews, type PairView } from "../selectors";
import { useIcde } from "../store";
import { Badge, Card, Notice, Segmented, Spinner } from "./ui";

const A0C = "#d97706";
const V1C = "#7c3aed";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => setW(Math.max(280, Math.floor(e[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function Dumbbell({ rows, metric, onFocus }: { rows: PairView[]; metric: "hits" | "recall"; onFocus: (p: PairView | null) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const val = (p: PairView, arm: "A0" | "V1") => (metric === "hits" ? (arm === "A0" ? p.A0_hits : p.V1_hits) : arm === "A0" ? p.A0_recall : p.V1_recall);
  const vals = rows.flatMap((p) => [val(p, "A0"), val(p, "V1")]).filter(isNum);
  const max = niceMax(Math.max(0, ...vals));
  const labelW = Math.min(150, w * 0.34);
  const right = 24;
  const rowH = 30;
  const H = rows.length * rowH + 34;
  const x = (v: number) => labelW + ((w - labelW - right) * v) / max;
  const ticks = Array.from({ length: 6 }, (_, i) => (max * i) / 5);
  const fmt = (v: number) => (metric === "hits" ? fmtInt(v) : `${fmtNum(v * 100, 2)}%`);
  return (
    <div ref={ref} className="w-full" data-testid="eval-chart">
      <svg width={w} height={H} role="img" aria-label={`OMNIA versus OMNIA+ ${metric === "hits" ? "Hits@200" : "Recall@200"} per dataset`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} y1={18} x2={x(t)} y2={H - 4} stroke="#e2e8f0" />
            <text x={x(t)} y={12} fontSize="11" fill="#64748b" textAnchor="middle">
              {fmt(t)}
            </text>
          </g>
        ))}
        {rows.map((p, i) => {
          const y = 30 + i * rowH;
          const a = val(p, "A0");
          const b = val(p, "V1");
          const ok = isNum(a) && isNum(b);
          const col = !ok ? "#94a3b8" : b! > a! ? "#059669" : b! < a! ? "#e11d48" : "#64748b";
          return (
            <g
              key={p.dataset}
              tabIndex={0}
              role="listitem"
              aria-label={`${p.dataset}: ${ok ? `OMNIA ${fmt(a!)}, OMNIA+ ${fmt(b!)}` : `not available (${p.status})`}`}
              onMouseEnter={() => onFocus(p)}
              onFocus={() => onFocus(p)}
              onMouseLeave={() => onFocus(null)}
              onBlur={() => onFocus(null)}
              style={{ outline: "none" }}
            >
              <rect x={0} y={y - rowH / 2} width={w} height={rowH} fill="transparent" />
              <text x={labelW - 8} y={y + 4} fontSize="12" fill="#0f172a" textAnchor="end">
                {p.dataset}
                {p.regime === "sparse" ? " ·s" : ""}
              </text>
              {ok ? (
                <>
                  <line x1={x(a!)} y1={y} x2={x(b!)} y2={y} stroke={col} strokeWidth={3} strokeLinecap="round" />
                  <circle cx={x(a!)} cy={y} r={6} fill={A0C} stroke="#fff" strokeWidth={2} />
                  <rect x={x(b!) - 6} y={y - 6} width={12} height={12} fill={V1C} stroke="#fff" strokeWidth={2} />
                </>
              ) : (
                <text x={labelW + 4} y={y + 4} fontSize="11" fill="#b91c1c">
                  not available — {p.status.replace(/_/g, " ")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function EvaluationView() {
  const s = useIcde();
  const ev = s.evaluation.value;
  const [regime, setRegime] = useState<"all" | "sparse" | "full">("all");
  const [metric, setMetric] = useState<"hits" | "recall">("hits");
  const [focus, setFocus] = useState<PairView | null>(null);
  useEffect(() => {
    if (s.evaluation.state === "idle") void s.loadEvaluation();
  }, [s]);
  const views = useMemo(() => pairViews(ev?.pairs ?? []).filter((p) => regime === "all" || p.regime === regime), [ev, regime]);
  const oc = outcomeCounts(views);
  if (s.evaluation.state === "loading" || s.evaluation.state === "idle") return <Spinner label="Reading the recorded evaluation…" />;
  if (s.evaluation.state === "error")
    return (
      <Notice tone="rose">
        {s.evaluation.error}{" "}
        <button type="button" className="underline" onClick={() => void s.loadEvaluation()}>
          retry
        </button>
      </Notice>
    );
  if (!ev) return null;
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4" data-testid="view-evaluation">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Evaluation performance (recorded)</h1>
          <p className="text-sm text-slate-600">
            Top-200 recovery of held-out facts by OMNIA and OMNIA+ on the same graph, seed, budget and pool cap. Values come from the archived runs; recomputed counts are shown next to them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented small label="Regime" value={regime} onChange={setRegime} options={[{ value: "all", label: "all" }, { value: "sparse", label: "sparse" }, { value: "full", label: "full" }]} testId="eval-regime" />
          <Segmented small label="Metric" value={metric} onChange={setMetric} options={[{ value: "hits", label: "Hits@200" }, { value: "recall", label: "Recall@200" }]} testId="eval-metric" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="eval-outcome" aria-live="polite">
        <Badge tone="slate">{oc.matched} matched dataset(s)</Badge>
        <Badge tone="emerald">{oc.improved} higher with OMNIA+</Badge>
        <Badge tone="slate">{oc.tied} tied</Badge>
        <Badge tone="rose">{oc.declined} lower with OMNIA+</Badge>
        {oc.unavailable ? <Badge tone="yellow">{oc.unavailable} missing or incompatible</Badge> : null}
        <span className="text-xs text-slate-600">One seed (42); no confidence intervals are claimed.</span>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card title="OMNIA (circle) → OMNIA+ (square)" actions={<span className="text-[11px] text-slate-500">green: higher · red: lower · ·s = sparse</span>}>
          <Dumbbell rows={views} metric={metric} onFocus={setFocus} />
          <div className="mt-2 min-h-[44px] rounded-lg bg-slate-50 p-2 text-xs text-slate-700" aria-live="polite" data-testid="eval-tooltip">
            {focus ? (
              focus.direction === "unavailable" ? (
                `${focus.dataset}: ${focus.status.replace(/_/g, " ")}`
              ) : (
                <>
                  <strong>{focus.dataset}</strong> ({focus.dataset_version}) · OMNIA {fmtInt(focus.A0_hits)} → OMNIA+ {fmtInt(focus.V1_hits)} hits of {fmtInt(focus.eligible)} eligible held-out facts ({fmtSigned(focus.deltaHits, 0)}); recall{" "}
                  {fmtNum((focus.A0_recall ?? 0) * 100, 2)}% → {fmtNum((focus.V1_recall ?? 0) * 100, 2)}% · runs {focus.A0_run} / {focus.V1_run}
                </>
              )
            ) : (
              "Hover, tap or tab to a dataset for exact values."
            )}
          </div>
        </Card>
        <Card title="Definitions and sources">
          <ul className="space-y-1 text-xs text-slate-700">
            <li>Hits@200 = {ev.definitions.hits_at_B}.</li>
            <li>Recall@200 = {ev.definitions.recall_at_B}.</li>
            <li>{ev.definitions.note}.</li>
            <li>Pairs are compared only when dataset version, seed, B, P and the eligible denominator match; otherwise the row says why.</li>
            <li>A zero is a recorded zero (e.g. FB15K-237 OMNIA+); a missing value is never drawn as zero.</li>
          </ul>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <a className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50" href={archiveApi.evaluationCsvUrl()} download data-testid="eval-csv">
              Download all pairs (CSV)
            </a>
            {regime !== "all" ? (
              <a className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50" href={archiveApi.evaluationCsvUrl(regime)} download>
                Download {regime} pairs (CSV)
              </a>
            ) : null}
          </div>
        </Card>
      </div>
      <Card title="All archived arms per dataset">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs" data-testid="eval-table">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-1 font-medium">Dataset</th>
                <th className="font-medium">eligible</th>
                <th className="font-medium">OMNIA (A0)</th>
                <th className="font-medium">OMNIA+ (V1)</th>
                <th className="font-medium">Δ V1 vs A0</th>
                <th className="font-medium">Rules only (comparator: V1)</th>
                <th className="font-medium">S7 adaptive (comparator: V1)</th>
              </tr>
            </thead>
            <tbody>
              {views.map((p) => {
                const arms = ev.arms[p.dataset] ?? {};
                const cell = (k: string) => {
                  const a = arms[k];
                  if (!a || a.status !== "PRESENT") return <Badge tone="rose">missing</Badge>;
                  const mism = isNum(a.hits_recorded) && isNum(a.hits_recomputed) && a.hits_recorded !== a.hits_recomputed;
                  return (
                    <span className="tabular-nums" title={`recorded ${a.hits_recorded}, recomputed ${a.hits_recomputed}`}>
                      {fmtInt(a.hits_recorded)}
                      {mism ? <Badge tone="yellow">recomputed {a.hits_recomputed}</Badge> : null}
                    </span>
                  );
                };
                const v1 = arms.V1_matched?.hits_recorded;
                const lower = (k: string) => isNum(arms[k]?.hits_recorded) && isNum(v1) && arms[k]!.hits_recorded! < v1!;
                return (
                  <tr key={p.dataset} className="border-t border-slate-100">
                    <td className="py-1">
                      {p.dataset} {p.regime === "sparse" ? <Badge tone="orange">sparse</Badge> : null}
                    </td>
                    <td className="tabular-nums">{fmtInt(p.eligible)}</td>
                    <td>{cell("A0_cluster")}</td>
                    <td>{cell("V1_matched")}</td>
                    <td className={p.direction === "declined" ? "text-rose-700" : p.direction === "improved" ? "text-emerald-700" : ""}>
                      {p.deltaHits === null ? "—" : fmtSigned(p.deltaHits, 0)} {p.direction === "declined" ? <Badge tone="rose">lower than OMNIA</Badge> : null}
                    </td>
                    <td>
                      {cell("RULE_only")} {lower("RULE_only") ? <Badge tone="slate">lower than OMNIA+</Badge> : arms.RULE_only?.status === "PRESENT" && isNum(v1) && (arms.RULE_only?.hits_recorded ?? 0) > v1 ? <Badge tone="yellow">higher than OMNIA+</Badge> : null}
                    </td>
                    <td>
                      {cell("S7_adaptive")} {lower("S7_adaptive") ? <Badge tone="slate">lower than OMNIA+</Badge> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Rules-only above OMNIA+ (e.g. CoDEx-M, CoDEx-S) is shown as recorded. S7 is a separate adaptive track; its feedback numbers are under Graph Refinement → S7 track, and it is not TransE adaptation.
        </p>
      </Card>
    </div>
  );
}
