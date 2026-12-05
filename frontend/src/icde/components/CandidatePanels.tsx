import { useEffect, useState } from "react";
import { archiveApi } from "../archiveApi";
import { tripleKey, type ArchivedRow, type CandidateDetail, type Decision } from "../archiveTypes";
import { display, fmtInt, fmtNum, isNum, loadedObserved, MEMBERSHIP_TEXT, rankText } from "../selectors";
import { filteredRows, useIcde } from "../store";
import { useGraphUi } from "./IcdeGraph";
import { Badge, Btn, Card, IdLine, Kv, Name, Notice, Segmented, Spinner, Status, TripleText } from "./ui";

export const MEMBERSHIP_TONE: Record<string, string> = { both: "blue", omnia: "orange", omniaPlus: "purple", outside_topB: "slate", unknown: "yellow" };
const MEMBERSHIP_SHORT: Record<string, string> = { both: "both top-200", omnia: "OMNIA only", omniaPlus: "OMNIA+ only", outside_topB: "stored pool only", unknown: "unknown" };

export function SourceSupport({ r }: { r: Pick<ArchivedRow, "source_support"> }) {
  const { l0, l1 } = r.source_support;
  const t = l0 && l1 ? "L0+L1" : l1 ? "L1" : l0 ? "L0" : "—";
  return (
    <Badge tone="slate" title="Generator sources recorded by the run (L0 = OMNIA clustering, L1 = path rule). This is provenance, not method membership.">
      source {t}
    </Badge>
  );
}

function decisionOf(key: string) {
  const s = useIcde.getState().session;
  return s?.decisions.find((d) => tripleKey(...d.triple) === key)?.decision ?? null;
}

