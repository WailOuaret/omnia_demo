/**
 * Completion summary (end of Interactive Validation): original vs refined knowledge graph.
 *
 * Read-only. Every count comes from the archive service's exact set accounting over the confirmed region
 * (POST …/comparison-summary), never from what is drawn: the panes draw a bounded number of proposals and
 * say so. A missing method population is shown as “not available”, never as 0. Nothing here evaluates
 * accuracy; the benchmark evaluation is a separate page.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { archiveApi } from "../archiveApi";
import type { ComparisonRow, ComparisonSummary, ComparisonTab, OverlayResponse } from "../archiveTypes";
import { OVERLAY_K_OPTIONS } from "../graphConfig";
import { countText, display, fmtInt, fmtNum, type EdgeKind } from "../selectors";
import { useIcde } from "../store";
import { toggleFullscreen, useLayout } from "../layout";
import { EDGE_STYLE, SummaryGraph, useObservedSelection, type SummaryCompare } from "./IcdeGraph";
import { GuideBar } from "./GuideBar";
import { POLICY_TEXT } from "./ScopePanel";
import { Badge, Btn, Notice, Segmented, Spinner, TripleText } from "./ui";

const TABS: { key: ComparisonTab; label: string }[] = [
  { key: "added", label: "New relationships" },
  { key: "omnia_plus_only", label: "OMNIA+ only" },
  { key: "omnia_only", label: "OMNIA only" },
  { key: "both", label: "Both methods" },
  { key: "decisions", label: "Review decisions" },
];

const COLORS = { both: EDGE_STYLE.both.color, omnia: EDGE_STYLE.omnia.color, omniaPlus: EDGE_STYLE.omniaPlus.color, added: EDGE_STYLE.added.color };

const MEMBERSHIP_PLAIN: Record<string, string> = {
  both: "Both methods",
  omnia: "Only OMNIA",
  omniaPlus: "Only OMNIA+",
  outside: "Not in this region's lists",
};

type Plan = { compare: SummaryCompare; kind: EdgeKind; left: boolean; right: boolean };

/** Where a selected row is drawn: additions in the refined pane; proposals in the pane of each method that has them. */
export function revealPlan(row: ComparisonRow, tab: ComparisonTab): Plan {
  if (tab === "added" || row.via) return { compare: "original-vs-refined", kind: "added", left: false, right: true };
  const d = row.review?.decision;
  if (tab === "decisions" && (d === "accept" || d === "correct") && !row.replaces) return { compare: "original-vs-refined", kind: "added", left: false, right: true };
  const m = row.membership;
  const kind: EdgeKind = tab === "decisions" && d === "reject" ? "rejected" : tab === "decisions" && d === "uncertain" ? "uncertain" : m === "both" ? "both" : m === "omnia" ? "omnia" : m === "omniaPlus" ? "omniaPlus" : "outside";
  return { compare: "omnia-vs-plus", kind, left: m === "both" || m === "omnia" || m === "outside" || m === null, right: m === "both" || m === "omniaPlus" || m === "outside" || m === null };
}

function tabCount(v: ComparisonSummary | null, t: ComparisonTab): number | null {
  if (!v) return null;
  if (t === "added") return v.session ? v.session.unique_added : null;
  if (t === "decisions") return v.session ? v.session.decisions : null;
  return v.sets[t];
}

