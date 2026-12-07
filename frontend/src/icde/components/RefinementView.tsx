import { useMemo, useState } from "react";
import { tripleKey, type AdaptationListItem } from "../archiveTypes";
import { display, fmtInt, fmtNum, fmtSigned, isNum } from "../selectors";
import { useIcde } from "../store";
import { Badge, Btn, Kv, Notice, Segmented, Spinner, Status, TripleText } from "./ui";

/** The attendee's review session: decisions, refined knowledge graph overlay, undo/reset/export. No model changes. */
export function SessionPanel() {
  const s = useIcde();
  const se = s.session;
  const [confirmReset, setConfirmReset] = useState(false);
  if (s.sessionState === "loading" || (!se && s.sessionState === "idle")) return <Spinner label="Opening your review session…" />;
  if (!se)
    return (
      <Notice tone="rose">
        Session unavailable: {s.sessionError}{" "}
        <button type="button" className="underline" onClick={() => void s.newSession()}>
          retry
        </button>
      </Notice>
    );
  const o = se.overlay;
  const inScope = new Set(Object.keys(s.rowsByKey));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="session-panel">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[13px] text-slate-800" data-testid="session-counts">
          {o.counts.decisions} decision(s) · <strong>{o.counts.unique_added}</strong> relationship(s) added to your graph · {o.counts.rejected} rejected · {o.counts.uncertain} uncertain
        </span>
        <Btn small variant="primary" onClick={s.openSummary} disabled={!s.committed} testId="session-open-summary" title={s.committed ? "Original vs refined knowledge graph and OMNIA vs OMNIA+ for this region" : "Confirm a region with Explore candidate triples first"}>
          View completion summary
        </Btn>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Segmented
          small
          label="Graph view"
          value={s.graphMode}
          onChange={(v) => s.setDisplay({ graphMode: v })}
          options={[
            { value: "before", label: "Original only" },
            { value: "candidates", label: "With proposals" },
            { value: "review", label: "Review overlay" },
            { value: "refined", label: "Refined graph" },
          ]}
          testId="graph-mode"
        />
        <Btn small disabled={!se.can_undo || s.pendingWrite} onClick={() => void s.undo()} testId="undo">
          Undo
        </Btn>
        {confirmReset ? (
          <>
            <Btn small variant="danger" onClick={() => (setConfirmReset(false), void s.resetSession())} testId="reset-confirm">
              Confirm reset
            </Btn>
            <Btn small variant="ghost" onClick={() => setConfirmReset(false)}>
              Keep
            </Btn>
          </>
        ) : (
          <Btn small variant="danger" disabled={!se.decisions.length || s.pendingWrite} onClick={() => setConfirmReset(true)} testId="reset-session">
            Reset session…
          </Btn>
        )}
        <details className="relative text-xs" data-testid="session-more">
          <summary className="cursor-pointer select-none px-1 text-slate-600 underline">More</summary>
          <div className="absolute left-0 z-20 mt-1 flex w-56 flex-col gap-1 rounded-md border border-slate-200 bg-white p-2 shadow-lg">
            <Btn small onClick={() => void s.exportSession("json")} testId="export-json" title="Download this session's decisions (owner only)">
              Export decisions (JSON)
            </Btn>
            <Btn small onClick={() => void s.exportSession("csv")} testId="export-csv" title="Download this session's decisions (owner only)">
              Export decisions (CSV)
            </Btn>
            <Btn small variant="ghost" onClick={() => void s.newSession()} title="Start an empty session in this tab">
              New session
            </Btn>
            <Btn small variant="ghost" onClick={() => void s.resumeLastSession()} title="Reattach to the last session used in this browser for this dataset">
              Resume last session
            </Btn>
            <span className="text-[11px] text-slate-500">Session revision {se.revision}</span>
          </div>
        </details>
      </div>
      {s.sessionError ? <Notice tone="rose">{s.sessionError}</Notice> : null}
      <p className="text-[11px] text-slate-600">
        Your refined graph = the original graph plus the relationships you accepted or corrected. Rejecting a proposal removes nothing from the original graph. Recorded results are unchanged.
      </p>
      {o.corrections_already_observed.length ? <Notice tone="yellow">{o.corrections_already_observed.length} correction(s) target an already observed triple: nothing was added for them.</Notice> : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {se.decisions.length === 0 ? (
          <Notice>No decision yet. Select a candidate and use Accept, Reject, Uncertain or Correct in the Details panel.</Notice>
        ) : (
          <table className="w-full text-xs" data-testid="decisions">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-1 font-medium">Triple</th>
                <th className="font-medium">Decision</th>
                <th className="font-medium">Correction / note</th>
              </tr>
            </thead>
            <tbody>
              {[...se.decisions].reverse().map((d) => {
                const k = tripleKey(...d.triple);
                return (
                  <tr key={k} className="border-t border-slate-100 align-top">
                    <td className="py-1 pr-2">
                      <button type="button" className="text-left hover:underline" onClick={() => void s.selectCandidate(k, "session")}>
                        <TripleText h={d.triple[0]} r={d.triple[1]} t={d.triple[2]} labels={s.rowsByKey[k]?.labels} compact />
                      </button>
                      {!inScope.has(k) ? <div className="text-[10.5px] text-slate-500">outside the current region list</div> : null}
                    </td>
                    <td>
                      <Badge tone={d.decision === "accept" ? "emerald" : d.decision === "reject" ? "rose" : d.decision === "correct" ? "purple" : "yellow"}>{d.decision}</Badge>
                    </td>
                    <td className="text-slate-600">
                      {d.corrected ? <span className="font-mono text-[11px]">→ ({d.corrected.join(", ")}) attendee-confirmed</span> : null}
                      {d.note ? <div>{d.note}</div> : null}
                      {d.warnings?.length ? <div className="text-amber-700">{d.warnings.join(" ")}</div> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const FAMILY_ORDER = ["icde_corrected_disjoint_roles", "transe_feedback_repro_v2 (historical)", "feedback_update_v4 calibrated_signed (V5 selection lock)", "feedback_update_v4 calibrated_signed (V5 transfer analysis)"];
function recordLabel(r: AdaptationListItem) {
  const mode = typeof r.mode_requested === "string" ? r.mode_requested : r.id;
  return `${r.level === "aggregate" ? "[aggregate] " : ""}${r.seed !== undefined && r.seed !== null ? `seed ${r.seed} · ` : ""}${mode}${isNum(r.budget) ? ` · ${r.budget} reviews` : ""} · ΔAP ${fmtSigned(r.delta_ap_pp, 2, " pp")}`;
}

/** Immutable recorded adaptation runs from HPC; attendee decisions never change them. */
export function AdaptationPanel() {
  const s = useIcde();
  const list = s.adaptList.value?.records ?? [];
  const rec = s.adaptRecord.value;
  const groups = useMemo(() => {
    const m = new Map<string, AdaptationListItem[]>();
    for (const r of list) m.set(r.family, [...(m.get(r.family) ?? []), r]);
    return [...m.entries()].sort((a, b) => FAMILY_ORDER.indexOf(a[0]) - FAMILY_ORDER.indexOf(b[0]));
  }, [list]);
  if (s.adaptList.state === "loading" || s.adaptList.state === "idle") return <Spinner label="Reading recorded adaptation runs…" />;
  if (s.adaptList.state === "error") return <Notice tone="rose">{s.adaptList.error}</Notice>;
  if (!list.length) {
    return (
      <Notice testId="adaptation-empty">
        No recorded adaptation runs for <strong>{s.dataset}</strong>. This archive includes adaptation playback for <strong>CoDEx-M</strong> only (36 runs). Your session reviews never train a model.
      </Notice>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto" data-testid="adaptation">
      <Notice tone="sky">
        <strong>Recorded feedback experiment (HPC).</strong> Previously executed CoDEx-M TransE updates from labelled review batches. Your current session decisions do not produce or change these records; nothing is trained here.
      </Notice>
      <label className="text-xs text-slate-700">
        Archived run{" "}
        <select value={s.adaptId ?? ""} onChange={(e) => void s.selectRecord(e.target.value)} className="ml-1 max-w-full rounded border border-slate-300 px-1 py-0.5 text-xs" data-testid="record-select" aria-label="Recorded adaptation run">
          {groups.map(([fam, rs]) => (
            <optgroup key={fam} label={fam}>
              {rs.map((r) => (
                <option key={r.id} value={r.id}>
                  {recordLabel(r)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {s.adaptRecord.state === "loading" ? <Spinner label="Loading the recorded run…" /> : null}
      {s.adaptRecord.state === "error" ? <Notice tone="rose">{s.adaptRecord.error}</Notice> : null}
      {rec ? <RecordView /> : null}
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
    <div className="space-y-2" data-testid="record-view">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className={`rounded-lg border p-2 ${toneCls}`} data-testid="record-ap">
          <div className="text-[11px] font-semibold uppercase text-slate-600">AP on {r.eval?.split ?? "evaluation split"}</div>
          {r.level === "candidate" ? (
            <div className="text-base font-semibold text-slate-900">
              {fmtNum(r.eval.ap_before, 4)} → {fmtNum(r.eval.ap_after, 4)} ({fmtSigned(d, 2, " pp")})
            </div>
          ) : (
            <div className="text-base font-semibold text-slate-900">ΔAP {fmtSigned(d, 2, " pp")}</div>
          )}
          <div className="text-[11px] text-slate-600">
            {isNum(r.eval?.n) ? `${fmtInt(r.eval.n)} triples (${fmtInt(r.eval.n_positive)} positive)` : "aggregate value as recorded"}
            {r.eval?.ap_check ? " · AP recomputed from recorded scores: matches" : ""}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 p-2 text-xs">
          <Kv k="mode" v={String(r.mode_requested ?? r.chosen_method ?? r.method ?? "—")} />
          <Kv k="review batch" v={isNum(r.budget) ? `${r.budget} (${r.n_accept ?? "—"} accept / ${r.n_reject ?? "—"} reject)` : "—"} />
          <Kv k="seed" v={r.seed ?? "—"} />
          <Kv k="update" v={r.update_status ?? (r.level === "aggregate" ? "aggregate record" : "—")} />
        </div>
        <div className="rounded-lg border border-slate-200 p-2 text-xs">
          <Kv k="family" v={r.family} />
          <Kv k="start checkpoint" v={(r.start_checkpoint_sha256 ?? "—").slice(0, 12) + "…"} mono />
          <Kv k="source" v={<span title={r.source}>{r.source.split("::").pop()?.slice(-40)}</span>} />
          <Kv k="source sha256" v={r.source_sha256.slice(0, 12) + "…"} mono />
        </div>
      </div>
      {r.caveat ? <p className="text-[11px] text-slate-600">Caveat (recorded): {r.caveat}</p> : null}
      {r.review_source ? <p className="text-[11px] text-slate-600">Review labels: {r.review_source}. Reviewed triples are disjoint from the probe set (overlap {r.review_probe_overlap ?? "—"}).</p> : null}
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
    <div className="grid gap-2 text-xs sm:grid-cols-4" data-testid="probe-stats">
      <Kv k="mean score change (all probes)" v={<span title={String(p.mean_delta)}>{fmtSigned(p.mean_delta, 4)}</span>} />
      <Kv k="positives / negatives" v={`${fmtSigned(p.mean_delta_positives, 4)} / ${fmtSigned(p.mean_delta_negatives, 4)}`} />
      <Kv k="Pearson r (before, after)" v={<span title={String(p.pearson_before_after)}>{fmtNum(p.pearson_before_after, 6)}</span>} />
      <Kv k="ranks better / worse / scores unchanged" v={`${fmtInt(p.n_rank_improved)} / ${fmtInt(p.n_rank_worse)} / ${fmtInt(p.n_unchanged)}`} />
    </div>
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

/** S7 graph-regeneration track: simulated oracle labels, fixed evaluation pool. Not embedding adaptation. */
export function S7Panel() {
  const s = useIcde();
  const t = s.detailDs.value?.section.s7_track as Record<string, unknown> | undefined;
  if (!t || t.state !== "recorded")
    return (
      <Notice tone="yellow" testId="s7-panel">
        <Status s="MISSING" /> The S7 artifacts of {s.dataset} are missing in the campaign: shown as missing, not zero.
      </Notice>
    );
  const regen = (t.regeneration ?? {}) as Record<string, unknown>;
  return (
    <div className="space-y-2 text-xs" data-testid="s7-panel">
      <Notice tone="sky">Archived graph-regeneration experiment with <strong>simulated</strong> reviewer labels ({String(t.oracle)}); the residual re-ranker was {String(t.residual_status)}. It is not the TransE adaptation shown in “Recorded adaptation”.</Notice>
      <Kv k="S7 run" v={String(t.run_id)} mono />
      <Kv k="held-out hits in top-200, before → after" v={`${String(t.test_hits_topB_before)} → ${String(t.test_hits_topB_after)}`} />
      <Kv k="reviews resolved (simulated)" v={String(t.n_resolved)} />
      <Kv k="accepted edges / new reachable / new known hits" v={`${String(regen.accepted_edges ?? "—")} / ${String(regen.new_reachable ?? "—")} / ${String(regen.new_known_hits ?? "—")}`} />
      <Kv k="matched control" v={String(regen.matched_control ?? "—")} />
    </div>
  );
}
