import { UI } from "../copy";
import { fmtInt, fmtNum } from "../selectors";
import { useIcde } from "../store";
import { EvidencePanel } from "./CandidatePanels";
import { Badge, Btn, Notice, Spinner, TripleText } from "./ui";

function BackLink() {
  const s = useIcde();
  if (!s.returnKey) return null;
  return (
    <button type="button" className="text-xs text-blue-700 underline" onClick={s.backToSelection} data-testid="back-to-selection">
      ← Return to selected candidate
    </button>
  );
}

export function GenerationInspector() {
  return <EvidencePanel />;
}

/** Recorded TransE evidence; progressive reveal; never invent keep/filter. */
export function StructuralInspector() {
  const s = useIcde();
  const sec = s.detailDs.value?.section.structural;
  const row = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const st = row?.structural;
  if (!row) return <Notice>Select a candidate triple to inspect its structural assessment.</Notice>;
  if (!s.revealStructural) {
    return (
      <div className="space-y-2" data-testid="view-structural">
        <BackLink />
        <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
        <p className="text-[12.5px] text-slate-600">Inspect the recorded structural assessment for this triple, when available.</p>
        <Btn small variant="primary" onClick={() => s.setRevealStructural(true)} testId="inspect-structural">
          {UI.inspectStructural}
        </Btn>
      </div>
    );
  }
  return (
    <div className="space-y-2" data-testid="view-structural">
      <BackLink />
      {sec?.state !== "recorded" ? <Notice tone="yellow">No structural scores were saved for {s.dataset} in this campaign.</Notice> : null}
      {row && st?.state === "recorded" ? (
        <div className="space-y-1 rounded-lg border border-slate-200 p-2.5" data-testid="structural-record">
          <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[13px] text-slate-600">TransE distance</span>
            <strong className="font-mono text-lg text-slate-900" data-testid="transe-distance">
              {fmtNum(st.transe_l2, 4)}
            </strong>
          </div>
          <p className="text-[12.5px] text-slate-600">Lower distance means greater structural plausibility under the recorded model. This is not a probability.</p>
          {st.threshold != null ? (
            <p className="text-[12.5px] text-slate-700">
              Recorded threshold: <span className="font-mono">{fmtNum(st.threshold, 4)}</span>
            </p>
          ) : null}
          <p className="text-[12.5px] text-slate-700" data-testid="filter-decision">
            {UI.filteringDecisionMissing}
          </p>
        </div>
      ) : null}
      {row && st && st.state !== "recorded" ? (
        <Notice testId="structural-not-recorded">
          {UI.missingStructural}
          <div className="mt-2">
            <Btn small onClick={() => s.setStage("semantic")} testId="continue-without-structural">
              {UI.continueWithoutAssessment}
            </Btn>
          </div>
        </Notice>
      ) : null}
    </div>
  );
}

