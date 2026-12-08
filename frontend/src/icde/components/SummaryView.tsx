/**
 * Knowledge Graph Refinement (result of Interactive Validation): Original KG vs Refined KG on the same
 * region, same node positions and one shared camera. The refined KG is the observed graph plus the
 * triples this session accepted or corrected; rejected and uncertain candidates are not part of it.
 * Counts come from the archive service's exact session accounting, never from what is drawn.
 */
import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, Scan } from "lucide-react";
import { UI } from "../copy";
import { fmtInt } from "../selectors";
import { useIcde } from "../store";
import { toggleFullscreen, useLayout } from "../layout";
import { EDGE_STYLE, SummaryGraph } from "./IcdeGraph";
import { Btn, Notice, Segmented, Spinner, TripleText } from "./ui";

type View = "original" | "comparison" | "refined";

export function SummaryView() {
  const s = useIcde();
  const expanded = useLayout((l) => l.expanded);
  const [view, setView] = useState<View>("comparison");
  const v = s.summary.value;
  const sess = v?.session ?? null;
  const local = s.session;

  // a decision changed elsewhere (undo): recount
  const rev = s.session ? `${s.session.id}:${s.session.revision}` : "";
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void s.loadSummary();
  }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s.committed) {
    return (
      <div className="p-6">
        <Notice>Retrieve the candidate triples of a region and review one of them first.</Notice>
      </div>
    );
  }
  const counts = sess
    ? { reviewed: sess.decisions, added: sess.unique_added, rejected: sess.rejected, uncertain: sess.uncertain, corrected: sess.corrected }
    : local
      ? { reviewed: local.decisions.length, added: local.overlay.added.length, rejected: local.counts.reject, uncertain: local.counts.uncertain, corrected: local.counts.correct }
      : null;
  const none = counts !== null && counts.added === 0;
  const rows = v?.rows && v.rows.tab === "added" ? v.rows : null;
  const card = (label: string, value: number | undefined, testId: string, accent?: string) => (
    <div className="min-w-[7rem] flex-1 rounded-md border border-slate-200 bg-white px-3 py-2" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
        {accent ? <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: accent }} aria-hidden /> : null}
        {label}
      </div>
      <div className="text-2xl font-semibold tabular-nums text-slate-900" data-testid={`${testId}-value`}>
        {value === undefined ? "…" : fmtInt(value)}
      </div>
    </div>
  );
  return (
    <div className={`min-h-0 flex-1 ${expanded ? "flex flex-col overflow-hidden" : "overflow-y-auto"}`} data-testid="summary-view">
      <div className={`mx-auto w-full ${expanded ? "flex min-h-0 flex-1 flex-col px-2 py-2" : "max-w-6xl space-y-4 px-4 py-5"}`}>
        {!expanded ? (
          <header className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold text-slate-900">{UI.refinementTitle}</h1>
              <p className="mt-0.5 text-[14px] text-slate-600">
                {s.dataset} · the region of your candidate triples ({s.committed.entityIds.length} entit{s.committed.entityIds.length === 1 ? "y" : "ies"}).
              </p>
            </div>
            <Btn small onClick={() => s.goToStage("refinement")} testId="summary-back">
              Back to review
            </Btn>
          </header>
        ) : null}
        {!expanded ? (
          <div className="flex flex-wrap gap-2" data-testid="summary-cards">
            {card("Reviewed", counts?.reviewed, "summary-reviewed")}
            {card("Added", counts?.added, "summary-added", EDGE_STYLE.added.color)}
            {card("Rejected", counts?.rejected, "summary-rejected", EDGE_STYLE.rejected.color)}
            {card("Uncertain", counts?.uncertain, "summary-uncertain", EDGE_STYLE.uncertain.color)}
            {card("Corrected", counts?.corrected, "summary-corrected")}
          </div>
        ) : null}
        {s.summary.state === "error" ? (
          <Notice tone="rose" live="polite">
            {/archive was updated/i.test(s.summary.error ?? "")
              ? s.summary.error
              : `The refinement could not be read: ${s.summary.error}`}{" "}
            <button type="button" className="underline" onClick={() => void s.loadSummary()}>
              Retry
            </button>
          </Notice>
        ) : null}
        {none ? (
          <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-[14px] text-slate-800" data-testid="summary-no-additions" role="status">
            <strong>{UI.noAdditions}.</strong> No candidate was accepted or corrected, so the refined KG equals the original KG.
          </p>
        ) : null}

        <section className={`flex min-h-0 flex-col rounded-md border border-slate-200 bg-white ${expanded ? "flex-1" : ""}`} aria-label="Original and refined knowledge graph" data-testid="summary-compare-panel">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-1.5">
            <Segmented
              small
              label="Graph shown"
              value={view}
              onChange={setView}
              options={[
                { value: "original", label: UI.originalKg },
                { value: "comparison", label: "Comparison" },
                { value: "refined", label: UI.refinedKg },
              ]}
              testId="summary-view-toggle"
            />
            <span className="ml-auto flex items-center gap-1.5">
              <Btn small onClick={s.requestSummaryFit} testId="summary-fit">
                <Scan className="h-4 w-4" aria-hidden /> {UI.fitGraph}
              </Btn>
              {/* in Graph Explorer the header holds the one way back; this control stays mounted so focus can return to it */}
              <span className={expanded ? "hidden" : "contents"}>
                <Btn small variant={expanded ? "primary" : "secondary"} onClick={toggleFullscreen} testId="summary-fullscreen">
                  {expanded ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
                  {expanded ? UI.backToWorkflow : UI.graphExplorer}
                </Btn>
              </span>
            </span>
          </div>
          <div className={`relative ${expanded ? "min-h-0 flex-1" : view === "comparison" ? "h-[76vh] min-h-[520px] xl:h-[52vh] xl:min-h-[320px]" : "h-[52vh] min-h-[320px]"}`}>
            <SummaryGraph
              compare="original-vs-refined"
              diffOnly={false}
              layout={view === "comparison" ? "split" : "overlay"}
              singleView={view === "original" ? "original" : "refined"}
              overlay={null}
              reveal={null}
              revealIn={{ left: false, right: false }}
              titles={{ left: UI.originalKg, right: UI.refinedKg, overlay: view === "original" ? UI.originalKg : UI.refinedKg }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 px-3 py-1.5 text-[13px] text-slate-700" data-testid="summary-legend">
            {(["observed", ...(view === "original" ? [] : ["added"])] as ("observed" | "added")[]).map((k) => (
              <span key={k} className="flex items-center gap-1.5" title={EDGE_STYLE[k].label}>
                <svg width="22" height="8" aria-hidden>
                  <line x1="1" y1="4" x2="21" y2="4" stroke={EDGE_STYLE[k].color} strokeWidth={EDGE_STYLE[k].width} strokeDasharray={EDGE_STYLE[k].dash} />
                </svg>
                {k === "observed" ? "Observed" : "Added (accepted or corrected)"}
              </span>
            ))}
            {sess?.added_outside_scope ? <span className="text-slate-500">{fmtInt(sess.added_outside_scope)} added triple(s) lie outside the drawn region and are listed below.</span> : null}
          </div>
        </section>

        {!expanded ? (
          <>
            <section className="rounded-md border border-slate-200 bg-white p-3" aria-labelledby="added-title" data-testid="summary-added-list">
              <h2 id="added-title" className="text-[15px] font-semibold text-slate-900">
                Newly added triples
              </h2>
              {s.summary.state === "loading" && !rows ? <Spinner label="Reading your refinement…" /> : null}
              {rows && rows.total === 0 ? <p className="mt-1 text-[13px] text-slate-600">{UI.noAdditions}.</p> : null}
              {rows && rows.total > 0 ? (
                <ol className="mt-2 space-y-1.5" data-testid="summary-rows">
                  {rows.items.map((r) => (
                    <li key={`${r.key}|${r.via ?? ""}`} className="rounded-md border border-slate-100 px-2.5 py-1.5" data-testid="summary-row">
                      <TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} />
                      <div className="mt-0.5 text-[12px] text-slate-600">
                        {r.via === "correction" ? "Corrected by you" : "Accepted by you"}
                        {r.replaces ? (
                          <>
                            {" "}
                            · replaces <TripleText h={r.replaces[0]} r={r.replaces[1]} t={r.replaces[2]} labels={r.replaces_labels ?? null} compact />
                          </>
                        ) : null}
                        {!r.in_scope ? " · outside this region" : ""}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : null}
              {rows && rows.total > rows.limit ? (
                <div className="mt-2 flex items-center justify-between text-[12.5px] text-slate-600">
                  <Btn small disabled={rows.offset === 0} onClick={() => void s.loadSummary({ offset: Math.max(0, rows.offset - rows.limit) })}>
                    Previous
                  </Btn>
                  <span>
                    {rows.offset + 1}–{rows.offset + rows.items.length} of {fmtInt(rows.total)}
                  </span>
                  <Btn small disabled={rows.next_offset === null} onClick={() => rows.next_offset !== null && void s.loadSummary({ offset: rows.next_offset })}>
                    Next
                  </Btn>
                </div>
              ) : null}
            </section>

            <div className="flex flex-wrap items-center gap-2" data-testid="summary-actions">
              <Btn variant="primary" onClick={() => s.openPicker(true)} testId="summary-review-another">
                {UI.reviewAnother}
              </Btn>
              <Btn onClick={() => s.openAdaptation("summary")} testId="summary-adaptation">
                {UI.inspectRefinementExperiments}
              </Btn>
              <span className="ml-auto flex items-center gap-3 text-[12.5px] text-slate-600">
                <button type="button" className="underline" disabled={!s.session} onClick={() => void s.exportComparison("json")} data-testid="summary-export-json">
                  Export JSON
                </button>
                <button type="button" className="underline" disabled={!s.session} onClick={() => void s.exportComparison("csv")} data-testid="summary-export-csv">
                  Export CSV
                </button>
              </span>
            </div>
            <p className="text-[12px] text-slate-500">Your decisions refine this session's graph only; accepted triples are not verified facts.</p>
          </>
        ) : null}
      </div>
    </div>
  );
}