export function SummaryView() {
  const s = useIcde();
  const expanded = useLayout((l) => l.expanded);
  const sum = s.summary;
  const v = sum.value;
  const shown = useObservedSelection();
  const [k, setK] = useState<number>(10);
  const [ov, setOv] = useState<{ state: "idle" | "loading" | "ready" | "error"; value: OverlayResponse | null; error: string | null }>({ state: "idle", value: null, error: null });
  const [q, setQ] = useState(s.summaryQuery.q);
  const [chartTable, setChartTable] = useState(false);
  const committed = s.committed;
  const scopeKey = committed ? JSON.stringify([s.dataset, committed.entityIds, committed.policy, committed.candidateRelationIds, committed.population]) : "";

  // the panes' own compare overlay (the method switch and list filters of the workspace never change them)
  useEffect(() => {
    if (!committed) return;
    const ctl = new AbortController();
    setOv((o) => ({ ...o, state: "loading", error: null }));
    archiveApi
      .overlay(committed, s.dataset, "compare", k, {}, ctl.signal)
      .then((r) => {
        if (s.archiveId && r.archive_id !== s.archiveId) throw new Error("The archive answered for a different archive version; discarded.");
        setOv({ state: "ready", value: r, error: null });
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setOv({ state: "error", value: null, error: e instanceof Error ? e.message : String(e) });
      });
    return () => ctl.abort();
  }, [scopeKey, k]); // eslint-disable-line react-hooks/exhaustive-deps

  // a decision changed elsewhere (another panel, undo): recount
  const rev = s.session ? `${s.session.id}:${s.session.revision}` : "";
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void s.loadSummary();
  }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // The panes colour each drawn proposal by the SAME set definition as the counts: with stored candidates a
  // triple is "both" when both methods stored it (not only when it is in both top-ranked lists).
  const paneOverlay = useMemo(() => {
    const o = ov.value;
    if (!o || committed?.population !== "stored_pool") return o;
    return {
      ...o,
      rows: o.rows.map((r) => {
        const a = r.arms.A0 !== null;
        const b = r.arms.V1 !== null;
        return { ...r, membership: a && b ? ("both" as const) : a ? ("omnia" as const) : b ? ("omniaPlus" as const) : r.membership };
      }),
    };
  }, [ov.value, committed?.population]);
  const plan = s.summaryReveal ? revealPlan(s.summaryReveal, s.summaryQuery.tab) : null;
  const reveal = useMemo(
    () => (s.summaryReveal && plan ? { h: s.summaryReveal.head, r: s.summaryReveal.relation, t: s.summaryReveal.tail, kind: plan.kind, labels: s.summaryReveal.labels } : null),
    [s.summaryReveal, plan?.kind], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pick = (row: ComparisonRow) => {
    const p = revealPlan(row, s.summaryQuery.tab);
    if (p.compare !== s.summaryCompare) s.setSummaryView({ summaryCompare: p.compare });
    s.revealRow(row);
    s.requestSummaryFit();
  };

  if (!committed) {
    return (
      <div className="p-4">
        <Notice>Confirm a graph region with Explore candidate triples first; the summary compares that region.</Notice>
      </div>
    );
  }
  const compare = s.summaryCompare;
  const drawn = ov.value?.per_arm;
  const drawText = drawn
    ? `Drawing OMNIA ${drawn.A0?.drawn ?? 0} of ${countText(v?.methods.A0.total ?? null)} · OMNIA+ ${drawn.V1?.drawn ?? 0} of ${countText(v?.methods.V1.total ?? null)} proposals, highest recorded ranks first (lists and counts cover all of them)`
    : null;
  const titles =
    compare === "original-vs-refined"
      ? { left: "Original graph", right: "Your refined graph", overlay: "Original + your additions" }
      : { left: "OMNIA proposals", right: "OMNIA+ proposals", overlay: "OMNIA and OMNIA+ proposals" };

  return (
    <div className={`min-h-0 flex-1 bg-slate-50 ${expanded ? "flex flex-col overflow-hidden" : "block overflow-auto pb-2"}`} data-testid="summary-view">
      <GuideBar />
      {!expanded ? (
        <header className="border-b border-slate-200 bg-white px-4 py-3">
          <h2 className="text-xl font-semibold text-slate-900">Your graph completion</h2>
          <p className="text-[14px] text-slate-600">Compare the original graph with recorded proposals and your reviewed additions.</p>
          <p className="mt-1 text-[13px] text-slate-700" data-testid="summary-meta">
            {s.dataset} · {POLICY_TEXT[committed.policy]} ({committed.entityIds.length} entit{committed.entityIds.length === 1 ? "y" : "ies"}) · {v?.population_text ?? (committed.population === "global_topB" ? "Top-ranked candidates" : "Stored candidates")}
          </p>
        </header>
      ) : null}

      {!expanded ? <SummaryCards v={v} observedEdges={shown.edges.length} loading={sum.state === "loading"} /> : null}
      {sum.state === "error" ? (
        <div className="px-4">
          <Notice tone="rose" live="polite">
            The summary could not be read: {sum.error}{" "}
            <button type="button" className="underline" onClick={() => void s.loadSummary()}>
              retry
            </button>
          </Notice>
        </div>
      ) : null}
      {v && !v.counts_exact ? (
        <div className="px-4">
          <Notice tone="yellow" testId="summary-missing">
            {v.population_missing_reason ?? "A method's recorded population is missing for this dataset."} Its counts are shown as “not available”, not as zero.
          </Notice>
        </div>
      ) : null}

      {/* graph comparison */}
      <section className={`flex min-h-0 flex-col border-y border-slate-200 bg-white ${expanded ? "flex-1" : "mx-4 mt-3 rounded-xl border"}`} aria-label="Graph comparison" data-testid="summary-compare-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-2 py-1.5">
          <Segmented
            small
            label="Comparison"
            value={compare}
            onChange={(c) => {
              s.setSummaryView({ summaryCompare: c });
              s.revealRow(null);
            }}
            options={[
              { value: "original-vs-refined", label: "Original vs your refined graph" },
              { value: "omnia-vs-plus", label: "Compare OMNIA / OMNIA+" },
            ]}
            testId="summary-compare"
          />
          <label className="flex items-center gap-1 text-[12.5px] text-slate-700" title="Dims the shared context and highlights only what differs; counts do not change">
            <input type="checkbox" checked={s.summaryDiffOnly} onChange={(e) => s.setSummaryView({ summaryDiffOnly: e.target.checked })} data-testid="summary-diff" /> Show only differences
          </label>
          <Segmented
            small
            label="Layout"
            value={s.summaryLayout}
            onChange={(l) => s.setSummaryView({ summaryLayout: l })}
            options={[
              { value: "split", label: "Side by side" },
              { value: "overlay", label: "Overlay" },
            ]}
            testId="summary-layout"
          />
          <label className="flex items-center gap-1 text-[12px] text-slate-600">
            draw
            <select value={k} onChange={(e) => setK(Number(e.target.value))} className="rounded border border-slate-300 px-1 py-0.5 text-[12px]" aria-label="Recorded proposals drawn per method" data-testid="summary-k">
              {OVERLAY_K_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "none" : `first ${n}`}
                </option>
              ))}
            </select>
          </label>
          <span className="ml-auto flex items-center gap-1">
            <Btn small onClick={s.requestSummaryFit} testId="summary-fit" title="Fit the comparison to the drawn graph">
              Fit
            </Btn>
            <Btn small variant={expanded ? "primary" : "secondary"} pressed={expanded} onClick={toggleFullscreen} testId="summary-fullscreen" title={expanded ? "Back to Workflow (Esc)" : "Open Graph Explorer for the comparison"}>
              {expanded ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
              {expanded ? "Back to Workflow" : "Graph Explorer"}
            </Btn>
          </span>
        </div>
        <DiffText v={v} compare={compare} />
        <div className={`relative ${expanded ? "min-h-0 flex-1" : "h-[52vh] min-h-[320px]"}`}>
          <SummaryGraph
            compare={compare}
            diffOnly={s.summaryDiffOnly}
            layout={s.summaryLayout}
            overlay={paneOverlay}
            reveal={reveal}
            revealIn={{ left: plan?.left ?? false, right: plan?.right ?? false }}
            titles={titles}
          />
          {ov.state === "loading" ? (
            <div className="pointer-events-none absolute right-2 top-2">
              <Spinner label="Reading recorded proposals…" />
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-2 py-1 text-[12px] text-slate-600">
          <span data-testid="summary-draw-text">{ov.state === "error" ? <span className="text-rose-700">Proposals could not be drawn: {ov.error}</span> : drawText}</span>
          <SummaryLegend compare={compare} />
        </div>
        {s.summaryReveal ? <RowDetail row={s.summaryReveal} onClose={() => s.revealRow(null)} /> : null}
      </section>

      {!expanded ? (
        <>
          <section className="mx-4 mt-3 rounded-xl border border-slate-200 bg-white p-3" aria-labelledby="summary-chart-title" data-testid="summary-chart-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="summary-chart-title" className="text-[15px] font-semibold text-slate-900">
                Proposals in this region
              </h3>
              <button type="button" className="text-[12.5px] text-blue-700 underline" onClick={() => setChartTable((x) => !x)} data-testid="summary-chart-toggle" aria-pressed={chartTable}>
                {chartTable ? "Show chart" : "Show as table"}
              </button>
            </div>
            {v ? chartTable ? <ChartTable v={v} /> : <ProposalChart v={v} /> : sum.state === "loading" ? <Spinner label="Counting recorded proposals…" /> : null}
            {v ? <ReviewRow v={v} /> : null}
            <p className="mt-2 text-[12px] text-slate-500">Counts of recorded proposals for this region, not accuracy: whether a proposal is true is measured separately on the benchmark (Evaluation).</p>
          </section>

          <ChangesList pick={pick} q={q} setQ={setQ} />

          <section className="mx-4 my-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="summary-actions">
            <Btn variant="primary" onClick={() => s.setStage("generation")} testId="summary-explore-another" title="Your review session is kept">
              Explore another region
            </Btn>
            <Btn onClick={() => s.setStage("refinement")} testId="summary-back-review">
              Back to review
            </Btn>
            <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />
            <Btn small disabled={!s.session} onClick={() => void s.exportComparison("json")} testId="summary-export-json" title="Regional diff of this session (not a completed benchmark)">
              Export JSON
            </Btn>
            <Btn small disabled={!s.session} onClick={() => void s.exportComparison("csv")} testId="summary-export-csv" title="Regional diff of this session (not a completed benchmark)">
              Export CSV
            </Btn>
            <span className="text-[12px] text-slate-500">Regional diff with the region fingerprint{v ? ` ${v.fingerprint.slice(0, 8)}` : ""} and archive id. Not a completed benchmark.</span>
            <span className="ml-auto flex gap-3 text-[12.5px]">
              <button type="button" className="text-blue-700 underline" onClick={() => s.setPage("evaluation")} data-testid="summary-evaluation">
                See benchmark evaluation
              </button>
              {s.dataset === "CoDEx-M" ? (
                <button
                  type="button"
                  className="text-blue-700 underline"
                  onClick={() => {
                    s.setStage("refinement");
                    s.setTray("adaptation");
                  }}
                  data-testid="summary-adaptation"
                >
                  Explore recorded feedback experiments
                </button>
              ) : null}
            </span>
          </section>
        </>
      ) : null}
    </div>
  );
}

function SummaryCards({ v, observedEdges, loading }: { v: ComparisonSummary | null; observedEdges: number; loading: boolean }) {
  const sess = v?.session ?? null;
  const card = (testId: string, title: string, value: string, sub: string, tip: string, accent?: string) => (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2" title={tip} data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[13px] text-slate-600">
        {accent ? <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: accent }} aria-hidden /> : null}
        {title}
      </div>
      <div className="text-2xl font-semibold tabular-nums text-slate-900" data-testid={`${testId}-value`}>
        {loading && !v ? "…" : value}
      </div>
      <div className="text-[12px] text-slate-500">{sub}</div>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2 px-4 pt-3 lg:grid-cols-4" data-testid="summary-cards">
      {card("summary-card-observed", "Original observed facts", fmtInt(observedEdges), "Observed triples in this view", "Observed relationships drawn in the current graph view (not a total for the whole region).")}
      {card("summary-card-omnia", "OMNIA proposals", countText(v?.methods.A0.total ?? null), v ? `${countText(v.sets.omnia_only)} only OMNIA` : "—", "Unique recorded OMNIA candidates in this region and candidate population.", COLORS.omnia)}
      {card("summary-card-plus", "OMNIA+ proposals", countText(v?.methods.V1.total ?? null), v ? `${countText(v.sets.omnia_plus_only)} only OMNIA+ · ${countText(v.sets.both)} in both` : "—", "Unique recorded OMNIA+ candidates in this region and candidate population.", COLORS.omniaPlus)}
      {card(
        "summary-card-added",
        "Your added relationships",
        sess ? fmtInt(sess.unique_added) : "not reviewed",
        sess ? (sess.added_outside_scope ? `${sess.added_in_scope} in this region · ${sess.added_outside_scope} outside` : `${sess.decisions} review decision${sess.decisions === 1 ? "" : "s"}`) : "No review session yet",
        "Unique relationships your final decisions add (accepted, or confirmed corrections not already in the graph). This session only; not verified facts.",
        COLORS.added,
      )}
    </div>
  );
}

