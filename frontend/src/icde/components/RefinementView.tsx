import { useMemo, useState } from "react";
import { type AdaptationListItem } from "../archiveTypes";
import { UI } from "../copy";
import { display, fmtInt, fmtNum, fmtSigned, isNum } from "../selectors";
import { useIcde } from "../store";
import { Badge, Btn, Kv, Notice, Segmented, Spinner, TripleText } from "./ui";

function recordLabel(r: AdaptationListItem) {
  const mode = typeof r.mode_requested === "string" ? r.mode_requested : r.id;
  return `${r.level === "aggregate" ? "[aggregate] " : ""}${r.seed !== undefined && r.seed !== null ? `seed ${r.seed} · ` : ""}${mode}${isNum(r.budget) ? ` · ${r.budget} reviews` : ""} · ΔAP ${fmtSigned(r.delta_ap_pp, 2, " pp")}`;
}

const MODE_TEXT: Record<string, string> = {
  distill: "Distillation",
  naive: "Naive update",
  replay: "Replay",
  accepted_only: "Accepted only",
  rejected_only: "Rejected only",
  matched_replay_only: "Matched replay only (control)",
  frozen: "Frozen model (control)",
};
/** "Distillation · 100 reviews · seed 42" for a per-triple run. */
function recordTitle(r: { mode_requested?: unknown; seed?: number | null; budget?: number | null }) {
  const m = typeof r.mode_requested === "string" ? MODE_TEXT[r.mode_requested] ?? r.mode_requested : "Recorded run";
  return [m, isNum(r.budget) ? `${r.budget} reviews` : null, isNum(r.seed) ? `seed ${r.seed}` : null].filter(Boolean).join(" · ");
}
const MODE_ORDER = ["distill", "naive", "replay", "accepted_only", "rejected_only", "matched_replay_only", "frozen"];
const modeOf = (r: AdaptationListItem) => (typeof r.mode_requested === "string" ? r.mode_requested : "");

