import type { ReactNode } from "react";
import { fmtInt, fmtNum, isNum } from "../selectors";
import { useIcde } from "../store";
import { EvidencePanel } from "./CandidatePanels";
import { Badge, Btn, Kv, Notice, Spinner, Status, TripleText } from "./ui";

function Coverage({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11.5px] text-slate-700" data-testid="coverage">{children}</div>;
}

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

/** Recorded TransE evidence for the selected candidate; never a local score, never a keep/filter guess. */
export function StructuralInspector() {
  const s = useIcde();
  const sec = s.detailDs.value?.section.structural;
  const cov = (s.detailDs.value?.coverage ?? {}) as Record<string, number>;
  const row = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const st = row?.structural;
  return (
    <div className="space-y-2" data-testid="view-structural">
      <h3 className="text-sm font-semibold text-slate-900">Structural validation — recorded TransE (S7 scoring pool)</h3>
      <BackLink />
      {sec?.state !== "recorded" ? (
        <Notice tone="yellow">
          <Status s="MISSING" /> No TransE scores were saved for {s.dataset} in this campaign. Candidates, provenance and the evaluation remain available.
        </Notice>
      ) : (
        <Coverage>
          The campaign saved TransE distances only for its S7 scoring pool ({fmtInt(sec.n_scored)} triples). Of the OMNIA+ archived top-200, <strong>{fmtInt(cov.V1_topB_with_structural)}</strong> have a saved distance; of OMNIA’s,{" "}
          <strong>{fmtInt(cov.A0_topB_with_structural)}</strong>. Recorded threshold {fmtNum(sec.threshold, 3)} (lower distance = more plausible).
        </Coverage>
      )}
      {!row ? <Notice>Select a candidate. You can also browse the recorded structural sample below the graph.</Notice> : null}
      {row && st?.state === "recorded" ? (
        <div className="rounded-lg border border-emerald-200 p-2" data-testid="structural-record">
          <div className="mb-1 flex items-center gap-1">
            <Status s="RECORDED" /> <span className="text-[11px] text-slate-600">{st.track}</span>
          </div>
          <TripleText h={row.head} r={row.relation} t={row.tail} labels={row.labels} compact />
          <DistanceBar d={st.transe_l2} thr={st.threshold} />
          <Kv k="TransE distance ‖h + r − t‖₂ (recorded)" v={fmtNum(st.transe_l2, 4)} />
          <Kv k="threshold (recorded, paper grid)" v={fmtNum(st.threshold, 4)} />
          <Kv k="distance vs threshold" v={st.distance_below_threshold === null ? "—" : st.distance_below_threshold ? "below (more plausible side)" : "at or above"} />
          <Kv k="keep / filter decision" v={<Badge tone="slate">not recorded for this row</Badge>} />
          <Kv k="S7 rank (top-B / pool)" v={`${st.s7_topB_rank ?? "—"} / ${st.s7_pool_rank ?? "—"}`} />
          <p className="mt-1 text-[11px] text-slate-600">{st.keep_note}</p>
          <details className="text-[11px] text-slate-500">
            <summary className="cursor-pointer">Model and run</summary>
            <Kv k="S7 run" v={st.run_id ?? "—"} mono />
            <Kv k="TransE config fingerprint" v={(st.checkpoint_fingerprint ?? "—").slice(0, 24) + "…"} mono />
          </details>
        </div>
      ) : null}
      {row && st && st.state !== "recorded" ? (
        <Notice testId="structural-not-recorded">
          <Status s={st.state === "missing" ? "MISSING" : "NOT_RECORDED"} /> {st.reason}. The candidate stays selected; nothing is scored now.
        </Notice>
      ) : null}
      {sec?.state === "recorded" ? (
        <Btn small onClick={() => s.setTray("structuralTrack")} testId="browse-structural">
          Browse the recorded structural sample (independent track)
        </Btn>
      ) : null}
    </div>
  );
}

function DistanceBar({ d, thr }: { d: number | null; thr: number | null }) {
  if (!isNum(d) || !isNum(thr)) return null;
  const max = Math.max(d, thr) * 1.25;
  const x = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <div className="my-2" aria-label={`distance ${fmtNum(d, 3)}, threshold ${fmtNum(thr, 3)}`} role="img">
      <div className="relative h-3 rounded bg-slate-100">
        <div className="absolute inset-y-0 left-0 rounded bg-emerald-100" style={{ width: x(thr) }} />
        <div className="absolute inset-y-[-3px] w-[2px] bg-slate-800" style={{ left: x(thr) }} title="threshold" />
        <div className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow" style={{ left: x(d) }} title="distance" />
      </div>
      <div className="mt-0.5 flex justify-between text-[10.5px] text-slate-500">
        <span>0 (more plausible)</span>
        <span>threshold {fmtNum(thr, 2)}</span>
      </div>
    </div>
  );
}