export function CandidateList() {
  const s = useIcde();
  const page = s.cand.value;
  const rows = filteredRows(s);
  const sel = s.selectedKey;
  useEffect(() => {
    if (!sel) return;
    document.querySelector(`[data-key="${CSS.escape(sel)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  if (!s.committed) {
    return <Notice>Choose a region on the left and press <strong>Show archived candidates</strong>. The graph stays explorable without it.</Notice>;
  }
  if (s.cand.state === "loading") return <Spinner label="Reading archived candidates for the loaded scope…" />;
  if (s.cand.state === "error")
    return (
      <Notice tone="rose" live="polite">
        {s.cand.error}{" "}
        <button type="button" className="underline" onClick={() => void s.loadCandidates(s.candOffset)}>
          retry
        </button>
      </Notice>
    );
  if (!page) return null;
  const c = page.counts;
  const f = s.filters;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="candidate-list">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          small
          label="Method"
          value={s.method}
          onChange={s.setMethod}
          options={[
            { value: "compare", label: "Compare" },
            { value: "A0", label: "OMNIA" },
            { value: "V1", label: "OMNIA+" },
          ]}
          testId="method"
        />
        <span className="text-xs text-slate-600" data-testid="candidate-counts">
          Matching archived rows: <strong>{fmtInt(page.total)}</strong>
          {typeof page.scope_total_unfiltered === "number" && page.scope_total_unfiltered !== page.total ? ` of ${fmtInt(page.scope_total_unfiltered)} in scope` : ""}
          {" · "}scope membership both {c.both} · OMNIA only {c.omnia_only} · OMNIA+ only {c.omnia_plus_only}
          {c.outside_topB ? ` · outside top-200 ${c.outside_topB}` : ""} · page {rows.length}/{page.rows.length}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="candidate-filters">
        <select aria-label="Membership filter" value={f.membership} onChange={(e) => s.setFilters({ membership: e.target.value as typeof f.membership })} className="rounded border border-slate-300 px-1 py-0.5">
          <option value="all">any membership</option>
          <option value="both">both top-200</option>
          <option value="omnia">OMNIA only</option>
          <option value="omniaPlus">OMNIA+ only</option>
          <option value="outside_topB">outside top-200</option>
        </select>
        <select aria-label="Arm filter" value={f.arm} onChange={(e) => s.setFilters({ arm: e.target.value as typeof f.arm })} className="rounded border border-slate-300 px-1 py-0.5">
          <option value="any">any arm</option>
          <option value="A0">OMNIA (A0)</option>
          <option value="V1">OMNIA+ (V1)</option>
          <option value="RULE">rule-supported</option>
        </select>
        <select aria-label="Source support filter" value={f.source} onChange={(e) => s.setFilters({ source: e.target.value as typeof f.source })} className="rounded border border-slate-300 px-1 py-0.5">
          <option value="all">any source (page)</option>
          <option value="l0">L0 only</option>
          <option value="l1">L1 only</option>
          <option value="both">L0+L1</option>
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={f.structural} onChange={(e) => s.setFilters({ structural: e.target.checked })} /> TransE recorded
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={f.semantic} onChange={(e) => s.setFilters({ semantic: e.target.checked })} /> LLM recorded
        </label>
        <select aria-label="Review filter" value={f.review} onChange={(e) => s.setFilters({ review: e.target.value as typeof f.review })} className="rounded border border-slate-300 px-1 py-0.5">
          <option value="all">any review state</option>
          <option value="undecided">not reviewed</option>
          <option value="decided">reviewed</option>
        </select>
        <input value={f.text} onChange={(e) => s.setFilters({ text: e.target.value })} onBlur={() => {
            if (!s.committed) return;
            void s.loadOverlay();
            void s.loadCandidates(0);
          }} placeholder="search ids/labels" aria-label="Filter candidates by text" className="w-32 rounded border border-slate-300 px-1.5 py-0.5" />
        {f.touching ? (
          <Badge tone="sky">
            touching {display(f.touching, null)}{" "}
            <button type="button" aria-label="Clear entity filter" onClick={() => s.setFilters({ touching: null })}>
              ✕
            </button>
          </Badge>
        ) : null}
      </div>
      {page.total === 0 ? (
        <Notice>
          The archive has no {page.population === "global_topB" ? "top-200" : "stored-pool"} candidate for this scope and policy. Widen the scope (more seeds, “head or tail”, displayed nodes) or switch to the stored pool. This is the recorded outcome, not a statement that OMNIA cannot find facts here.
        </Notice>
      ) : null}
      <ol className="min-h-0 flex-1 space-y-1 overflow-auto pr-1" aria-label="Archived candidates">
        {rows.map((r) => {
          const d = decisionOf(r.key);
          const active = sel === r.key;
          return (
            <li key={r.key} data-key={r.key}>
              <button
                type="button"
                data-testid="candidate-row"
                aria-pressed={active}
                onClick={() => void s.selectCandidate(r.key, "generation")}
                className={`w-full rounded-lg border px-2.5 py-1.5 text-left ${active ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
              >
                <TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} />
                <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
                  <Badge tone={MEMBERSHIP_TONE[r.membership]} title={MEMBERSHIP_TEXT[r.membership]}>
                    {MEMBERSHIP_SHORT[r.membership]}
                  </Badge>
                  <span>OMNIA {rankText(r, "A0")}</span>
                  <span>·</span>
                  <span>OMNIA+ {rankText(r, "V1")}</span>
                  <SourceSupport r={r} />
                  {r.structural.state === "recorded" ? <Badge tone="emerald">TransE recorded</Badge> : null}
                  {r.semantic.state === "recorded" ? <Badge tone="emerald">LLM recorded</Badge> : null}
                  {d ? <Badge tone="purple">your review: {d}</Badge> : null}
                </div>
              </button>
            </li>
          );
        })}
      </ol>
      {page.total > page.limit ? (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <Btn small disabled={page.offset === 0} onClick={() => void s.loadCandidates(Math.max(0, page.offset - page.limit))}>
            Previous page
          </Btn>
          <span>
            rows {page.offset + 1}–{page.offset + page.rows.length} of {page.total} ({s.method === "compare" ? "ordered by best archived rank" : `ordered by ${s.method === "A0" ? "OMNIA" : "OMNIA+"} archived rank`})
          </span>
          <Btn small disabled={page.next_offset === null} onClick={() => page.next_offset !== null && void s.loadCandidates(page.next_offset)} testId="candidates-next">
            Next page
          </Btn>
        </div>
      ) : null}
    </div>
  );
}

