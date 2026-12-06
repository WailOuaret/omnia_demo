import { fmtInt, fmtNum, isNum } from "../selectors";
import { useIcde } from "../store";
import { EvidencePanel } from "./CandidatePanels";
import { Badge, Btn, Kv, Notice, Spinner, TripleText } from "./ui";

function BackLink() {
  const s = useIcde();
  if (!s.returnKey) return null;
  return (
    <button type="button" className="text-xs text-blue-700 underline" onClick={s.backToSelection} data-testid="back-to-selection">
      ← back to the candidate selected before
    </button>
  );
}

export function GenerationInspector() {
  return <EvidencePanel />;
}

/** Recorded TransE evidence for the selected candidate; never a local score, never a keep/filter guess, no gauge. */
export function StructuralInspector() {
  const s = useIcde();
  const sec = s.detailDs.value?.section.structural;
  const cov = (s.detailDs.value?.coverage ?? {}) as Record<string, number>;
  const row = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const st = row?.structural;
  return (
    <div className="space-y-2" data-testid="view-structural">
      <BackLink />
      {sec?.state !== "recorded" ? (
        <Notice tone="yellow">No structural scores were saved for {s.dataset} in this campaign. Candidates and their evidence remain available.</Notice>
      ) : null}
      {!row ? <Notice>Select a candidate in the list or a dashed proposal edge in the graph.</Notice> : null}
      {row && st?.state === "recorded" ? (
        <div className="space-y-1 rounded-lg border border-slate-200 p-2.5" data-testid="structural-record">
          <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[13px] text-slate-600">Recorded TransE distance</span>
            <strong className="font-mono text-lg text-slate-900" data-testid="transe-distance">
              {fmtNum(st.transe_l2, 4)}
            </strong>
          </div>
          <p className="text-[12.5px] text-slate-600">Lower distance = more structurally plausible. This is a raw model score, not a probability.</p>
          <p className="text-[12.5px] text-slate-700" data-testid="filter-decision">
            Filtering decision not recorded.
          </p>
          <details className="text-[12px] text-slate-600" data-testid="structural-details">
            <summary className="cursor-pointer">Threshold, checkpoint and run</summary>
            <Kv k="TransE distance ‖h + r − t‖₂" v={fmtNum(st.transe_l2, 6)} />
            <Kv k="recorded threshold (paper grid)" v={fmtNum(st.threshold, 4)} />
            <Kv k="distance vs recorded threshold" v={st.distance_below_threshold === null ? "—" : st.distance_below_threshold ? "below" : "at or above"} />
            <Kv k="S7 rank (top-ranked / pool)" v={`${st.s7_topB_rank ?? "—"} / ${st.s7_pool_rank ?? "—"}`} />
            <Kv k="track" v={st.track ?? "—"} />
            <Kv k="S7 run" v={st.run_id ?? "—"} mono />
            <Kv k="TransE config fingerprint" v={(st.checkpoint_fingerprint ?? "—").slice(0, 24) + "…"} mono />
            <p className="mt-1">{st.keep_note}</p>
            {sec?.state === "recorded" ? (
              <p className="mt-1">
                Scores were saved only for the S7 scoring pool ({fmtInt(sec.n_scored)} triples): {fmtInt(cov.V1_topB_with_structural)} of OMNIA+'s and {fmtInt(cov.A0_topB_with_structural)} of OMNIA's top-ranked candidates have one. The semantic check was not gated by these scores.
              </p>
            ) : null}
          </details>
        </div>
      ) : null}
      {row && st && st.state !== "recorded" ? (
        <Notice testId="structural-not-recorded">
          No recorded structural score for this candidate. A missing score is not a rejection; nothing is scored now.
          <details className="mt-1 text-[11.5px] text-slate-600">
            <summary className="cursor-pointer">Why</summary>
            {st.reason}
          </details>
        </Notice>
      ) : null}
      {sec?.state === "recorded" ? (
        <Btn small onClick={() => s.setTray("structuralTrack")} testId="browse-structural" title="Opens a separate recorded sample: choosing a row there changes the selected candidate (you can return)">
          View recorded structural examples
        </Btn>
      ) : null}
    </div>
  );
}