function DiffText({ v, compare }: { v: ComparisonSummary | null; compare: SummaryCompare }) {
  if (!v) return null;
  const sess = v.session;
  return (
    <p className="px-3 py-1 text-[13px] text-slate-700" data-testid="summary-diff-text">
      {compare === "original-vs-refined"
        ? sess
          ? sess.unique_added
            ? `Your refined graph adds ${fmtInt(sess.unique_added)} relationship${sess.unique_added === 1 ? "" : "s"} to the original graph${sess.added_outside_scope ? ` (${sess.added_outside_scope} outside this region)` : ""}. Rejected proposals remove nothing from the original graph.`
            : "Your refined graph is still identical to the original graph: no proposal has been accepted or corrected yet."
          : "No review session: the refined graph equals the original graph."
        : v.counts_exact
          ? `OMNIA proposes ${fmtInt(v.methods.A0.total)}, OMNIA+ ${fmtInt(v.methods.V1.total)}; ${fmtInt(v.sets.both)} are shared, ${fmtInt(v.sets.omnia_only)} only OMNIA, ${fmtInt(v.sets.omnia_plus_only)} only OMNIA+ (${fmtInt(v.sets.union)} distinct).`
          : "One method's recorded population is not available, so the shared and method-only counts are not computed."}
    </p>
  );
}

