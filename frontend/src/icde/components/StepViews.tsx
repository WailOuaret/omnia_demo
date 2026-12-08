/**
 * Structural Filtering and Semantic Validation panels for the selected candidate triple.
 * Each assessment is read only when the attendee asks for it. A missing record is reported as
 * unavailable (never as a rejection) and is passed only by an explicit choice. The filtering decision was
 * not recorded by the campaign, so none is shown or inferred.
 */
import { useEffect, useState } from "react";
import { archiveApi, isAbort } from "../archiveApi";
import { parseKey, type CandidateDetail } from "../archiveTypes";
import { NEXT_LABEL, UI, VERDICT_LABEL } from "../copy";
import { fmtInt, fmtNum } from "../selectors";
import { useIcde } from "../store";
import { promptIdentifierNote, semanticView, structuralView } from "../visibility";
import { SelectedTriple } from "./CandidatePanels";
import { StageBackBtn } from "./StageNav";
import { Btn, Spinner, TripleText } from "./ui";

function useSelectedDetail(): CandidateDetail | null {
  return useIcde((s) => (s.selectedKey && s.detail.key === s.selectedKey && s.detail.state === "ready" ? s.detail.value : null));
}

/** Green (retained) / red (filtered) axis with threshold marker. */
function DistanceScale({ distance, threshold, retained }: { distance: number; threshold: number | null; retained: boolean | null }) {
  const max = Math.max(distance, threshold ?? 0) * 1.25 || 1;
  const x = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const thrPct = threshold !== null ? Math.min(100, Math.max(0, (threshold / max) * 100)) : null;
  const markerColor = retained === true ? "bg-emerald-600" : retained === false ? "bg-rose-600" : "bg-slate-600";
  return (
    <div className="mt-2" aria-hidden data-testid="distance-scale">
      <div className="relative h-14">
        <div className="absolute inset-x-0 top-[22px] h-2 overflow-hidden rounded-full bg-slate-200">
          {thrPct !== null ? (
            <>
              <div className="absolute inset-y-0 left-0 bg-emerald-400/80" style={{ width: `${thrPct}%` }} />
              <div className="absolute inset-y-0 bg-rose-400/80" style={{ left: `${thrPct}%`, right: 0 }} />
            </>
          ) : (
            <div className="absolute inset-0 bg-slate-300" />
          )}
        </div>
        {threshold !== null ? (
          <div className="absolute top-[12px] h-[28px] border-l-2 border-slate-800" style={{ left: x(threshold) }}>
            <span className="absolute left-0 top-[30px] -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-slate-700">τ</span>
          </div>
        ) : null}
        <div className={`absolute top-[16px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-white shadow-sm ${markerColor}`} style={{ left: x(distance) }}>
          <span className="absolute -top-[14px] left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-slate-800">d</span>
        </div>
      </div>
      <div className="flex justify-between text-[11px] text-slate-500">
        <span className="text-emerald-700">Retained (d &lt; τ)</span>
        <span className="text-rose-700">Filtered out (d ≥ τ)</span>
      </div>
    </div>
  );
}

function ThresholdInfoButton() {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex align-middle">
      <button
        type="button"
        className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 bg-white text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
        aria-expanded={open}
        aria-controls="threshold-calibration-info"
        title="How the threshold was calibrated"
        data-testid="threshold-info"
        onClick={() => setOpen((v) => !v)}
      >
        i
      </button>
      {open ? (
        <div
          id="threshold-calibration-info"
          role="note"
          className="absolute left-0 top-7 z-20 w-[min(22rem,calc(100vw-3rem))] rounded-md border border-slate-200 bg-white p-3 text-[12.5px] leading-relaxed text-slate-700 shadow-md"
          data-testid="threshold-info-panel"
        >
          <p className="font-medium text-slate-900">Threshold calibration</p>
          <p className="mt-1">
            τ was chosen on a validation/calibration set (not the test set) by evaluating four options — median±0.5 and mean±0.5 of TransE L2 distances — and keeping the highest F1 (OMNIA §V-C).
          </p>
          <p className="mt-1">
            Filtering distance is L2 ‖h + r − t‖₂. TransE training used scoring-function norm p = 1; that training norm is not the filter distance.
          </p>
          <button type="button" className="mt-2 text-blue-700 underline-offset-2 hover:underline" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      ) : null}
    </span>
  );
}