/** Recorded LLM trace for the selected candidate: verdict, exact prompt and raw answer. No model is called. */
export function SemanticInspector() {
  const s = useIcde();
  const sec = s.detailDs.value?.section.semantic;
  const cov = (s.detailDs.value?.coverage ?? {}) as Record<string, number>;
  const row = s.selectedKey ? s.rowsByKey[s.selectedKey] : null;
  const sm = row?.semantic;
  return (
    <div className="space-y-2" data-testid="view-semantic">
      <h3 className="text-sm font-semibold text-slate-900">Semantic validation — recorded LLM assessment</h3>
      <BackLink />
      {sec?.state !== "recorded" ? (
        <Notice tone="yellow">
          <Status s="MISSING" /> No LLM traces were saved for {s.dataset} in this campaign.
        </Notice>
      ) : (
        <Coverage>
          The campaign asked {sec.model?.join(", ") ?? "the LLM"} about the top-{sec.n} OMNIA+ candidates in rank order, without a TransE gate. {fmtInt(cov.V1_topB_with_semantic)} of the OMNIA+ top-200 have a trace; prompts carried
          provenance identifiers only (no retrieved graph context was saved).
          {sec.prompt_identifier_mismatch ? <strong className="block text-amber-800">{sec.prompt_identifier_mismatch} recorded prompt(s) use identifiers that differ from the canonical ids (kept verbatim).</strong> : null}
        </Coverage>
      )}
      {!row ? <Notice>Select a candidate, or browse the recorded LLM sample below the graph.</Notice> : null}
      {row && sm && (sm.state === "recorded" || sm.state === "failed") ? (
        <div className="space-y-1 rounded-lg border border-emerald-200 p-2" data-testid="semantic-record">
          <div className="flex flex-wrap items-center gap-1">
            <Status s={sm.state === "recorded" ? "RECORDED" : "FAILED"} />
            {sm.verdict ? <Badge tone={sm.verdict === "plausible" ? "emerald" : sm.verdict === "implausible" ? "rose" : "yellow"}>verdict: {sm.verdict}</Badge> : <Badge tone="slate">no valid verdict</Badge>}
            <Badge tone="slate">{sm.model ?? "model not recorded"}</Badge>
            {isNum(sm.v1_rank) ? <Badge tone="slate">OMNIA+ #{sm.v1_rank}</Badge> : null}
          </div>
          <p className="text-[11px] text-slate-600">A model judgement recorded on HPC, not a confirmed fact. Score convention: 1 plausible, 0 implausible, −1 insufficient evidence (parsed {String(sm.parsed_score ?? "—")}).</p>
          {sm.identifier_mismatch ? (
            <Notice tone="yellow">
              The recorded prompt named ({sm.prompt_triple?.join(", ")}), which differs from the canonical triple (leading zeros dropped by the campaign). Shown as recorded; not corrected.
            </Notice>
          ) : null}
          <details open>
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">Raw answer (verbatim)</summary>
            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-[11.5px] text-slate-800">{sm.raw ?? "—"}</pre>
          </details>
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">Exact prompt (verbatim)</summary>
            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-[11px] text-slate-700">{sm.prompt}</pre>
          </details>
          <p className="text-[11px] text-slate-500">{sm.context_note}. The observed paths in the evidence panel were not given to the LLM.</p>
        </div>
      ) : null}
      {row && sm && sm.state !== "recorded" && sm.state !== "failed" ? (
        <Notice testId="semantic-not-recorded">
          <Status s={sm.state === "missing" ? "MISSING" : "NOT_RECORDED"} /> {"reason" in sm ? sm.reason : ""}. No verdict is shown; a missing verdict is not a rejection.
        </Notice>
      ) : null}
      {sec?.state === "recorded" ? (
        <Btn small onClick={() => s.setTray("semanticTrack")} testId="browse-semantic">
          Browse the recorded LLM sample (independent track)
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
          ["in_generation_topB", "also in a top-200"],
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
        <Badge tone="sky">independent recorded track</Badge>
        <span className="text-slate-700">{kind === "structural" ? "S7 TransE scoring pool" : "LLM top-40 OMNIA+ traces"}</span>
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
                    {r.in_V1_topB ? <Badge tone="purple">in OMNIA+ top-200</Badge> : null}
                    {r.in_A0_topB ? <Badge tone="orange">in OMNIA top-200</Badge> : null}
                    {r.has_llm ? <Badge tone="emerald">LLM recorded</Badge> : null}
                  </>
                ) : (
                  <>
                    <Badge tone={r.verdict === "plausible" ? "emerald" : r.verdict === "implausible" ? "rose" : "yellow"}>{String(r.verdict ?? r.status)}</Badge>
                    <span>OMNIA+ #{String(r.v1_rank)}</span>
                    {r.has_structural ? <Badge tone="emerald">TransE recorded</Badge> : null}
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