function SummaryLegend({ compare }: { compare: SummaryCompare }) {
  const items: EdgeKind[] = compare === "original-vs-refined" ? ["observed", "added"] : ["observed", "both", "omnia", "omniaPlus"];
  const name: Partial<Record<EdgeKind, string>> = { observed: "Original", added: "Your additions", both: "Both methods", omnia: "Only OMNIA", omniaPlus: "Only OMNIA+" };
  return (
    <span className="flex flex-wrap items-center gap-3" data-testid="summary-legend">
      {items.map((k) => (
        <span key={k} className="flex items-center gap-1" title={EDGE_STYLE[k].label}>
          <svg width="22" height="8" aria-hidden>
            <line x1="1" y1="4" x2="21" y2="4" stroke={EDGE_STYLE[k].color} strokeWidth={EDGE_STYLE[k].width} strokeDasharray={EDGE_STYLE[k].dash} />
          </svg>
          {name[k]}
        </span>
      ))}
    </span>
  );
}

/** Stacked horizontal bars, same scale for both methods: shared proposals + this method's exclusive proposals. */
function ProposalChart({ v }: { v: ComparisonSummary }) {
  const rows = [
    { key: "A0", name: "OMNIA", total: v.methods.A0.total, excl: v.sets.omnia_only, exclName: "only OMNIA", exclColor: COLORS.omnia, avail: v.population_available.A0 },
    { key: "V1", name: "OMNIA+", total: v.methods.V1.total, excl: v.sets.omnia_plus_only, exclName: "only OMNIA+", exclColor: COLORS.omniaPlus, avail: v.population_available.V1 },
  ];
  const max = Math.max(1, ...rows.map((r) => r.total ?? 0));
  const W = 560;
  const LABEL = 72;
  const plotW = W - LABEL - 64;
  const H = 30;
  const x = (n: number) => (n / max) * plotW;
  const aria = rows.map((r) => (r.total === null ? `${r.name}: not available` : `${r.name}: ${r.total} proposals, ${v.sets.both ?? "?"} shared, ${r.excl ?? "?"} ${r.exclName}`)).join("; ");
  return (
    <div className="mt-2" data-testid="summary-chart">
      <svg viewBox={`0 0 ${W} ${rows.length * (H + 12) + 4}`} className="w-full max-w-[640px]" role="img" aria-label={`Proposals in this region. ${aria}`}>
        {rows.map((r, i) => {
          const y = i * (H + 12) + 2;
          if (r.total === null || v.sets.both === null || r.excl === null) {
            return (
              <g key={r.key}>
                <text x={0} y={y + H / 2 + 5} fontSize={13} fill="#0f172a">
                  {r.name}
                </text>
                <text x={LABEL} y={y + H / 2 + 5} fontSize={12.5} fill="#64748b" data-testid={`chart-missing-${r.key}`}>
                  not available{r.avail ? "" : " (recorded population missing)"}
                </text>
              </g>
            );
          }
          const shared = v.sets.both;
          const gap = shared > 0 && r.excl > 0 ? 2 : 0;
          return (
            <g key={r.key} data-testid={`chart-row-${r.key}`}>
              <text x={0} y={y + H / 2 + 5} fontSize={13} fill="#0f172a">
                {r.name}
              </text>
              <line x1={LABEL} x2={LABEL} y1={y} y2={y + H} stroke="#cbd5e1" />
              {shared > 0 ? (
                <rect x={LABEL} y={y + 4} width={Math.max(1, x(shared) - gap / 2)} height={H - 8} rx={3} fill={COLORS.both}>
                  <title>{`${r.name}: ${shared} shared with the other method`}</title>
                </rect>
              ) : null}
              {r.excl > 0 ? (
                <rect x={LABEL + x(shared) + gap / 2} y={y + 4} width={Math.max(1, x(r.excl) - gap / 2)} height={H - 8} rx={3} fill={r.exclColor}>
                  <title>{`${r.name}: ${r.excl} ${r.exclName}`}</title>
                </rect>
              ) : null}
              <text x={LABEL + x(r.total) + 6} y={y + H / 2 + 5} fontSize={12.5} fill="#0f172a" className="tabular-nums">
                {fmtInt(r.total)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-3 text-[12px] text-slate-700" data-testid="summary-chart-legend">
        {[
          ["shared (both methods)", COLORS.both, v.sets.both],
          ["only OMNIA", COLORS.omnia, v.sets.omnia_only],
          ["only OMNIA+", COLORS.omniaPlus, v.sets.omnia_plus_only],
        ].map(([n, c, val]) => (
          <span key={String(n)} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: String(c) }} aria-hidden />
            {String(n)}: <strong className="tabular-nums">{countText(val as number | null)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

function ChartTable({ v }: { v: ComparisonSummary }) {
  return (
    <table className="mt-2 w-full max-w-[640px] text-left text-[13px]" data-testid="summary-chart-table">
      <thead className="text-slate-600">
        <tr>
          <th className="py-1 font-medium">Method</th>
          <th className="py-1 text-right font-medium">Proposals</th>
          <th className="py-1 text-right font-medium">Shared</th>
          <th className="py-1 text-right font-medium">Only this method</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        <tr className="border-t border-slate-100">
          <td className="py-1">OMNIA</td>
          <td className="py-1 text-right">{countText(v.methods.A0.total)}</td>
          <td className="py-1 text-right">{countText(v.sets.both)}</td>
          <td className="py-1 text-right">{countText(v.sets.omnia_only)}</td>
        </tr>
        <tr className="border-t border-slate-100">
          <td className="py-1">OMNIA+</td>
          <td className="py-1 text-right">{countText(v.methods.V1.total)}</td>
          <td className="py-1 text-right">{countText(v.sets.both)}</td>
          <td className="py-1 text-right">{countText(v.sets.omnia_plus_only)}</td>
        </tr>
        <tr className="border-t border-slate-100 text-slate-600">
          <td className="py-1">Distinct (union)</td>
          <td className="py-1 text-right">{countText(v.sets.union)}</td>
          <td />
          <td />
        </tr>
      </tbody>
    </table>
  );
}

/** “Your review”: decisions (reviewed candidates) kept apart from unique added relationships. */
function ReviewRow({ v }: { v: ComparisonSummary }) {
  const x = v.session;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-800" data-testid="summary-review-row">
      <div className="font-semibold">Your review</div>
      {x ? (
        <>
          <p>
            Decisions: {x.accepted} accepted · {x.corrected} corrected · {x.rejected} rejected · {x.uncertain} uncertain
          </p>
          <p>
            <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: COLORS.added }} aria-hidden />
            Unique relationships added: <strong className="tabular-nums" data-testid="summary-unique-added">{x.unique_added}</strong>
            {x.added_outside_scope ? ` (${x.added_in_scope} in this region, ${x.added_outside_scope} outside it)` : ""}
            {x.duplicates_merged ? ` · ${x.duplicates_merged} duplicate${x.duplicates_merged === 1 ? "" : "s"} merged` : ""}
            {x.corrections_already_observed ? ` · ${x.corrections_already_observed} correction${x.corrections_already_observed === 1 ? "" : "s"} already in the original graph (nothing added)` : ""}
          </p>
          {x.unique_added ? (
            <p className="text-[12px] text-slate-600">
              Of these, proposed by both methods {x.proposed_by_added.both} · only OMNIA {x.proposed_by_added.omnia_only} · only OMNIA+ {x.proposed_by_added.omnia_plus_only} · by neither in this region {x.proposed_by_added.neither}.
            </p>
          ) : null}
        </>
      ) : (
        <p>No review decisions yet. Accept, reject, mark uncertain or correct candidates in Interactive Validation.</p>
      )}
    </div>
  );
}

function ChangesList({ pick, q, setQ }: { pick: (r: ComparisonRow) => void; q: string; setQ: (q: string) => void }) {
  const s = useIcde();
  const v = s.summary.value;
  const rows = v?.rows;
  const tab = s.summaryQuery.tab;
  useEffect(() => {
    if (q === s.summaryQuery.q) return;
    const t = window.setTimeout(() => void s.loadSummary({ q, offset: 0 }), 300);
    return () => window.clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="mx-4 mt-3 rounded-xl border border-slate-200 bg-white p-3" aria-labelledby="changes-title" data-testid="summary-changes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="changes-title" className="text-[15px] font-semibold text-slate-900">
          Changes
        </h3>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search names or ids" aria-label="Search the changes list" className="w-48 rounded border border-slate-300 px-2 py-1 text-[13px]" data-testid="summary-search" />
      </div>
      <div role="tablist" aria-label="Change lists" className="mt-2 flex flex-wrap gap-1">
        {TABS.map((t) => {
          const n = tabCount(v, t.key);
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              data-testid={`summary-tab-${t.key}`}
              onClick={() => {
                s.revealRow(null);
                void s.loadSummary({ tab: t.key, offset: 0 });
              }}
              className={`rounded-md px-2.5 py-1 text-[13px] font-medium ${tab === t.key ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            >
              {t.label} <span className="tabular-nums opacity-80">({n === null ? "—" : fmtInt(n)})</span>
            </button>
          );
        })}
      </div>
      {s.summary.state === "loading" ? <Spinner label="Reading the list…" /> : null}
      {rows?.missing_reason ? (
        <Notice tone="yellow" testId="summary-rows-missing">
          {rows.missing_reason}
        </Notice>
      ) : null}
      {rows && !rows.missing_reason && rows.total === 0 ? (
        <p className="mt-2 text-[13px] text-slate-600" data-testid="summary-rows-empty">
          {tab === "added" || tab === "decisions"
            ? v?.session
              ? "Nothing here yet: no decision in this session adds a relationship."
              : "No review session yet."
            : s.summaryQuery.q
              ? "No row matches this search."
              : "No recorded proposal in this group for this region (a genuine zero)."}
        </p>
      ) : null}
      <ol className="mt-2 space-y-1" aria-label="Change rows" data-testid="summary-rows">
        {(rows?.items ?? []).map((r) => {
          const active = s.summaryReveal?.key === r.key;
          return (
            <li key={`${r.key}|${r.via ?? ""}`}>
              <button
                type="button"
                onClick={() => pick(r)}
                aria-pressed={active}
                data-testid="summary-row"
                data-key={r.key}
                className={`w-full rounded-lg border px-2.5 py-1.5 text-left ${active ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
              >
                <TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} />
                <div className="mt-1 flex flex-wrap items-center gap-1 text-[12px] text-slate-600">
                  {r.via === "accept" ? <Badge tone="emerald">accepted</Badge> : null}
                  {r.via === "correction" ? <Badge tone="emerald">corrected</Badge> : null}
                  {tab === "decisions" && r.review ? <Badge tone="purple">{r.review.decision}</Badge> : null}
                  {r.membership ? <Badge tone="slate">{MEMBERSHIP_PLAIN[r.membership] ?? r.membership}</Badge> : <Badge tone="yellow">membership not available</Badge>}
                  {!r.in_scope ? <Badge tone="yellow">outside this region</Badge> : null}
                  {r.ranks.A0 !== null || r.ranks.V1 !== null ? (
                    <span>
                      rank OMNIA {r.ranks.A0 ?? "—"} · OMNIA+ {r.ranks.V1 ?? "—"}
                    </span>
                  ) : null}
                </div>
                {r.replaces ? (
                  <div className="mt-0.5 text-[12px] text-slate-600" data-testid="summary-replaces">
                    replaces the proposal{" "}
                    <TripleText h={r.replaces[0]} r={r.replaces[1]} t={r.replaces[2]} labels={r.replaces_labels ?? null} compact />
                  </div>
                ) : null}
                {tab === "decisions" && r.review?.corrected ? (
                  <div className="mt-0.5 text-[12px] text-slate-600">
                    corrected to <TripleText h={r.review.corrected[0]} r={r.review.corrected[1]} t={r.review.corrected[2]} labels={r.corrected_labels ?? null} compact />
                  </div>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
      {rows && rows.total > rows.limit ? (
        <div className="mt-2 flex items-center justify-between text-[12.5px] text-slate-600">
          <Btn small disabled={rows.offset === 0} onClick={() => void s.loadSummary({ offset: Math.max(0, rows.offset - rows.limit) })} testId="summary-prev">
            Previous
          </Btn>
          <span data-testid="summary-page">
            {rows.offset + 1}–{rows.offset + rows.items.length} of {fmtInt(rows.total)}
          </span>
          <Btn small disabled={rows.next_offset === null} onClick={() => rows.next_offset !== null && void s.loadSummary({ offset: rows.next_offset })} testId="summary-next">
            Next
          </Btn>
        </div>
      ) : null}
    </section>
  );
}

/** Why the selected row is here: recorded ranks, recorded scores (or their absence) and the review note. */
function RowDetail({ row, onClose }: { row: ComparisonRow; onClose: () => void }) {
  const s = useIcde();
  return (
    <div className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-[13px]" data-testid="summary-row-detail">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} />
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            {row.head} · {row.relation} · {row.tail}
          </div>
        </div>
        <button type="button" aria-label="Close row details" className="text-slate-500" onClick={onClose}>
          ✕
        </button>
      </div>
      <ul className="mt-1 grid gap-x-4 gap-y-0.5 text-[12.5px] text-slate-700 sm:grid-cols-2">
        <li>Recorded rank: OMNIA {row.ranks.A0 ?? "not in its list"} · OMNIA+ {row.ranks.V1 ?? "not in its list"}</li>
        <li>{row.structural_recorded ? `Recorded TransE distance ${fmtNum(row.structural_distance, 4)} (lower = more plausible)` : "No recorded structural score"}</li>
        <li>{row.semantic_recorded ? `Recorded semantic verdict: ${row.semantic_verdict ?? "no valid verdict"}` : "No recorded semantic verdict"}</li>
        <li>
          {row.review ? `Your decision: ${row.review.decision}${row.review.note ? ` — “${row.review.note}”` : ""}` : row.via === "correction" ? "Added by your confirmed correction" : "Not reviewed in this session"}
        </li>
      </ul>
      <div className="mt-1 flex flex-wrap gap-2">
        {row.membership && row.membership !== "outside" ? (
          <Btn
            small
            onClick={() => {
              s.setStage("generation");
              void s.selectCandidate(row.key, "session");
            }}
            testId="summary-show-evidence"
          >
            Why was it proposed?
          </Btn>
        ) : null}
        <span className="self-center text-[11.5px] text-slate-500">{display(row.relation, row.labels.relation)}: a proposal or a session decision, not a verified fact.</span>
      </div>
    </div>
  );
}