/** ΔAP of each recorded per-triple run: modes × review budgets, one recorded seed at a time (controls included). */
function RunMatrix({ runs, seed }: { runs: AdaptationListItem[]; seed: number }) {
  const s = useIcde();
  const mine = runs.filter((r) => r.seed === seed);
  const budgets = [...new Set(mine.map((r) => r.budget).filter(isNum))].sort((a, b) => a - b);
  const modes = MODE_ORDER.filter((m) => mine.some((r) => modeOf(r) === m));
  const cell = (m: string, b: number) => mine.find((r) => modeOf(r) === m && r.budget === b) ?? null;
  return (
    <table className="w-full min-w-[22rem] text-[13px]" data-testid="run-matrix">
      <caption className="sr-only">Change in average precision (percentage points) per update mode and number of reviewed triples, seed {seed}</caption>
      <thead>
        <tr className="text-left text-[12px] text-slate-500">
          <th className="py-1 pr-2 font-medium">Update mode</th>
          {budgets.map((b) => (
            <th key={b} className="px-1 py-1 text-right font-medium">
              {b} reviews
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {modes.map((m) => (
          <tr key={m} className="border-t border-slate-100">
            <th scope="row" className="py-1 pr-2 text-left font-normal text-slate-800">
              {MODE_TEXT[m] ?? m}
            </th>
            {budgets.map((b) => {
              const r = cell(m, b);
              if (!r) return <td key={b} className="px-1 py-1 text-right text-slate-500">—</td>;
              const d = r.delta_ap_pp;
              const active = s.adaptId === r.id;
              return (
                <td key={b} className="px-1 py-0.5 text-right">
                  <button
                    type="button"
                    onClick={() => void s.selectRecord(r.id)}
                    aria-pressed={active}
                    className={`w-full rounded px-1.5 py-0.5 text-right tabular-nums ${active ? "ring-2 ring-blue-500" : "hover:bg-slate-100"} ${isNum(d) && d < 0 ? "text-rose-700" : isNum(d) && d > 0 ? "text-emerald-800" : "text-slate-600"}`}
                    data-testid={`run-${r.id}`}
                  >
                    {fmtSigned(d, 2)}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Refinement experiments: immutable recorded adaptation runs; the attendee's review never changes them. */
export function AdaptationView() {
  const s = useIcde();
  const list = s.adaptList.value?.records ?? [];
  const rec = s.adaptRecord.value;
  const perTriple = useMemo(() => list.filter((r) => r.level === "candidate" && r.family === "icde_corrected_disjoint_roles"), [list]);
  const seeds = useMemo(() => [...new Set(perTriple.map((r) => r.seed).filter(isNum))].sort((a, b) => a - b), [perTriple]);
  const [seed, setSeed] = useState<number | null>(null);
  const shownSeed = seed ?? seeds[0] ?? null;
  const historical = list.filter((r) => r.level === "candidate" && r.family !== "icde_corrected_disjoint_roles");
  const aggregates = list.filter((r) => r.level === "aggregate");
  const ds = s.adaptDataset ?? s.dataset;
  const back = s.adaptReturn === "summary" ? "Back to Knowledge Graph Refinement" : s.adaptReturn === "evaluation" ? "Back to Experimental Evaluation" : "Back";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="adaptation">
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">{UI.refinementExperimentsTitle}</h1>
            <p className="mt-0.5 text-[14px] text-slate-600">
              {ds} · {UI.recordedExperiment}
            </p>
          </div>
          <Btn onClick={s.closeAdaptation} testId="adaptation-back">
            {back}
          </Btn>
        </header>
        {s.adaptList.state === "loading" || s.adaptList.state === "idle" ? <Spinner label="Reading the recorded experiments…" /> : null}
        {s.adaptList.state === "error" ? <Notice tone="rose">{s.adaptList.error}</Notice> : null}
        {s.adaptList.state === "empty" || (s.adaptList.state === "ready" && !list.length) ? (
          <Notice testId="adaptation-empty">No refinement experiment was recorded for {ds}.</Notice>
        ) : null}
        {list.length ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <div className="space-y-4">
              {perTriple.length && shownSeed !== null ? (
                <section className="rounded-md border border-slate-200 bg-white p-3" aria-labelledby="runs-title">
                  <h2 id="runs-title" className="text-[15px] font-semibold text-slate-900">
                    Recorded runs on the test split
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-slate-600">Change in average precision (percentage points) after a TransE update from reviewed triples. Select a value to inspect the run.</p>
                  {seeds.length > 1 ? (
                    <div className="mt-2">
                      <Segmented small label="Seed" value={String(shownSeed)} onChange={(v) => setSeed(Number(v))} options={seeds.map((x) => ({ value: String(x), label: `Seed ${x}` }))} testId="seed-toggle" />
                    </div>
                  ) : null}
                  <div className="mt-2 overflow-x-auto">
                    <RunMatrix runs={perTriple} seed={shownSeed} />
                  </div>
                </section>
              ) : null}
              {aggregates.length ? (
                <section className="rounded-md border border-slate-200 bg-white p-3" aria-labelledby="agg-title" data-testid="aggregate-runs">
                  <h2 id="agg-title" className="text-[15px] font-semibold text-slate-900">
                    Development-split aggregates
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-slate-600">Selection and transfer analyses on the development split. They are not test results and are not combined with them.</p>
                  <ul className="mt-2 space-y-1">
                    {aggregates.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => void s.selectRecord(r.id)} aria-pressed={s.adaptId === r.id} className={`flex w-full items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-[13px] ${s.adaptId === r.id ? "bg-blue-50 ring-1 ring-blue-500" : "hover:bg-slate-50"}`}>
                          <span className="min-w-0 truncate">{r.family.includes("selection") ? "Selection lock" : `Transfer analysis · ${r.id.replace(/^v5-transfer-/, "")}`}</span>
                          <span className="shrink-0 tabular-nums">{fmtSigned(r.delta_ap_pp, 2, " pp")}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {historical.length ? (
                <details className="rounded-md border border-slate-200 bg-white p-3">
                  <summary className="cursor-pointer text-[13.5px] font-semibold text-slate-800">Earlier protocol ({historical.length} runs)</summary>
                  <ul className="mt-2 space-y-1">
                    {historical.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => void s.selectRecord(r.id)} aria-pressed={s.adaptId === r.id} className={`w-full rounded px-2 py-1 text-left text-[13px] ${s.adaptId === r.id ? "bg-blue-50 ring-1 ring-blue-500" : "hover:bg-slate-50"}`}>
                          {recordLabel(r)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
            <section className="min-w-0 rounded-md border border-slate-200 bg-white p-3" aria-label="Selected recorded run" data-testid="selected-run">
              {s.adaptRecord.state === "loading" ? <Spinner label="Reading the recorded run…" /> : null}
              {s.adaptRecord.state === "error" ? <Notice tone="rose">{s.adaptRecord.error}</Notice> : null}
              {rec ? <RecordView /> : s.adaptRecord.state === "idle" ? <p className="text-[13px] text-slate-600">Select a recorded run.</p> : null}
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function RecordView() {
  const s = useIcde();
  const r = s.adaptRecord.value!;
  const d = r.eval?.delta_ap_pp ?? null;
  const tone = !isNum(d) || Math.abs(d) < 1e-9 ? "slate" : d > 0 ? "emerald" : "rose";
  const toneCls = { slate: "border-slate-200 bg-slate-50", emerald: "border-emerald-200 bg-emerald-50", rose: "border-rose-200 bg-rose-50" }[tone];
  const [page, setPage] = useState(0);
  return (
    <div className="space-y-3" data-testid="record-view">
      <h2 className="text-[15px] font-semibold text-slate-900" data-testid="record-title">
        {r.level === "aggregate" ? (r.family.includes("selection") ? "Selection lock (development split)" : "Transfer analysis (development split)") : recordTitle(r)}
      </h2>
      <div className={`rounded-lg border p-3 ${toneCls}`} data-testid="record-ap">
        <div className="text-[12.5px] font-medium text-slate-700">Average precision on {r.eval?.split ?? "the evaluation split"}</div>
        {r.level === "candidate" ? (
          <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">
            {fmtNum(r.eval.ap_before, 4)} → {fmtNum(r.eval.ap_after, 4)} <span className="text-[15px]">({fmtSigned(d, 2, " pp")})</span>
          </div>
        ) : (
          <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">ΔAP {fmtSigned(d, 2, " pp")}</div>
        )}
        <div className="mt-0.5 text-[12.5px] text-slate-600">
          {isNum(r.eval?.n) ? `${fmtInt(r.eval.n)} triples (${fmtInt(r.eval.n_positive)} positive)` : "Aggregate value as recorded"}
          {r.eval?.ap_check ? " · recomputed from the recorded scores: matches" : ""}
        </div>
      </div>
      {isNum(r.budget) ? (
        <p className="text-[13px] text-slate-700" data-testid="record-batch">
          Update from {r.budget} reviewed triples ({r.n_accept ?? "—"} accepted, {r.n_reject ?? "—"} rejected){r.update_status ? ` · ${String(r.update_status).toLowerCase()}` : ""}.
        </p>
      ) : null}
      <details className="rounded-lg border border-slate-200 px-3 py-2 text-[12.5px]" data-testid="record-details">
        <summary className="cursor-pointer font-medium text-slate-700">Record details</summary>
        <div className="mt-1 space-y-0.5">
          <Kv k="mode" v={String(r.mode_requested ?? r.chosen_method ?? r.method ?? "—")} />
          <Kv k="seed" v={r.seed ?? "—"} />
          <Kv k="family" v={r.family} />
          <Kv k="start checkpoint" v={(r.start_checkpoint_sha256 ?? "—").slice(0, 12) + "…"} mono />
          <Kv k="source" v={<span title={r.source.split("::").pop()}>{r.source.split("::").pop()?.slice(-40)}</span>} />
          <Kv k="source sha256" v={r.source_sha256.slice(0, 12) + "…"} mono />
          {r.caveat ? <p className="pt-1 text-slate-600">Caveat (recorded): {r.caveat}</p> : null}
          {r.review_source ? <p className="text-slate-600">Review labels: {r.review_source}. Reviewed triples are disjoint from the probe set (overlap {r.review_probe_overlap ?? "—"}).</p> : null}
        </div>
      </details>
      {r.level === "aggregate" ? (
        <div className="space-y-1">
          <Notice tone="yellow">Candidate-level rows of this run are not in the local archive ({r.missing_reason}). Only the recorded aggregate is shown; no probe scores are inferred.</Notice>
          {r.methods ? (
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="font-medium">method</th>
                  <th className="font-medium">review seeds</th>
                  <th className="font-medium">mean ΔAP (pp)</th>
                  <th className="font-medium">mean Δcorrect@200</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(r.methods).map(([k, v]) => (
                  <tr key={k} className="border-t border-slate-100">
                    <td className="py-0.5">{k}</td>
                    <td>{v.review_seeds?.join(", ")}</td>
                    <td className={v.mean_delta_ap_pp < 0 ? "text-rose-700" : ""}>{fmtSigned(v.mean_delta_ap_pp, 2)}</td>
                    <td>{fmtSigned(v.mean_dc200 ?? null, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      ) : (
        <>
          <ProbeStats />
          <ProbeTable />
          {r.review_batch ? (
            <details className="rounded-lg border border-slate-200 p-2">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">Recorded review batch ({r.review_batch.length} labelled triples used for the update)</summary>
              <table className="mt-1 w-full text-xs">
                <tbody>
                  {r.review_batch.slice(page * 10, page * 10 + 10).map((b, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="py-0.5 pr-2">
                        <TripleText h={b.head} r={b.relation} t={b.tail} labels={b.labels} compact />
                      </td>
                      <td>
                        <Badge tone={b.label ? "emerald" : "rose"}>{b.label ? "positive" : "negative"}</Badge>
                      </td>
                      <td className="text-slate-600">{b.decision ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-1 flex justify-between text-xs">
                <Btn small disabled={!page} onClick={() => setPage(page - 1)}>
                  Previous
                </Btn>
                <span>
                  {page * 10 + 1}–{Math.min(r.review_batch.length, page * 10 + 10)} of {r.review_batch.length}
                </span>
                <Btn small disabled={(page + 1) * 10 >= r.review_batch.length} onClick={() => setPage(page + 1)}>
                  Next
                </Btn>
              </div>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

function ProbeStats() {
  const r = useIcde((s) => s.adaptRecord.value);
  const p = r?.probe_stats;
  if (!p) return null;
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2" data-testid="probe-stats">
      {(
        [
          ["Mean score change (all probes)", <span title={String(p.mean_delta)}>{fmtSigned(p.mean_delta, 4)}</span>],
          ["Positives / negatives", `${fmtSigned(p.mean_delta_positives, 4)} / ${fmtSigned(p.mean_delta_negatives, 4)}`],
          ["Pearson r (before, after)", <span title={String(p.pearson_before_after)}>{fmtNum(p.pearson_before_after, 6)}</span>],
          ["Ranks better / worse / scores unchanged", `${fmtInt(p.n_rank_improved)} / ${fmtInt(p.n_rank_worse)} / ${fmtInt(p.n_unchanged)}`],
        ] as const
      ).map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-slate-500">{k}</dt>
          <dd className="font-medium tabular-nums text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProbeTable() {
  const s = useIcde();
  const p = s.probes.value;
  const q = s.probeQuery;
  return (
    <div className="rounded-lg border border-slate-200 p-2" data-testid="probe-table">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-700">Fixed unreviewed probes: recorded score before → after</span>
        <select aria-label="Probe order" value={q.sort} onChange={(e) => void s.loadProbes({ sort: e.target.value, offset: 0 })} className="rounded border border-slate-300 px-1 py-0.5">
          <option value="abs_delta">largest |change|</option>
          <option value="delta_desc">largest increase</option>
          <option value="delta_asc">largest decrease</option>
          <option value="rank_before">rank before</option>
        </select>
        <select aria-label="Probe label" value={q.label} onChange={(e) => void s.loadProbes({ label: e.target.value, offset: 0 })} className="rounded border border-slate-300 px-1 py-0.5">
          <option value="all">all labels</option>
          <option value="pos">positives</option>
          <option value="neg">negatives</option>
        </select>
      </div>
      {s.probes.state === "loading" ? <Spinner label="Reading recorded probe scores…" /> : null}
      {p ? (
        <>
          <SlopeChart rows={p.rows} />
          <table className="mt-1 w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="font-medium">probe triple</th>
                <th className="font-medium">label</th>
                <th className="font-medium">score before → after</th>
                <th className="font-medium">rank before → after</th>
              </tr>
            </thead>
            <tbody>
              {p.rows.map((x, i) => (
                <tr key={i} className="border-t border-slate-100 align-top">
                  <td className="py-0.5 pr-2">
                    <TripleText h={x.head} r={x.relation} t={x.tail} labels={x.labels} compact />
                  </td>
                  <td>
                    <Badge tone={x.label ? "emerald" : "rose"}>{x.label ? "pos" : "neg"}</Badge>
                  </td>
                  <td className="tabular-nums">
                    {fmtNum(x.score_before, 4)} → {fmtNum(x.score_after, 4)} <span className={x.delta > 0 ? "text-emerald-700" : x.delta < 0 ? "text-rose-700" : ""}>({fmtSigned(x.delta, 4)})</span>
                  </td>
                  <td className="tabular-nums">
                    {fmtInt(x.rank_before)} → {fmtInt(x.rank_after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
            <Btn small disabled={!q.offset} onClick={() => void s.loadProbes({ offset: Math.max(0, q.offset - 20) })}>
              Previous
            </Btn>
            <span>
              {q.offset + 1}–{q.offset + p.rows.length} of {fmtInt(p.total)} · {p.rank_note}
            </span>
            <Btn small disabled={p.next_offset === null} onClick={() => void s.loadProbes({ offset: p.next_offset ?? 0 })}>
              Next
            </Btn>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Rank before → after for the listed probes (lower rank number = more plausible). */
function SlopeChart({ rows }: { rows: { rank_before: number; rank_after: number; label: number; head: string; tail: string; labels: { head: string | null; tail: string | null } }[] }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.flatMap((r) => [r.rank_before, r.rank_after]));
  const H = 120;
  const y = (v: number) => 8 + (v / max) * (H - 16);
  return (
    <svg viewBox={`0 0 320 ${H}`} className="h-32 w-full max-w-md" role="img" aria-label="Rank before and after the recorded update for the listed probes">
      <text x="8" y="10" fontSize="9" fill="#64748b">
        rank before
      </text>
      <text x="250" y="10" fontSize="9" fill="#64748b">
        rank after
      </text>
      <line x1="60" y1="6" x2="60" y2={H - 4} stroke="#cbd5e1" />
      <line x1="260" y1="6" x2="260" y2={H - 4} stroke="#cbd5e1" />
      {rows.map((r, i) => (
        <g key={i}>
          <title>{`${display(r.head, r.labels.head)} → ${display(r.tail, r.labels.tail)}: ${r.rank_before} → ${r.rank_after}`}</title>
          <line x1="60" y1={y(r.rank_before)} x2="260" y2={y(r.rank_after)} stroke={r.rank_after < r.rank_before ? "#059669" : r.rank_after > r.rank_before ? "#e11d48" : "#94a3b8"} strokeWidth="1.4" opacity="0.8" />
          <circle cx="60" cy={y(r.rank_before)} r="2.2" fill={r.label ? "#059669" : "#e11d48"} />
          <circle cx="260" cy={y(r.rank_after)} r="2.2" fill={r.label ? "#059669" : "#e11d48"} />
        </g>
      ))}
    </svg>
  );
}