/** Recorded LLM trace for the selected candidate: verdict first, exact prompt and raw answer on demand. No model is called. */
export function SemanticInspector() {
  const s = useIcde();
  const sec = s.detailDs.value?.section.semantic;
  const cov = (s.detailDs.value?.coverage ?? {}) as Record<string, number>;
  const row = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const sm = row?.semantic;
  const verdictText = (v: string | null | undefined) => (v === "plausible" ? "Plausible" : v === "implausible" ? "Implausible" : v === "insufficient" ? "Insufficient evidence" : v ?? null);
  return (
    <div className="space-y-2" data-testid="view-semantic">
      <BackLink />
      {sec?.state !== "recorded" ? <Notice tone="yellow">No LLM assessments were saved for {s.dataset} in this campaign.</Notice> : null}
      {!row ? <Notice>Select a candidate in the list or a dashed proposal edge in the graph.</Notice> : null}
      {row && sm && (sm.state === "recorded" || sm.state === "failed") ? (
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5" data-testid="semantic-record">
          <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-slate-600">Recorded verdict</span>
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
          <p className="text-[12.5px] text-slate-600">A model judgement recorded on HPC, not a confirmed fact.</p>
          <p className="text-[12.5px] text-slate-700" data-testid="semantic-context">
            Retrieved context not recorded. The evidence paths shown in the graph were reconstructed afterwards and were not the model's input.
          </p>
          {sm.identifier_mismatch ? (
            <Notice tone="yellow">
              The recorded prompt named ({sm.prompt_triple?.join(", ")}), which differs from the canonical triple (leading zeros dropped by the campaign). Shown as recorded; not corrected.
            </Notice>
          ) : null}
          <details data-testid="semantic-raw">
            <summary className="cursor-pointer text-[12.5px] text-slate-700">Raw response</summary>
            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-[11.5px] text-slate-800">{sm.raw ?? "—"}</pre>
          </details>
          <details data-testid="semantic-prompt">
            <summary className="cursor-pointer text-[12.5px] text-slate-700">Exact prompt and model</summary>
            <Kv k="model" v={sm.model ?? "not recorded"} mono />
            {isNum(sm.v1_rank) ? <Kv k="OMNIA+ rank" v={`#${sm.v1_rank}`} /> : null}
            <Kv k="parsed score (1 plausible, 0 implausible, −1 insufficient)" v={String(sm.parsed_score ?? "—")} />
            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-[11px] text-slate-700">{sm.prompt}</pre>
            <p className="mt-1 text-[11px] text-slate-500">{sm.context_note}.</p>
          </details>
          {sec?.state === "recorded" ? (
            <details className="text-[11.5px] text-slate-600">
              <summary className="cursor-pointer">Experiment details</summary>
              The campaign asked {sec.model?.join(", ") ?? "the LLM"} about the top-{sec.n} OMNIA+ candidates in rank order; this population was not gated by structural filtering. {fmtInt(cov.V1_topB_with_semantic)} of OMNIA+'s top-ranked candidates have a record.
              {sec.prompt_identifier_mismatch ? ` ${sec.prompt_identifier_mismatch} recorded prompt(s) use identifiers that differ from the canonical ids (kept verbatim).` : ""}
            </details>
          ) : null}
        </div>
      ) : null}
      {row && sm && sm.state !== "recorded" && sm.state !== "failed" ? (
        <Notice testId="semantic-not-recorded">
          No recorded semantic verdict for this candidate. A missing verdict is not a rejection: inspect another candidate or continue to the review.
          <details className="mt-1 text-[11.5px] text-slate-600">
            <summary className="cursor-pointer">Why</summary>
            {"reason" in sm ? sm.reason : ""}
          </details>
        </Notice>
      ) : null}
      {sec?.state === "recorded" ? (
        <Btn small onClick={() => s.setTray("semanticTrack")} testId="browse-semantic" title="Opens a separate recorded sample: choosing a row there changes the selected candidate (you can return)">
          View recorded semantic examples
        </Btn>
      ) : null}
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