function structuralDecision(st: {
  filtering_decision?: string;
  keep_decision?: string;
  distance_below_threshold?: boolean | null;
}): "retained" | "filtered_out" | null {
  if (st.filtering_decision === "retained" || st.keep_decision === "keep" || st.distance_below_threshold === true) return "retained";
  if (st.filtering_decision === "filtered_out" || st.keep_decision === "remove" || st.distance_below_threshold === false) return "filtered_out";
  return null;
}

/** A recorded structural assessment of another candidate, clearly labelled; it never changes the selected one. */
function RecordedStructuralExample() {
  const s = useIcde();
  const c = (s.detailDs.value?.guided_cases ?? []).find((x: { kind: string }) => x.kind === "structural-sample") as { triple: [string, string, string] } | undefined;
  const [open, setOpen] = useState(false);
  const [ex, setEx] = useState<CandidateDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !c || ex) return;
    const ctl = new AbortController();
    archiveApi
      .candidate(s.dataset, c.triple[0], c.triple[1], c.triple[2], ctl.signal)
      .then(setEx)
      .catch((e) => !isAbort(e) && setErr(e instanceof Error ? e.message : String(e)));
    return () => ctl.abort();
  }, [open, c, ex, s.dataset]);
  if (!c || c.triple.join("\u0000") === (s.selectedKey ? (JSON.parse(s.selectedKey) as string[]).join("\u0000") : "")) return null;
  const v = ex ? structuralView(ex.structural) : null;
  return (
    <div className="text-[13px]">
      <button type="button" className="text-left text-blue-700 underline-offset-2 hover:underline" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="structural-example-toggle">
        {open ? "Hide the recorded example" : "See a recorded structural assessment of another candidate"}
      </button>
      {open ? (
        <div className="mt-2 rounded-md border border-dashed border-slate-300 bg-slate-50 p-3" data-testid="structural-example">
          <div className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Example — a different candidate</div>
          {err ? <p className="text-rose-700">{err}</p> : null}
          {!ex && !err ? <Spinner label="Reading the recorded example…" /> : null}
          {ex ? (
            <>
              <div className="mt-1">
                <TripleText h={ex.head} r={ex.relation} t={ex.tail} labels={ex.labels} compact />
              </div>
              {v?.kind === "available" ? (
                <p className="mt-1 text-slate-700">
                  d = <strong className="tabular-nums">{fmtNum(v.distance, 3)}</strong>
                  {v.threshold !== null ? (
                    <>
                      {" "}
                      · τ = <span className="tabular-nums">{fmtNum(v.threshold, 3)}</span>
                    </>
                  ) : null}
                </p>
              ) : (
                <p className="mt-1 text-slate-600">{UI.missingStructural}</p>
              )}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Whole-population counts from the server (computed before pagination), with the threshold of the population. */
function useCohortCounts() {
  const page = useIcde((s) => s.cand.value);
  const c = (page?.counts ?? {}) as { retained?: number; filtered_out?: number; plausible?: number; implausible?: number; uncertain?: number };
  const rows = page?.rows ?? [];
  let thr: number | null = null;
  for (const r of rows) {
    const st = r.structural as { threshold?: number | null };
    if (typeof st?.threshold === "number") {
      thr = st.threshold;
      break;
    }
  }
  return {
    input: page ? page.scope_total_unfiltered ?? page.total : 0,
    retained: c.retained ?? 0,
    filtered: c.filtered_out ?? 0,
    plausible: c.plausible ?? 0,
    implausible: c.implausible ?? 0,
    uncertain: c.uncertain ?? 0,
    thr,
  };
}

function Stat({ label, value, tone, extra }: { label: string; value: string; tone?: string; extra?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">
        {label}
        {extra}
      </dt>
      <dd className={`font-semibold tabular-nums ${tone ?? "text-slate-900"}`}>{value}</dd>
    </div>
  );
}

function NextDock({ onNext, label }: { onNext: () => void; label: string }) {
  return (
    <div className="icde-action-dock flex flex-wrap items-center gap-2">
      <StageBackBtn />
      <Btn variant="primary" onClick={onNext} testId="next-stage">
        {label}
      </Btn>
    </div>
  );
}

export function StructuralPanel() {
  const s = useIcde();
  const d = useSelectedDetail();
  const page = s.cand.value;
  const cohortReady = s.cand.state === "ready" && Boolean(page) && (page!.scope_total_unfiltered ?? page!.total) > 0;
  const counts = useCohortCounts();
  if (!s.selectedKey && !cohortReady) return null;
  const v = d ? structuralView(d.structural) : null;
  const decision = d && v?.kind === "available" ? structuralDecision(d.structural as { filtering_decision?: string; keep_decision?: string; distance_below_threshold?: boolean | null }) : null;
  return (
    <div className="space-y-4" data-testid="view-structural">
      {cohortReady ? (
        <section className="space-y-2" data-testid="structural-batch-summary">
          <p className="text-[13px] text-slate-700">{UI.structuralBatchHint}</p>
          <dl className="grid grid-cols-2 gap-2 text-[13px]">
            <Stat label="Input candidates" value={fmtInt(counts.input)} />
            <Stat label="Threshold τ" value={counts.thr != null ? fmtNum(counts.thr, 3) : "—"} extra={<ThresholdInfoButton />} />
            <Stat label="Retained" value={fmtInt(counts.retained)} tone="text-emerald-800" />
            <Stat label="Filtered out" value={fmtInt(counts.filtered)} tone="text-rose-800" />
          </dl>
          {counts.retained === 0 ? <p className="text-[13px] text-amber-900">No candidate is retained in this region; all were filtered out.</p> : null}
        </section>
      ) : null}
      {s.selectedKey ? (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <SelectedTriple />
          {!d ? <Spinner label="Reading the recorded evidence…" /> : null}
          {d && v?.kind === "available" ? (
            <section className="space-y-3" aria-label="Structural assessment" data-testid="structural-record">
              <div
                className={`rounded-md border px-3 py-1.5 text-center text-[15px] font-semibold ${
                  decision === "retained" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : decision === "filtered_out" ? "border-rose-200 bg-rose-50 text-rose-900" : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
                data-testid="filter-decision"
              >
                {decision === "retained" ? "Retained" : decision === "filtered_out" ? "Filtered out" : UI.filteringDecisionMissing}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-[12.5px] text-slate-500">TransE distance d</div>
                  <div className="text-xl font-semibold tabular-nums text-slate-900" data-testid="transe-distance">
                    {fmtNum(v.distance, 3)}
                  </div>
                </div>
                <div>
                  <div className="text-[12.5px] text-slate-500">Threshold τ</div>
                  <div className="text-xl font-semibold tabular-nums text-slate-700" data-testid="transe-threshold">
                    {v.threshold !== null ? fmtNum(v.threshold, 3) : "—"}
                  </div>
                </div>
              </div>
              <DistanceScale distance={v.distance} threshold={v.threshold} retained={decision === "retained" ? true : decision === "filtered_out" ? false : null} />
            </section>
          ) : null}
          {d && v?.kind !== "available" ? (
            <section className="space-y-2" data-testid="structural-not-recorded">
              <p className="text-[12.5px] text-slate-600">No recorded structural assessment for this triple.</p>
              <RecordedStructuralExample />
            </section>
          ) : null}
        </div>
      ) : null}
      {cohortReady ? (
        <NextDock onNext={() => s.advanceFromStructural()} label={NEXT_LABEL.structural} />
      ) : d ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          <Btn variant="primary" onClick={() => (structuralRecordPresentOf(d) ? s.advanceFromStructural() : (s.inspectStructural(), s.skipStructural(), s.advanceFromStructural()))} testId="next-stage">
            {NEXT_LABEL.structural}
          </Btn>
        </div>
      ) : null}
    </div>
  );
}

function structuralRecordPresentOf(d: CandidateDetail) {
  return structuralView(d.structural).kind === "available";
}

/** The selected candidate's canonical identifiers, or null for a malformed key. */
function canonicalTriple(key: string | null): string[] | null {
  if (!key) return null;
  try {
    return [...parseKey(key)];
  } catch {
    return null;
  }
}

export function SemanticPanel() {
  const s = useIcde();
  const d = useSelectedDetail();
  const page = s.cand.value;
  const cohortReady = s.cand.state === "ready" && Boolean(page) && (page!.scope_total_unfiltered ?? page!.total) > 0;
  const counts = useCohortCounts();
  if (!s.selectedKey && !cohortReady) return null;
  const v = d ? semanticView(d.semantic) : null;
  const verdict = v?.kind === "available" ? v.verdict : null;
  const idNote = v?.kind === "available" && v.mismatch ? promptIdentifierNote(canonicalTriple(s.selectedKey), v.prompt) : null;
  const tone =
    verdict === "plausible" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : verdict === "implausible" ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-900";
  const filteredOut = d ? structuralDecision(d.structural as { filtering_decision?: string; keep_decision?: string; distance_below_threshold?: boolean | null }) === "filtered_out" : false;
  return (
    <div className="space-y-4" data-testid="view-semantic">
      {cohortReady ? (
        <section className="space-y-2" data-testid="semantic-batch-summary">
          <p className="text-[13px] text-slate-700">{UI.semanticBatchHint}</p>
          <dl className="grid grid-cols-2 gap-2 text-[13px]">
            <Stat label="Retained candidates" value={fmtInt(counts.retained)} />
            <Stat label="Plausible" value={fmtInt(counts.plausible)} tone="text-emerald-800" />
            <Stat label="Implausible" value={fmtInt(counts.implausible)} tone="text-rose-800" />
            <Stat label="Uncertain" value={fmtInt(counts.uncertain)} tone="text-amber-800" />
          </dl>
          <p className="text-[12px] text-slate-500">{UI.semanticNotAutomatic}</p>
        </section>
      ) : null}
      {s.selectedKey ? (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <SelectedTriple />
          {!d ? <Spinner label="Reading the recorded evidence…" /> : null}
          {d && v?.kind === "available" ? (
            <section className="space-y-3" aria-label="Semantic assessment" data-testid="semantic-record">
              <div className={`rounded-md border px-3 py-1.5 text-center text-[15px] font-semibold ${verdict ? tone : "border-slate-300 bg-slate-50 text-slate-700"}`} data-testid="semantic-verdict">
                {verdict ? VERDICT_LABEL[verdict as keyof typeof VERDICT_LABEL] ?? verdict : v.failed ? "Recorded call failed" : "No valid verdict"}
              </div>
              {v.retrieved.length ? (
                <section className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2" data-testid="rag-context">
                  <h3 className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Retrieved KG facts given to the LLM ({v.retrieved.length})</h3>
                  <ul className="space-y-1 text-[12.5px] text-slate-700">
                    {v.retrieved.slice(0, 8).map((t, i) => (
                      <li key={`${t.h}|${t.r}|${t.t}|${i}`}>
                        <TripleText h={t.h} r={t.r} t={t.t} labels={{ head: d.entity_labels[t.h] ?? null, relation: d.relation_labels[t.r] ?? null, tail: d.entity_labels[t.t] ?? null }} compact />
                      </li>
                    ))}
                  </ul>
                  {v.contextNote ? <p className="text-[11.5px] text-slate-500">{v.contextNote}</p> : null}
                </section>
              ) : null}
              {v.answer ? (
                <div className="space-y-1" data-testid="semantic-rationale">
                  <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500">LLM explanation</p>
                  <blockquote className="border-l-2 border-slate-300 pl-3 text-[13px] leading-snug text-slate-800">{v.answer}</blockquote>
                </div>
              ) : null}
              {idNote ? (
                <details className="text-[12.5px] text-slate-600" data-testid="semantic-id-note">
                  <summary className="cursor-pointer">Identifier note</summary>
                  <p className="mt-1">{idNote}</p>
                </details>
              ) : null}
            </section>
          ) : null}
          {d && v?.kind !== "available" ? (
            <p className="text-[12.5px] text-slate-600" data-testid="semantic-not-recorded">
              {filteredOut ? "Filtered out by Structural Filtering, so it was not sent to the LLM." : "No recorded semantic assessment for this triple."}
            </p>
          ) : null}
        </div>
      ) : null}
      {cohortReady ? (
        <NextDock onNext={() => s.advanceFromSemantic()} label={NEXT_LABEL.semantic} />
      ) : d ? (
        <NextDock
          onNext={() => {
            s.inspectSemantic();
            s.skipSemantic();
            s.advanceFromSemantic();
          }}
          label={NEXT_LABEL.semantic}
        />
      ) : null}
    </div>
  );
}
