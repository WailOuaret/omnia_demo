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
import { fmtNum } from "../selectors";
import { useIcde } from "../store";
import { promptIdentifierNote, semanticRecordPresent, semanticView, structuralView } from "../visibility";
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
                  d = <strong className="tabular-nums">{fmtNum(v.distance, 2)}</strong>
                  {v.threshold !== null ? (
                    <>
                      {" "}
                      · τ = <span className="tabular-nums">{fmtNum(v.threshold, 2)}</span>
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

function cohortStructuralCounts() {
  const rows = useIcde.getState().cand.value?.rows ?? [];
  let retained = 0;
  let filtered = 0;
  let thr: number | null = null;
  for (const r of rows) {
    const st = r.structural as { filtering_decision?: string; threshold?: number | null; keep_decision?: string };
    if (st?.filtering_decision === "retained" || st?.keep_decision === "keep") retained += 1;
    else if (st?.filtering_decision === "filtered_out" || st?.keep_decision === "remove") filtered += 1;
    if (thr == null && typeof st?.threshold === "number") thr = st.threshold;
  }
  return { input: rows.length, retained, filtered, thr };
}

export function StructuralPanel() {
  const s = useIcde();
  const d = useSelectedDetail();
  const state = s.assess.structural;
  const cohortReady = s.cand.state === "ready" && (s.cand.value?.total ?? 0) > 0;
  if (!s.selectedKey && !cohortReady) return null;
  const v = d ? structuralView(d.structural) : null;
  const counts = cohortStructuralCounts();
  const decision =
    d && state === "available"
      ? structuralDecision(d.structural as { filtering_decision?: string; keep_decision?: string; distance_below_threshold?: boolean | null })
      : null;
  return (
    <div className="space-y-4" data-testid="view-structural">
      {s.selectedKey ? <SelectedTriple /> : <p className="text-[13px] text-slate-700">{UI.structuralBatchHint}</p>}
      {s.selectedKey && !d ? <Spinner label="Reading the recorded evidence…" /> : null}
      {!s.selectedKey && cohortReady ? (
        <section className="space-y-2" data-testid="structural-batch-summary">
          <dl className="grid grid-cols-2 gap-2 text-[13px]">
            <div>
              <dt className="text-slate-500">Input candidates</dt>
              <dd className="font-semibold text-slate-900">{counts.input}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Retained</dt>
              <dd className="font-semibold text-emerald-800">{counts.retained}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Filtered out</dt>
              <dd className="font-semibold text-rose-800">{counts.filtered}</dd>
            </div>
            <div>
              <dt className="text-slate-500">
                Threshold τ
                <ThresholdInfoButton />
              </dt>
              <dd className="font-semibold tabular-nums text-slate-900">{counts.thr != null ? fmtNum(counts.thr, 4) : "—"}</dd>
            </div>
          </dl>
          {counts.retained === 0 ? <p className="text-[13px] text-amber-900">No candidates retained for this scope. You can still continue, or change the entity selection.</p> : null}
        </section>
      ) : null}
      {d && state === "available" && v?.kind === "available" ? (
        <section className="space-y-3" aria-label="Structural assessment" data-testid="structural-record">
          <div
            className={`rounded-md border px-3 py-2 text-center text-lg font-semibold ${
              decision === "retained"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : decision === "filtered_out"
                  ? "border-rose-200 bg-rose-50 text-rose-900"
                  : "border-slate-200 bg-slate-50 text-slate-700"
            }`}
            data-testid="filter-decision"
          >
            {decision === "retained" ? "Retained" : decision === "filtered_out" ? "Filtered out" : UI.filteringDecisionMissing}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[12.5px] text-slate-500">TransE distance</div>
              <div className="text-2xl font-semibold tabular-nums text-slate-900" data-testid="transe-distance">
                {fmtNum(v.distance, 2)}
              </div>
            </div>
            <div>
              <div className="text-[12.5px] text-slate-500">
                Threshold
                <ThresholdInfoButton />
              </div>
              <div className="text-2xl font-semibold tabular-nums text-slate-700" data-testid="transe-threshold">
                {v.threshold !== null ? fmtNum(v.threshold, 2) : "—"}
              </div>
            </div>
          </div>
          <DistanceScale distance={v.distance} threshold={v.threshold} retained={decision === "retained" ? true : decision === "filtered_out" ? false : null} />
        </section>
      ) : null}
      {d && state === "unavailable" ? (
        <section className="space-y-3" data-testid="structural-not-recorded">
          <p className="text-[12.5px] text-slate-600" title={UI.missingStructural}>
            No recorded structural assessment for this triple.
          </p>
          <RecordedStructuralExample />
        </section>
      ) : null}
      {d && state === "skipped" ? (
        <p className="text-[12.5px] text-slate-500" data-testid="structural-skipped" title={UI.missingStructural}>
          Structural Filtering skipped — no recorded assessment for this triple.
        </p>
      ) : null}
      {state === "idle" && d ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          <Btn variant="primary" onClick={s.inspectStructural} testId="inspect-structural">
            {UI.inspectStructural}
          </Btn>
        </div>
      ) : null}
      {state === "idle" && !d && cohortReady ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          <Btn variant="primary" onClick={() => s.advanceFromStructural()} testId="next-stage">
            {NEXT_LABEL.structural}
          </Btn>
        </div>
      ) : null}
      {state !== "idle" ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          {state === "unavailable" ? (
            <Btn
              variant="primary"
              onClick={() => {
                s.skipStructural();
                s.advanceFromStructural();
              }}
              testId="continue-without-structural"
            >
              {UI.continueWithoutStructural}
            </Btn>
          ) : (
            <Btn
              variant="primary"
              onClick={() => s.advanceFromStructural()}
              testId="next-stage"
            >
              {d && semanticRecordPresent(d.semantic) ? NEXT_LABEL.structural : NEXT_LABEL.structural}
            </Btn>
          )}
          {state === "unavailable" ? (
            <Btn onClick={() => s.goToStage("generation")} testId="choose-another">
              {UI.chooseAnother}
            </Btn>
          ) : null}
        </div>
      ) : null}
    </div>
  );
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
  const state = s.assess.semantic;
  const cohortReady = s.cand.state === "ready" && (s.cand.value?.total ?? 0) > 0;
  if (!s.selectedKey && !cohortReady) return null;
  const v = d ? semanticView(d.semantic) : null;
  const verdict = v?.kind === "available" ? v.verdict : null;
  const idNote = v?.kind === "available" && v.mismatch ? promptIdentifierNote(canonicalTriple(s.selectedKey), v.prompt) : null;
  const tone = verdict === "plausible" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : verdict === "implausible" ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-900";
  const page = s.cand.value;
  const rows = page?.rows ?? [];
  const serverCounts = page?.counts as { retained?: number; plausible?: number; implausible?: number } | undefined;
  const retainedLocal = rows.filter((r) => {
    const st = r.structural as { filtering_decision?: string; keep_decision?: string };
    return st?.filtering_decision === "retained" || st?.keep_decision === "keep";
  });
  const retainedN = serverCounts?.retained ?? retainedLocal.length;
  const plausible = serverCounts?.plausible ?? retainedLocal.filter((r) => (r.semantic as { verdict?: string })?.verdict === "plausible").length;
  const implausible = serverCounts?.implausible ?? retainedLocal.filter((r) => (r.semantic as { verdict?: string })?.verdict === "implausible").length;
  const uncertain = retainedLocal.filter((r) => (r.semantic as { verdict?: string })?.verdict === "insufficient").length;
  return (
    <div className="space-y-4" data-testid="view-semantic">
      {s.selectedKey ? <SelectedTriple /> : <p className="text-[13px] text-slate-700">{UI.semanticBatchHint}</p>}
      {s.selectedKey && !d ? <Spinner label="Reading the recorded evidence…" /> : null}
      {!s.selectedKey && cohortReady ? (
        <section className="space-y-2" data-testid="semantic-batch-summary">
          <dl className="grid grid-cols-2 gap-2 text-[13px]">
            <div>
              <dt className="text-slate-500">Semantic input</dt>
              <dd className="font-semibold text-slate-900">{retainedN}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Plausible</dt>
              <dd className="font-semibold text-emerald-800">{plausible}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Implausible</dt>
              <dd className="font-semibold text-rose-800">{implausible}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Uncertain</dt>
              <dd className="font-semibold text-amber-800">{uncertain}</dd>
            </div>
          </dl>
        </section>
      ) : null}
      {d && state === "available" && v?.kind === "available" ? (
        <section className="space-y-3" aria-label="Semantic assessment" data-testid="semantic-record">
          {verdict ? (
            <div
              className={`rounded-md border px-3 py-2 text-center text-lg font-semibold ${tone}`}
              data-testid="semantic-verdict"
            >
              {VERDICT_LABEL[verdict as keyof typeof VERDICT_LABEL] ?? verdict}
            </div>
          ) : (
            <div className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-center text-[15px] font-medium text-slate-700" data-testid="semantic-verdict">
              {v.failed ? "Recorded call failed" : "No valid verdict"}
            </div>
          )}
          {v.answer ? (
            <div className="space-y-1" data-testid="semantic-rationale">
              <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Explanation</p>
              <blockquote className="border-l-2 border-slate-300 pl-3 text-[13px] leading-snug text-slate-800">{v.answer}</blockquote>
            </div>
          ) : null}
          {v.retrieved.length ? (
            <section className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2" data-testid="rag-context">
              <h3 className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Retrieved KG facts ({v.retrieved.length})</h3>
              <ul className="space-y-1 text-[12.5px] text-slate-700">
                {v.retrieved.slice(0, 8).map((t, i) => (
                  <li key={`${t.h}|${t.r}|${t.t}|${i}`}>
                    <TripleText
                      h={t.h}
                      r={t.r}
                      t={t.t}
                      labels={{
                        head: d.entity_labels[t.h] ?? null,
                        relation: d.relation_labels[t.r] ?? null,
                        tail: d.entity_labels[t.t] ?? null,
                      }}
                      compact
                    />
                  </li>
                ))}
              </ul>
              {v.contextNote ? <p className="text-[11.5px] text-slate-500">{v.contextNote}</p> : null}
            </section>
          ) : null}
          {idNote ? (
            <details className="text-[12.5px] text-slate-600" data-testid="semantic-id-note">
              <summary className="cursor-pointer">Identifier note</summary>
              <p className="mt-1">{idNote}</p>
            </details>
          ) : null}
        </section>
      ) : null}
      {d && state === "unavailable" ? (
        <section className="space-y-2" data-testid="semantic-not-recorded">
          <p className="text-[12.5px] text-slate-600" title={UI.missingSemantic}>
            No recorded semantic assessment for this triple.
          </p>
        </section>
      ) : null}
      {d && state === "skipped" ? (
        <p className="text-[12.5px] text-slate-500" data-testid="semantic-skipped" title={UI.missingSemantic}>
          Semantic Validation skipped — no recorded assessment for this triple.
        </p>
      ) : null}
      {state === "idle" && d ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          <Btn variant="primary" onClick={s.inspectSemantic} testId="inspect-semantic">
            {UI.inspectSemantic}
          </Btn>
        </div>
      ) : null}
      {state === "idle" && !d && cohortReady ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          <Btn variant="primary" onClick={() => s.advanceFromSemantic()} testId="next-stage">
            {NEXT_LABEL.semantic}
          </Btn>
        </div>
      ) : null}
      {state !== "idle" ? (
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          <StageBackBtn />
          {state === "unavailable" ? (
            <Btn
              variant="primary"
              onClick={() => {
                s.skipSemantic();
                s.advanceFromSemantic();
              }}
              testId="continue-without-semantic"
            >
              {UI.continueWithoutSemantic}
            </Btn>
          ) : (
            <Btn variant="primary" onClick={() => s.advanceFromSemantic()} testId="next-stage">
              {NEXT_LABEL.semantic}
            </Btn>
          )}
          {state === "unavailable" ? (
            <Btn onClick={() => s.goToStage("generation")} testId="choose-another">
              {UI.chooseAnother}
            </Btn>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