/** Selected candidate: membership, recorded ranks, recorded rule and reconstructed observed support. */
export function EvidencePanel() {
  const s = useIcde();
  const key = s.selectedKey;
  if (!key) return <Notice>Select a candidate in the list or a dashed edge in the graph.</Notice>;
  const row = s.rowsByKey[key];
  const det = s.detail.key === key ? s.detail : null;
  const d = det?.value ?? null;
  const obs = d ? d.observed_in_training_graph : undefined;
  return (
    <div className="space-y-2" data-testid="provenance">
      <SelectionHeader />
      {row ? (
        <>
          <div className="flex flex-wrap items-center gap-1">
            <Badge tone={MEMBERSHIP_TONE[row.membership]}>{MEMBERSHIP_TEXT[row.membership]}</Badge>
            <SourceSupport r={row} />
            {obs === undefined ? <Badge tone="slate">training membership: checking…</Badge> : obs === true ? <Badge tone="rose">already observed in training graph</Badge> : obs === false ? <Badge tone="slate">not in training graph (verified)</Badge> : <Badge tone="yellow">ids not in training vocabulary</Badge>}
          </div>
          <div className="rounded-lg border border-slate-200 p-2">
            <div className="mb-1 text-xs font-semibold text-slate-700">Archived ranking (seed {String(s.detailDs.value?.section.run?.seed ?? "—")}, B={String(s.detailDs.value?.section.run?.B ?? "—")})</div>
            <Kv k="OMNIA (A0)" v={rankText(row, "A0")} />
            <Kv k="OMNIA+ (V1)" v={rankText(row, "V1")} />
            {d?.arms_full ? (
              <details className="mt-1 text-[11px] text-slate-600">
                <summary className="cursor-pointer">Recorded rows and artifacts</summary>
                {Object.entries(d.arms_full).map(([arm, a]) => (
                  <div key={arm} className="mt-1 rounded border border-slate-100 p-1">
                    <Kv k={`${arm} run`} v={a.run_id ?? "—"} mono />
                    <Kv k="rank score (generation ranking, not a probability)" v={fmtNum(a.rank_score, 4)} />
                    <Kv k="top-B / pool rank" v={`${a.topB_rank ?? "—"} / ${a.pool_rank ?? "—"}`} />
                    <Kv k="file row" v={`${a.artifact.file} · ${a.artifact.row_id}`} mono />
                    <Kv k="file sha256" v={(a.artifact.sha256 ?? "").slice(0, 16) + "…"} mono />
                  </div>
                ))}
              </details>
            ) : null}
          </div>
        </>
      ) : null}
      {!det || det.state === "loading" ? <Spinner label="Loading recorded evidence…" /> : null}
      {det?.state === "error" ? (
        <Notice tone="rose">
          {det.error}{" "}
          <button type="button" className="underline" onClick={() => void s.selectCandidate(key, s.selectionOrigin)}>
            retry
          </button>
        </Notice>
      ) : null}
      {d ? <EvidenceCards d={d} /> : null}
      <DecisionBar />
    </div>
  );
}