/** Concise semantic assessment only — supervisor-requested raw/prompt/examples removed from primary UI. */
export function SemanticInspector() {
  const s = useIcde();
  const sec = s.detailDs.value?.section.semantic;
  const row = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const sm = row?.semantic;
  const verdictText = (v: string | null | undefined) =>
    v === "plausible" ? "Plausible" : v === "implausible" ? "Implausible" : v === "insufficient" ? "Insufficient evidence" : v ?? null;

  if (!row) return <Notice>Select a candidate triple to inspect its semantic assessment.</Notice>;
  if (!s.revealSemantic) {
    return (
      <div className="space-y-2" data-testid="view-semantic">
        <BackLink />
        <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
        <p className="text-[12.5px] text-slate-600">Inspect the recorded semantic assessment for this triple, when available.</p>
        <Btn small variant="primary" onClick={() => s.setRevealSemantic(true)} testId="inspect-semantic">
          {UI.inspectSemantic}
        </Btn>
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="view-semantic">
      <BackLink />
      {sec?.state !== "recorded" ? <Notice tone="yellow">No LLM assessments were saved for {s.dataset} in this campaign.</Notice> : null}
      {row && sm && (sm.state === "recorded" || sm.state === "failed") ? (
        <section className="assessment space-y-1.5 rounded-lg border border-slate-200 p-2.5" aria-label="Semantic assessment" data-testid="semantic-record">
          <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
          <div className="flex flex-wrap items-center gap-2 assessment-row">
            <span className="text-[13px] text-slate-600">LLM assessment</span>
            {sm.verdict ? (
              <Badge tone={sm.verdict === "plausible" ? "emerald" : sm.verdict === "implausible" ? "rose" : "yellow"} testId="semantic-verdict">
                {verdictText(sm.verdict)}
              </Badge>
            ) : (
              <Badge tone="slate" testId="semantic-verdict">
                {sm.state === "failed" ? "call failed — no verdict" : "no valid verdict"}
              </Badge>
            )}
          </div>
          {sm.raw && sm.verdict ? (
            <p className="text-[12.5px] text-slate-700" data-testid="semantic-rationale">
              {(sm.raw.length > 280 ? sm.raw.slice(0, 277) + "…" : sm.raw).trim()}
            </p>
          ) : null}
          {sm.identifier_mismatch ? (
            <Notice tone="yellow">The recorded prompt identifiers differ from the canonical triple; shown as recorded.</Notice>
          ) : null}
          <small className="block text-[11.5px] text-slate-500">{UI.precomputedAssessment}</small>
        </section>
      ) : null}
      {row && sm && sm.state !== "recorded" && sm.state !== "failed" ? (
        <Notice testId="semantic-not-recorded">
          {UI.missingSemantic}
          <div className="mt-2">
            <Btn small onClick={() => s.setStage("refinement")} testId="continue-without-semantic">
              {UI.continueWithoutAssessment}
            </Btn>
          </div>
        </Notice>
      ) : null}
      {!sm && sec?.state === "recorded" ? <Spinner label="Loading assessment…" /> : null}
    </div>
  );
}

/** Independent recorded track (structural S7 sample or LLM top-40), paged; selecting a row is an explicit track switch. */
export function TrackBrowser({ kind }: { kind: "structural" | "semantic" }) {
  const s = useIcde();
  const t = s.track;
  const page = t.kind === kind ? t.page : null;
  const v = page?.value;
  const filters =
    kind === "structural"
      ? [
          ["all", "all"],
          ["below_threshold", "below threshold"],
          ["above_threshold", "at/above threshold"],
          ["in_generation_topB", "also in a top-ranked list"],
        ]
      : [
          ["all", "all"],
          ["plausible", "plausible"],
          ["implausible", "implausible"],
          ["insufficient", "insufficient"],
          ["failed", "failed calls"],
        ];
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid={`track-${kind}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="sky">separate recorded sample</Badge>
        <span className="text-slate-700">{kind === "structural" ? "Recorded structural scores (S7 pool)" : "Recorded semantic checks (OMNIA+ top-40)"}</span>
        <select aria-label="Track filter" value={t.kind === kind ? t.filter : "all"} onChange={(e) => void s.openTrack(kind, e.target.value, 0)} className="rounded border border-slate-300 px-1 py-0.5">
          {filters.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        {v ? <span className="text-slate-600">{fmtInt(v.total)} row(s) · {v.order}</span> : null}
        {s.returnKey ? (
          <button type="button" className="text-blue-700 underline" onClick={s.backToSelection} data-testid="track-back">
            ← back to your candidate
          </button>
        ) : null}
      </div>
      {!page || page.state === "loading" ? <Spinner label="Reading the recorded track…" /> : null}
      {page?.state === "error" ? <Notice tone="rose">{page.error}</Notice> : null}
      {page?.state === "empty" ? <Notice>{v?.reason ?? "No recorded row matches this filter."}</Notice> : null}
      {kind === "structural" && v?.keep_note ? <p className="text-[11px] text-slate-500">{v.keep_note}</p> : null}
      <ol className="min-h-0 flex-1 space-y-1 overflow-auto pr-1">
        {(v?.rows ?? []).map((r) => (
          <li key={r.key}>
            <button
              type="button"
              data-testid="track-row"
              aria-pressed={s.selectedKey === r.key}
              onClick={() => void s.selectCandidate(r.key, kind === "structural" ? "structuralTrack" : "semanticTrack")}
              className={`w-full rounded-lg border px-2.5 py-1.5 text-left ${s.selectedKey === r.key ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
            >
              <TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} compact />
              <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] text-slate-600">
                {kind === "structural" ? (
                  <>
                    <span>distance {fmtNum(r.transe_l2 as number, 3)}</span>
                    <span>· S7 {r.s7_topB_rank ? `top-B #${r.s7_topB_rank}` : `pool #${String(r.s7_pool_rank ?? "—")}`}</span>
                    {r.in_V1_topB ? <Badge tone="purple">in OMNIA+'s top-ranked list</Badge> : null}
                    {r.in_A0_topB ? <Badge tone="orange">in OMNIA's top-ranked list</Badge> : null}
                    {r.has_llm ? <Badge tone="emerald">semantic verdict recorded</Badge> : null}
                  </>
                ) : (
                  <>
                    <Badge tone={r.verdict === "plausible" ? "emerald" : r.verdict === "implausible" ? "rose" : "yellow"}>{String(r.verdict ?? r.status)}</Badge>
                    <span>OMNIA+ #{String(r.v1_rank)}</span>
                    {r.has_structural ? <Badge tone="emerald">structural score recorded</Badge> : null}
                  </>
                )}
              </div>
            </button>
          </li>
        ))}
      </ol>
      {v && v.total > 25 ? (
        <div className="flex items-center justify-between text-xs">
          <Btn small disabled={!t.offset} onClick={() => void s.openTrack(kind, t.filter, Math.max(0, t.offset - 25))}>
            Previous
          </Btn>
          <span>
            {t.offset + 1}–{t.offset + (v.rows.length ?? 0)} of {v.total}
          </span>
          <Btn small disabled={v.next_offset === null || v.next_offset === undefined} onClick={() => void s.openTrack(kind, t.filter, v.next_offset ?? 0)}>
            Next
          </Btn>
        </div>
      ) : null}
    </div>
  );
}