function EvidenceCards({ d }: { d: CandidateDetail }) {
  const s = useIcde();
  const rl = (r: string) => display(r, d.relation_labels[r] ?? null);
  const el = (e: string) => display(e, d.entity_labels[e] ?? null);
  const rule = d.rule_evidence.recorded;
  const paths = d.rule_evidence.observed_paths;
  const cl = d.cluster_evidence;
  const [showAll, setShowAll] = useState(false);
  const focusOn = (src: "rule" | "cluster", i: number) => s.focus?.source === src && s.focus.index === i && s.focus.key === d.key;
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-slate-700">Why was it proposed?</div>
      {rule && !rule.malformed ? (
        <div className="rounded-lg border border-purple-200 bg-purple-50/50 p-2" data-testid="rule-evidence">
          <div className="text-xs font-semibold text-purple-900">L1 path rule (recorded by the run)</div>
          <p className="mt-0.5 text-[12.5px] text-slate-800">
            x —{rl(rule.body![0])}→ z —{rl(rule.body![1])}→ y ⇒ x —{rl(rule.head!)}→ y
          </p>
          <p className="text-[11px] text-slate-600">
            confidence {fmtNum(rule.confidence, 3)} · support {fmtInt(rule.support)} (as recorded). A statistical pattern in the training graph, not a probability that this triple is true.
          </p>
          {paths && paths.total > 0 ? (
            <ul className="mt-1 space-y-1">
              {(showAll ? paths.paths : paths.paths.slice(0, 3)).map((p, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-1 text-[12px]">
                  <span>
                    {el(p.edges[0][0])} → <strong>{el(p.bridge)}</strong> → {el(p.edges[1][2])}
                    {p.bridge_hub ? <Badge tone="yellow" title="The generator skipped bridges with in-degree × out-degree > 2,500; this observed path may not have been used.">hub bridge</Badge> : null}
                  </span>
                  <Btn small pressed={focusOn("rule", i)} onClick={() => (focusOn("rule", i) ? s.clearFocus() : s.focusEvidence("rule", i))} testId={`focus-rule-${i}`}>
                    {focusOn("rule", i) ? "Unfocus" : "Focus on graph"}
                  </Btn>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[11px] text-slate-600">No observed path for this rule body was found in the training graph.</p>
          )}
          {paths ? (
            <p className="mt-1 text-[11px] text-slate-500">
              Observed support (reconstructed): {paths.total} path(s){paths.total > 3 && !showAll ? " · " : ""}
              {paths.total > 3 && !showAll ? (
                <button type="button" className="underline" onClick={() => setShowAll(true)}>
                  show {Math.min(paths.paths.length, paths.total)} listed
                </button>
              ) : null}
              {paths.total > paths.paths.length ? ` (first ${paths.paths.length} listed)` : ""}
            </p>
          ) : null}
        </div>
      ) : rule?.malformed ? (
        <Notice tone="yellow">Recorded rule id “{rule.id}” is malformed; shown raw, not interpreted.</Notice>
      ) : null}
      {cl.status !== "not_applicable" ? (
        <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2" data-testid="cluster-evidence">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-sky-900">L0 relation–tail pattern support</span>
            <Status s="RECONSTRUCTED" />
          </div>
          <p className="text-[11px] text-slate-600">
            recorded rt_freq {fmtNum(d.cluster_evidence.rt_freq_recorded, 0)} · {cl.heads_with_rt ?? 0} head(s) already have ({rl(d.relation)}, {el(d.tail)}); {cl.with_shared_pattern ?? 0} of {cl.heads_checked ?? 0} checked share another pattern with {el(d.head)}. The run did not save cluster membership.
          </p>
          <ul className="mt-1 space-y-1">
            {cl.witnesses.slice(0, 3).map((w, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-1 text-[12px]">
                <span>
                  {el(d.head)} and <strong>{el(w.head)}</strong> share {rl(w.shared[0][0])} → {el(w.shared[0][1])}
                  {w.n_shared > 1 ? ` (+${w.n_shared - 1})` : ""}; {el(w.head)} has {rl(d.relation)} → {el(d.tail)}
                </span>
                <Btn small pressed={focusOn("cluster", i)} onClick={() => (focusOn("cluster", i) ? s.clearFocus() : s.focusEvidence("cluster", i))} testId={`focus-cluster-${i}`}>
                  {focusOn("cluster", i) ? "Unfocus" : "Focus on graph"}
                </Btn>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!rule && cl.status === "not_applicable" ? <Notice>No recorded rule and no L0 source for this row.</Notice> : null}
    </div>
  );
}

function SelectionHeader() {
  const s = useIcde();
  const key = s.selectedKey!;
  const row = s.rowsByKey[key];
  const [h, r, t] = JSON.parse(key) as [string, string, string];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1">
        {s.selectionOrigin !== "generation" ? <Badge tone="sky">from {s.selectionOrigin === "structuralTrack" ? "recorded TransE sample" : s.selectionOrigin === "semanticTrack" ? "recorded LLM sample" : s.selectionOrigin}</Badge> : null}
        {s.returnKey ? (
          <button type="button" className="text-xs text-blue-700 underline" onClick={s.backToSelection} data-testid="back-to-selection">
            ← back to the candidate selected before
          </button>
        ) : null}
      </div>
      <div className="text-[14px] leading-snug" data-testid="selected-triple">
        <TripleText h={h} r={r} t={t} labels={row?.labels ?? null} />
      </div>
      <IdLine h={h} r={r} t={t} />
    </div>
  );
}

/** Review of the selected candidate. The draft is keyed by session and candidate, never carried over. */
export function DecisionBar() {
  const s = useIcde();
  const key = s.selectedKey;
  const draftKey = `${s.session?.id}|${key}`;
  const [note, setNote] = useState("");
  const [corr, setCorr] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    setNote("");
    setCorr(null);
    setMsg(null);
  }, [draftKey]);
  if (!key) return null;
  const triple = JSON.parse(key) as string[];
  const current = s.session?.decisions.find((d) => tripleKey(...d.triple) === key);
  const observed = s.detail.key === key ? s.detail.value?.observed_in_training_graph : undefined;
  const can = Boolean(s.session) && !s.pendingWrite && observed === false;
  const go = async (d: Decision) => {
    setMsg(null);
    const ok = await s.decide(triple, d, d === "correct" ? corr : null, note);
    if (ok) {
      setMsg(`Saved: ${d}. ${useIcde.getState().session?.warnings?.join(" ") ?? ""}`);
      setNote("");
      if (d === "correct") setCorr(null);
    }
  };
  return (
    <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2" data-testid="decision-bar">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">Your review (this session only)</span>
        {current ? <Badge tone="purple">current: {current.decision}</Badge> : null}
      </div>
      {!s.session ? <p className="text-[11px] text-slate-600">{s.sessionState === "error" ? `Session unavailable: ${s.sessionError}` : "Opening a review session…"}</p> : null}
      {observed === true ? <p className="text-[11px] text-rose-700">This triple is already observed in the training graph; it is not a prediction to review.</p> : null}
      <div className="flex flex-wrap gap-1">
        <Btn small disabled={!can} onClick={() => void go("accept")} testId="decide-accept">
          Accept
        </Btn>
        <Btn small disabled={!can} onClick={() => void go("reject")} testId="decide-reject">
          Reject
        </Btn>
        <Btn small disabled={!can} onClick={() => void go("uncertain")} testId="decide-uncertain">
          Uncertain
        </Btn>
        <Btn small disabled={!can} onClick={() => setCorr(corr ? null : [...triple])} testId="decide-correct-open" pressed={Boolean(corr)}>
          {corr ? "Cancel correction" : "Correct…"}
        </Btn>
      </div>
      {corr ? <CorrectionForm original={triple} value={corr} onChange={setCorr} onConfirm={() => void go("correct")} busy={s.pendingWrite} /> : null}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" aria-label="Optional note" maxLength={1000} className="w-full rounded border border-slate-300 px-2 py-1 text-xs" />
      {s.pendingWrite ? <Spinner label="Saving…" /> : null}
      {msg ? <p className="text-[11px] text-emerald-800" role="status">{msg}</p> : null}
      {s.sessionError ? <p className="text-[11px] text-rose-700" role="alert">{s.sessionError}</p> : null}
      <p className="text-[11px] text-slate-500">Your decisions change only this session’s graph. The recorded model results remain unchanged.</p>
    </div>
  );
}

function CorrectionForm({ original, value, onChange, onConfirm, busy }: { original: string[]; value: string[]; onChange: (v: string[]) => void; onConfirm: () => void; busy: boolean }) {
  const s = useIcde();
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const same = value.join("\u0000") === original.join("\u0000");
  useEffect(() => {
    setCheck(null);
    if (same || value.some((x) => !x.trim())) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      archiveApi
        .verify(s.dataset, [value], ctl.signal)
        .then((r) => setCheck(r.observed[0] === null ? { ok: false, text: "An id is not in the training vocabulary." } : r.observed[0] ? { ok: true, text: "Already observed in the training graph: nothing would be added." } : { ok: true, text: "Valid ids; not observed (would be added after your confirmation)." }))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [value, same, s.dataset]);
  const names = ["head", "relation", "tail"];
  return (
    <div className="space-y-1 rounded border border-purple-200 bg-white p-2" data-testid="correction-form">
      <p className="text-[11px] text-slate-600">Original: {original.join(" · ")}. Enter the replacement with exact ids from this dataset (the server re-validates).</p>
      {names.map((n, i) => (
        <input key={n} aria-label={`Corrected ${n}`} value={value[i]} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value.trim() : x)))} className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]" />
      ))}
      {same ? <p className="text-[11px] text-slate-600">Change at least one part.</p> : null}
      {check ? <p className={`text-[11px] ${check.ok ? "text-slate-700" : "text-rose-700"}`}>{check.text}</p> : null}
      <Btn small variant="primary" disabled={same || busy || (check !== null && !check.ok)} onClick={onConfirm} testId="decide-correct">
        Confirm correction (session only)
      </Btn>
      <p className="text-[11px] text-slate-500">Vocabulary and duplicate checks only; no model checks the replacement. It is labelled “attendee-confirmed”.</p>
    </div>
  );
}

export function NodeInspector() {
  const s = useIcde();
  const id = s.selectedNode;
  if (!id) return null;
  const n = loadedObserved(s.nb.value, s.branches, s.retained).nodes.find((m) => m.id === id);
  const label = n?.label ?? s.detail.value?.entity_labels?.[id] ?? null;
  const isSeed = s.seeds.some((x) => x.id === id);
  const exact = s.nodeCounts.value?.counts[id];
  const retained = s.retained.some((x) => x.id === id);
  const owner = s.branches.find((b) => b.owner === id);
  return (
    <Card
      title={
        <span className="flex items-center gap-1">
          Node: <Name id={id} label={label} />
        </span>
      }
      actions={
        <button type="button" aria-label="Close node inspector" className="text-slate-500" onClick={() => s.selectNode(null)}>
          ✕
        </button>
      }
      testId="node-inspector"
    >
      <Kv k="id" v={id} mono />
      <Kv k="observed degree (training)" v={n ? fmtInt(n.degree) : "not in the displayed observed graph"} />
      {n ? <Kv k="hop from seeds" v={isNum(n.hop) ? n.hop : "—"} /> : null}
      {retained ? <Kv k="state" v="pinned, kept after its expansion was collapsed (isolated)" /> : null}
      {exact ? (
        <>
          <Kv k="incident triples (current filter)" v={`${fmtInt(exact.visible_incident_triples)} drawn of ${fmtInt(exact.incident_triples)}`} />
          <Kv k="unshown incident triples" v={fmtInt(exact.unshown_incident_triples)} />
          <Kv k="neighbour entities not drawn" v={`${fmtInt(exact.unshown_neighbor_entities)} of ${fmtInt(exact.unique_neighbors)}`} />
        </>
      ) : n ? (
        <Kv k="unshown incident triples" v={s.nodeCounts.state === "loading" ? "counting…" : "not counted yet"} />
      ) : null}
      {owner ? <Kv k="expansion pages added" v={`${owner.pages.length} page(s), ${Object.keys(owner.edgesByKey).length} triple(s)`} /> : null}
      <div className="mt-2 flex flex-wrap gap-1">
        <Btn small onClick={() => useGraphUi.setState({ previewNode: id })} testId="node-preview">
          Preview expansion…
        </Btn>
        {isSeed ? (
          <Btn small onClick={() => s.removeSeed(id)}>
            Remove seed
          </Btn>
        ) : (
          <Btn small onClick={() => s.addSeed({ id, label })} testId="node-add-seed">
            Add as seed
          </Btn>
        )}
        <Btn small onClick={() => s.toggleSelect(id)} pressed={s.selection.includes(id)}>
          {s.selection.includes(id) ? "Deselect" : "Select for scope"}
        </Btn>
        <Btn small onClick={() => s.togglePin(id)} pressed={s.pinned.includes(id)}>
          {s.pinned.includes(id) ? "Unpin" : "Pin"}
        </Btn>
        <Btn small onClick={() => s.recenter(id, label, true)} testId="node-recenter" title="Make this the only seed (1 hop); pinned nodes are kept. Back restores the previous view.">
          Recenter here
        </Btn>
        <Btn small onClick={() => s.isolate(id, label)} testId="node-isolate" title="View only: the committed candidate scope and the archive are unchanged">
          Isolate (view only)
        </Btn>
        {owner ? (
          <Btn small onClick={() => s.collapseBranch(id)} testId="node-collapse" title="Remove the pages this node added; nodes other expansions also reach stay">
            Collapse its expansion
          </Btn>
        ) : null}
        <Btn small onClick={() => s.hideNode(id)}>
          Hide
        </Btn>
        <Btn small onClick={() => s.setFilters({ touching: id })}>
          Candidates touching it
        </Btn>
      </div>
    </Card>
  );
}

export function EdgeInspector() {
  const s = useIcde();
  const k = s.selectedEdge;
  if (!k || s.rowsByKey[k]) return null; // candidate edges are inspected in the evidence panel
  let t: string[] = [];
  try {
    t = JSON.parse(k);
  } catch {
    return null;
  }
  const review = s.session?.decisions.find((d) => tripleKey(...d.triple) === k || (d.corrected && tripleKey(...d.corrected) === k));
  return (
    <Card title="Edge" actions={<button type="button" aria-label="Close edge inspector" onClick={() => s.selectEdge(null)}>✕</button>} testId="edge-inspector">
      <TripleText h={t[0]} r={t[1]} t={t[2]} compact />
      <IdLine h={t[0]} r={t[1]} t={t[2]} />
      <p className="mt-1 text-[11px] text-slate-600">{review ? `Session review: ${review.decision}${review.corrected ? " (correction)" : ""}.` : "Observed triple of the training graph (direction as drawn)."}</p>
    </Card>
  );
}

export function membershipLegendText() {
  return "Method membership is read from each method's full archived top-200, not from what is drawn.";
}
