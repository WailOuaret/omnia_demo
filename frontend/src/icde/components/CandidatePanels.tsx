/**
 * Candidate Generation list and inspector, and the Interactive Validation review panel.
 * Everything shown is read from the archive (recorded proposals, ranks, rules and reconstructed observed
 * support) or written to the attendee's private review session. Nothing is generated or scored here.
 */
import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { archiveApi, isAbort } from "../archiveApi";
import { tripleKey, type ArchivedRow, type CandidateDetail, type Decision } from "../archiveTypes";
import { NEXT_LABEL, UI, VERDICT_LABEL } from "../copy";
import { display, fmtInt, fmtNum, isNum, loadedObserved, MEMBERSHIP_SHORT, MEMBERSHIP_TEXT, semanticPartition, structPartition } from "../selectors";
import { filteredRows, stageVisibleRows, useIcde } from "../store";
import { evidenceTier as evidenceTierOf, semanticRecordPresent, semanticView, structuralRecordPresent, structuralView } from "../visibility";
import { useGraphUi } from "./IcdeGraph";
import { Badge, Btn, IdLine, Notice, Spinner, TripleText } from "./ui";

/** Presentation order only (server already sorts the full population before pagination; this keeps the page stable). */
function evidenceTier(r: ArchivedRow): number {
  return evidenceTierOf(r.structural, r.semantic);
}
function originalRank(r: ArchivedRow): number {
  const a = r.arms.V1?.in_topB ? r.arms.V1.topB_rank : r.arms.V1?.pool_rank;
  return typeof a === "number" && Number.isFinite(a) ? a : Number.POSITIVE_INFINITY;
}

export const MEMBERSHIP_TONE: Record<string, string> = { both: "blue", omnia: "orange", omniaPlus: "purple", outside_topB: "slate", unknown: "yellow" };

function decisionOf(key: string) {
  const s = useIcde.getState().session;
  return s?.decisions.find((d) => tripleKey(...d.triple) === key) ?? null;
}

const DECISION_TEXT: Record<Decision, string> = { accept: "Accepted", reject: "Rejected", uncertain: "Uncertain", correct: "Corrected" };
const DECISION_TONE: Record<Decision, string> = { accept: "emerald", reject: "rose", uncertain: "yellow", correct: "emerald" };

/** Rank of the row in the method list being shown (OMNIA+ by default). */
function rankOf(r: ArchivedRow, method: "compare" | "A0" | "V1"): string {
  const arm = method === "A0" ? r.arms.A0 : r.arms.V1;
  if (method === "compare") {
    const a = r.arms.A0?.in_topB ? r.arms.A0.topB_rank : null;
    const b = r.arms.V1?.in_topB ? r.arms.V1.topB_rank : null;
    const best = [a, b].filter((x): x is number => isNum(x));
    return best.length ? `#${Math.min(...best)}` : "—";
  }
  if (arm?.in_topB && isNum(arm.topB_rank)) return `#${arm.topB_rank}`;
  if (arm && isNum(arm.pool_rank)) return `#${arm.pool_rank}`;
  return "—";
}

function provenanceBadge(r: ArchivedRow): string | null {
  const src = String(r.arms.V1?.sources || r.source_support.tokens.join("|") || "");
  const hasCluster = r.source_support.l0 || /cluster|L0/i.test(src);
  const hasRule = r.source_support.l1 || /rule|L1/i.test(src);
  if (hasCluster && hasRule) return UI.bothMethodsLabel;
  if (hasRule) return UI.twoHopRuleLabel;
  if (hasCluster) return UI.clusteringLabel;
  return null;
}

/** Candidate population list: stays visible across stages; filters are stage-specific partitions. */
export function CandidateList() {
  const s = useIcde();
  const page = s.cand.value;
  const rows = filteredRows(s);
  const sel = s.selectedKey;
  const demoPop = s.committed?.population === "sequential_T4" || s.committed?.population === "diverse_regions_v1";
  const part = s.listPartition;
  const setPart = s.setListPartition;
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!sel) return;
    const el = listRef.current?.querySelector(`[data-key="${CSS.escape(sel)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  if (!s.committed) return null;
  const header = (count: string | null) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 pt-2">
      <h2 className="text-[14px] font-semibold text-slate-900">
        Candidate triples{count ? <span className="ml-1 font-normal text-slate-600">({count})</span> : null}
      </h2>
      <span className="text-[12px] text-slate-500" data-testid="disclosure">
        {UI.disclosure}
      </span>
    </div>
  );
  if (s.cand.state === "loading" || s.cand.state === "idle")
    return (
      <section className="flex min-h-0 flex-col" data-testid="candidate-section" aria-busy="true">
        {header(null)}
        <div className="px-3 py-2">
          <Spinner label={UI.retrievingCandidates} />
        </div>
      </section>
    );
  if (s.cand.state === "error")
    return (
      <section className="flex min-h-0 flex-col" data-testid="candidate-section">
        {header(null)}
        <div className="px-3 py-2">
          <Notice tone="rose" live="polite">
            The candidate triples could not be read: {s.cand.error}{" "}
            <button type="button" className="underline" onClick={() => void s.loadCandidates(s.candOffset)}>
              Retry
            </button>
          </Notice>
        </div>
      </section>
    );
  if (!page) return null;
  if (page.total === 0) {
    return (
      <section className="flex min-h-0 flex-col" data-testid="candidate-section">
        {header("0")}
        <div className="space-y-2 px-3 py-2 text-[13px] text-slate-700" data-testid="candidates-empty">
          <p className="font-medium text-slate-900">{UI.emptyCandidates}</p>
          <p className="text-slate-600">Try another entity or a larger neighbourhood.</p>
        </div>
      </section>
    );
  }
  const compare = s.method === "compare";
  const serverCounts = page.counts as { retained?: number; filtered_out?: number; plausible?: number; implausible?: number };
  const counts = {
    all: page.total,
    retained: serverCounts.retained ?? rows.filter((r) => structPartition(r) === "retained").length,
    filtered_out: serverCounts.filtered_out ?? rows.filter((r) => structPartition(r) === "filtered_out").length,
    plausible: serverCounts.plausible ?? rows.filter((r) => semanticPartition(r) === "plausible").length,
    implausible: serverCounts.implausible ?? rows.filter((r) => semanticPartition(r) === "implausible").length,
    uncertain: rows.filter((r) => semanticPartition(r) === "insufficient").length,
    pending: rows.filter((r) => structPartition(r) === "retained" && !decisionOf(r.key)).length,
    decided: rows.filter((r) => structPartition(r) === "retained" && Boolean(decisionOf(r.key))).length,
  };
  const serverProv = page.provenance_totals;
  const provCounts = {
    clustering: serverProv?.cluster_only ?? rows.filter((r) => provenanceBadge(r) === UI.clusteringLabel).length,
    rules: serverProv?.rule_only ?? rows.filter((r) => provenanceBadge(r) === UI.twoHopRuleLabel).length,
    both: serverProv?.both ?? rows.filter((r) => provenanceBadge(r) === UI.bothMethodsLabel).length,
  };
  const methodTotals = page.method_totals;
  const prepared = page.scope_populations?.prepared_regions ?? [];
  const genFilters = demoPop
    ? [
        { id: "all", label: `All (${fmtInt(counts.all)})` },
        { id: "clustering", label: `${UI.clusteringLabel} (${fmtInt(provCounts.clustering)})` },
        { id: "rules", label: `${UI.twoHopRuleLabel} (${fmtInt(provCounts.rules)})` },
        { id: "both", label: `${UI.bothMethodsLabel} (${fmtInt(provCounts.both)})` },
      ]
    : compare
      ? [{ id: "all", label: `All (${fmtInt(counts.all)})` }]
      : [];
  const visible = stageVisibleRows(s);
  const ordered = demoPop
    ? [...visible].sort((a, b) => a.key.localeCompare(b.key))
    : [...visible].sort((a, b) => evidenceTier(a) - evidenceTier(b) || originalRank(a) - originalRank(b) || a.key.localeCompare(b.key));
  const stageFilters =
    s.stage === "structural"
      ? [
          { id: "all", label: `All (${fmtInt(counts.all)})` },
          { id: "retained", label: `Retained (${fmtInt(counts.retained)})` },
          { id: "filtered_out", label: `Filtered out (${fmtInt(counts.filtered_out)})` },
        ]
      : s.stage === "semantic"
        ? [
            { id: "all", label: `All retained (${fmtInt(counts.retained)})` },
            { id: "plausible", label: `Plausible (${fmtInt(counts.plausible)})` },
            { id: "implausible", label: `Implausible (${fmtInt(counts.implausible)})` },
            { id: "insufficient", label: `Uncertain (${fmtInt(counts.uncertain)})` },
          ]
        : s.stage === "refinement"
          ? [
              { id: "all", label: `Review queue (${fmtInt(counts.retained)})` },
              { id: "pending", label: `Pending (${fmtInt(counts.pending)})` },
              { id: "decided", label: `Decided (${fmtInt(counts.decided)})` },
            ]
          : genFilters;
  return (
    <section className="flex min-h-0 flex-col" data-testid="candidate-section">
      {header(fmtInt(page.total))}
      <p className="px-3 text-[12px] text-slate-600" data-testid="candidate-counts">
        {demoPop ? (
          <>
            Incident cohort {fmtInt(counts.all)}
            {s.stage === "generation" ? (
              <>
                {" "}
                · {UI.clusteringLabel} {fmtInt(provCounts.clustering)} · {UI.twoHopRuleLabel} {fmtInt(provCounts.rules)} ·{" "}
                {UI.bothMethodsLabel} {fmtInt(provCounts.both)}
                {methodTotals?.omnia_plus_CuR != null ? <> · total {fmtInt(methodTotals.omnia_plus_CuR)}</> : null}
              </>
            ) : null}
            {s.stage !== "generation" ? <> · retained {fmtInt(counts.retained)} · filtered out {fmtInt(counts.filtered_out)}</> : null}
            {s.stage === "semantic" || s.stage === "refinement" ? <> · plausible {fmtInt(counts.plausible)} · implausible {fmtInt(counts.implausible)}</> : null}
          </>
        ) : (
          <>
            {page.population === "global_topB" ? "Top-ranked" : "Stored"} candidates of {compare ? "OMNIA and OMNIA+" : "OMNIA+"} for this region.
          </>
        )}
      </p>
      {demoPop && s.stage === "generation" && prepared.length ? (
        <p className="px-3 text-[11.5px] text-slate-500" data-testid="prepared-region-note">
          {prepared.length} prepared region{prepared.length > 1 ? "s" : ""} ·{" "}
          {UI.clusteringLabel} {fmtInt(provCounts.clustering)} · {UI.twoHopRuleLabel} {fmtInt(provCounts.rules)} · {UI.bothMethodsLabel}{" "}
          {fmtInt(provCounts.both)}
        </p>
      ) : null}
      {stageFilters.length ? (
        <div className="flex flex-wrap gap-1 px-3 pt-1" data-testid="stage-partition-filters">
          {stageFilters.map((f) => (
            <Btn key={f.id} small pressed={part === f.id} onClick={() => setPart(f.id)} testId={`partition-${f.id}`}>
              {f.label}
            </Btn>
          ))}
        </div>
      ) : null}
      <ol ref={listRef} className="mt-1 min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="Candidate triples" data-testid="candidate-list">
        {ordered.map((r) => {
          const d = decisionOf(r.key);
          const active = sel === r.key;
          const sp = structPartition(r);
          const sem = semanticPartition(r);
          const prov = provenanceBadge(r);
          return (
            <li key={r.key} data-key={r.key}>
              <button
                type="button"
                data-testid="candidate-row"
                aria-pressed={active}
                onClick={() => void s.selectCandidate(r.key, s.stage === "refinement" ? "review" : "generation")}
                className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left ${active ? "bg-blue-50 ring-1 ring-blue-500" : "hover:bg-slate-50"}`}
              >
                <span className="min-w-0 flex-1">
                  <TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} />
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {s.stage === "generation" && prov ? <Badge tone="sky">{prov}</Badge> : null}
                    {compare && !demoPop ? (
                      <Badge tone={MEMBERSHIP_TONE[r.membership]} title={MEMBERSHIP_TEXT[r.membership]}>
                        {MEMBERSHIP_SHORT[r.membership]}
                      </Badge>
                    ) : null}
                    {(s.stage === "structural" || s.stage === "semantic" || s.stage === "refinement") && sp !== "unknown" ? (
                      <Badge tone={sp === "retained" ? "emerald" : "rose"}>{sp === "retained" ? "Retained" : "Filtered out"}</Badge>
                    ) : null}
                    {(s.stage === "semantic" || s.stage === "refinement") && (sem === "plausible" || sem === "implausible" || sem === "insufficient") ? (
                      <Badge tone={sem === "plausible" ? "emerald" : sem === "implausible" ? "rose" : "yellow"}>{VERDICT_LABEL[sem] ?? sem}</Badge>
                    ) : null}
                    {d ? <Badge tone={DECISION_TONE[d.decision]}>{DECISION_TEXT[d.decision]}</Badge> : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {page.total > page.limit ? (
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5 text-[12px] text-slate-600">
          <Btn small disabled={page.offset === 0} onClick={() => void s.loadCandidates(Math.max(0, page.offset - page.limit))}>
            Previous
          </Btn>
          <span>
            {page.offset + 1}–{page.offset + page.rows.length} of {fmtInt(page.total)}
          </span>
          <Btn small disabled={page.next_offset === null} onClick={() => page.next_offset !== null && void s.loadCandidates(page.next_offset)} testId="candidates-next">
            Next
          </Btn>
        </div>
      ) : null}
    </section>
  );
}

/** The selected triple — human-readable labels by default (raw IDs stay in the title attribute). */
export function SelectedTriple({ hideIds = true }: { hideIds?: boolean } = {}) {
  const s = useIcde();
  const key = s.selectedKey;
  if (!key) return null;
  const row = s.rowsByKey[key];
  const [h, r, t] = JSON.parse(key) as [string, string, string];
  return (
    <div data-testid="selected-triple-block">
      <div className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Selected candidate</div>
      <div className="mt-0.5 text-[15px] leading-snug" data-testid="selected-triple">
        <TripleText h={h} r={r} t={t} labels={row?.labels ?? null} />
      </div>
      {hideIds ? null : <IdLine h={h} r={r} t={t} />}
    </div>
  );
}

function DetailState() {
  const s = useIcde();
  const key = s.selectedKey;
  const det = key && s.detail.key === key ? s.detail : null;
  if (!key) return null;
  if (!det || det.state === "loading") return <Spinner label="Reading the recorded evidence…" />;
  if (det.state === "error")
    return (
      <Notice tone="rose">
        {det.error}{" "}
        <button type="button" className="underline" onClick={() => void s.selectCandidate(key, s.selectionOrigin)}>
          Retry
        </button>
      </Notice>
    );
  return null;
}

/** Candidate Generation: optional per-triple inspector; primary Next advances the whole cohort. */
export function GenerationPanel() {
  const s = useIcde();
  const key = s.selectedKey;
  const d = key && s.detail.key === key && s.detail.state === "ready" ? s.detail.value : null;
  const row = key ? s.rowsByKey[key] : null;
  const cohortReady = s.cand.state === "ready" && (s.cand.value?.total ?? 0) > 0 && Boolean(s.committed) && !s.scopeDirty();
  if (!key && !cohortReady) return null;
  const canAdvance = Boolean(d) || cohortReady;
  const origin = row ? provenanceBadge(row) : null;
  return (
    <div className="space-y-4" data-testid="view-generation">
      {key ? <SelectedTriple /> : <p className="text-[13px] text-slate-700">{UI.cohortReadyHint}</p>}
      {key ? <DetailState /> : null}
      {d || origin ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="candidate-facts">
          {origin ? <Badge tone="sky">{origin}</Badge> : null}
          {d?.observed_in_training_graph === false ? <span className="text-[12.5px] text-slate-600">Not in the observed graph</span> : null}
          {d?.observed_in_training_graph === true ? <span className="text-[12.5px] text-slate-600">Already observed</span> : null}
        </div>
      ) : null}
      {d ? <EvidencePanel d={d} /> : null}
      <div className="icde-action-dock">
        <Btn variant="primary" disabled={!canAdvance} onClick={() => s.advanceFromGeneration()} testId="next-stage">
          {!d
            ? NEXT_LABEL.generation
            : structuralRecordPresent(d.structural)
              ? NEXT_LABEL.generation
              : semanticRecordPresent(d.semantic)
                ? NEXT_LABEL.structural
                : NEXT_LABEL.semantic}
        </Btn>
      </div>
    </div>
  );
}

function EntityChip({ id, label, tone = "slate" }: { id: string; label: string | null | undefined; tone?: "slate" | "emerald" | "sky" | "violet" }) {
  const tones = {
    slate: "border-slate-200 bg-white text-slate-800",
    emerald: "border-emerald-300 bg-emerald-50 text-emerald-900",
    sky: "border-sky-300 bg-sky-50 text-sky-900",
    violet: "border-violet-300 bg-violet-50 text-violet-900",
  }[tone];
  return (
    <span className={`inline-flex max-w-[9.5rem] truncate rounded border px-1.5 py-0.5 text-[12px] font-medium ${tones}`} title={display(id, label)}>
      {display(id, label)}
    </span>
  );
}

function RelChip({ id, label }: { id: string; label: string | null | undefined }) {
  return (
    <span className="inline-flex max-w-[8rem] truncate text-[11.5px] font-semibold text-blue-700" title={display(id, label)}>
      {display(id, label)}
    </span>
  );
}

/** Compact observed-path → proposed-edge diagram for a two-hop rule (uses only recorded paths). */
function RulePathViz({ d }: { d: CandidateDetail }) {
  const s = useIcde();
  const paths = d.rule_evidence.observed_paths;
  const path = paths?.paths[0];
  if (!path || path.edges.length < 2) return null;
  const [e0, e1] = path.edges;
  const el = (id: string) => display(id, d.entity_labels[id] ?? null);
  const rl = (id: string) => display(id, d.relation_labels[id] ?? null);
  const focused = s.focus?.key === d.key && s.focus.source === "rule";
  return (
    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/80 p-3" data-testid="rule-evidence">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{UI.twoHopRuleLabel}</div>
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Observed supporting path">
        <EntityChip id={e0[0]} label={d.entity_labels[e0[0]]} tone="sky" />
        <span className="text-slate-400">—</span>
        <RelChip id={e0[1]} label={d.relation_labels[e0[1]]} />
        <span className="text-slate-400">→</span>
        <EntityChip id={path.bridge} label={d.entity_labels[path.bridge]} tone="violet" />
        <span className="text-slate-400">—</span>
        <RelChip id={e1[1]} label={d.relation_labels[e1[1]]} />
        <span className="text-slate-400">→</span>
        <EntityChip id={e1[2]} label={d.entity_labels[e1[2]]} tone="sky" />
      </div>
      <p className="text-[11.5px] text-slate-500">Observed supporting path{paths && paths.total > 1 ? ` · ${fmtInt(paths.total)} recorded` : ""}</p>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-dashed border-slate-200 pt-2" aria-label="Proposed candidate">
        <EntityChip id={d.head} label={d.labels.head ?? d.entity_labels[d.head]} tone="emerald" />
        <span className="text-emerald-600">—</span>
        <span className="text-[11.5px] font-semibold text-emerald-700" title={rl(d.relation)}>
          {rl(d.relation)}
        </span>
        <span className="text-emerald-600">→</span>
        <EntityChip id={d.tail} label={d.labels.tail ?? d.entity_labels[d.tail]} tone="emerald" />
        <span className="text-[11px] font-medium uppercase tracking-wide text-emerald-700">proposed</span>
      </div>
      <Btn small pressed={focused} onClick={() => (focused ? s.clearFocus() : (s.focusEvidence("rule", 0), s.fitTo([e0[0], path.bridge, e1[2], d.head, d.tail])))} testId="show-evidence">
        {focused ? UI.hideEvidence : UI.showEvidence}
      </Btn>
      <p className="sr-only">
        {el(e0[0])} via {el(path.bridge)} to {el(e1[2])}; proposed {el(d.head)} — {rl(d.relation)} → {el(d.tail)}
      </p>
    </div>
  );
}

/** Cluster members sharing a relation–tail pattern, with the propagated candidate highlighted. */
function ClusterViz({ d }: { d: CandidateDetail }) {
  const s = useIcde();
  const cl = d.cluster_evidence;
  if (cl.status === "not_applicable" || !cl.witnesses.length) return null;
  const shared = cl.witnesses[0].shared[0];
  const members = cl.witnesses.slice(0, 6);
  const focused = s.focus?.key === d.key && s.focus.source === "cluster";
  const rl = (id: string) => display(id, d.relation_labels[id] ?? null);
  return (
    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/80 p-3" data-testid="cluster-evidence">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{UI.clusteringLabel}</div>
      {shared ? (
        <p className="text-[12.5px] text-slate-700">
          Shared pattern{" "}
          <span className="font-semibold text-blue-700">{rl(shared[0])}</span>
          {" → "}
          <EntityChip id={shared[1]} label={d.entity_labels[shared[1]]} tone="violet" />
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5" aria-label="Cluster members">
        {members.map((w) => (
          <EntityChip key={w.head} id={w.head} label={d.entity_labels[w.head]} tone="sky" />
        ))}
        {cl.witnesses.length > members.length ? (
          <span className="self-center text-[11.5px] text-slate-500">+{cl.witnesses.length - members.length}</span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-dashed border-slate-200 pt-2" aria-label="Propagated candidate">
        <EntityChip id={d.head} label={d.labels.head ?? d.entity_labels[d.head]} tone="emerald" />
        <span className="text-emerald-600">—</span>
        <span className="text-[11.5px] font-semibold text-emerald-700">{rl(d.relation)}</span>
        <span className="text-emerald-600">→</span>
        <EntityChip id={d.tail} label={d.labels.tail ?? d.entity_labels[d.tail]} tone="emerald" />
        <span className="text-[11px] font-medium uppercase tracking-wide text-emerald-700">propagated</span>
      </div>
      <Btn
        small
        pressed={focused}
        onClick={() => (focused ? s.clearFocus() : (s.focusEvidence("cluster", 0), s.fitTo([d.head, d.tail, ...members.map((w) => w.head), ...(shared ? [shared[1]] : [])])))}
        testId="show-evidence"
      >
        {focused ? UI.hideEvidence : UI.showEvidence}
      </Btn>
    </div>
  );
}

function RuleDetails({ d }: { d: CandidateDetail }) {
  const rule = d.rule_evidence.recorded;
  const [open, setOpen] = useState(false);
  if (!rule || rule.malformed || !rule.body || !rule.head) return null;
  const rl = (id: string) => display(id, d.relation_labels[id] ?? null);
  return (
    <div data-testid="rule-details">
      <button type="button" className="text-[12.5px] text-blue-700 underline-offset-2 hover:underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? "Hide" : "Show"} {UI.ruleDetails}
      </button>
      {open ? (
        <div className="mt-1.5 space-y-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-700">
          <p>
            <span className="font-medium">Pattern:</span> x —{rl(rule.body[0])}→ z —{rl(rule.body[1])}→ y ⇒ x —{rl(rule.head)}→ y
          </p>
          <p>
            Support {fmtInt(rule.support)} · confidence {fmtNum(rule.confidence, 2)}
          </p>
          {d.rule_evidence.note ? <p className="text-slate-500">{d.rule_evidence.note}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Recorded generation evidence: interactive path/cluster views; technical metadata collapsed. */
function EvidencePanel({ d }: { d: CandidateDetail }) {
  const rule = d.rule_evidence.recorded;
  const hasPath = (d.rule_evidence.observed_paths?.paths.length ?? 0) > 0;
  const hasCluster = d.cluster_evidence.witnesses.length > 0;
  return (
    <section className="space-y-3" aria-labelledby="why-title" data-testid="provenance">
      <h3 id="why-title" className="text-[14px] font-semibold text-slate-900">
        {UI.whyProposed}
      </h3>
      {rule?.malformed ? <Notice tone="yellow">The recorded rule is malformed and is not interpreted.</Notice> : null}
      {hasPath ? <RulePathViz d={d} /> : null}
      {hasCluster ? <ClusterViz d={d} /> : null}
      {!hasPath && !hasCluster && !rule ? <p className="text-[13px] text-slate-600">No recorded supporting path or cluster evidence for this candidate.</p> : null}
      {rule && !rule.malformed ? <RuleDetails d={d} /> : null}
    </section>
  );
}

/** One-line summary of the recorded assessments of the selected candidate (Interactive Validation). */
function AssessmentSummary({ d }: { d: CandidateDetail }) {
  const st = structuralView(d.structural);
  const se = semanticView(d.semantic);
  const structDec = (() => {
    const raw = d.structural as { filtering_decision?: string; keep_decision?: string; distance_below_threshold?: boolean | null };
    if (raw.filtering_decision === "retained" || raw.keep_decision === "keep" || raw.distance_below_threshold === true) return "Retained";
    if (raw.filtering_decision === "filtered_out" || raw.keep_decision === "remove" || raw.distance_below_threshold === false) return "Filtered out";
    return null;
  })();
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]" data-testid="assessment-summary">
      <dt className="text-slate-500">Structural</dt>
      <dd className="text-slate-800">
        {st.kind === "available"
          ? `${structDec ? `${structDec} · ` : ""}d = ${fmtNum(st.distance, 2)}${st.threshold !== null ? ` · τ = ${fmtNum(st.threshold, 2)}` : ""}`
          : "Not available"}
      </dd>
      <dt className="text-slate-500">Semantic</dt>
      <dd className="text-slate-800">
        {se.kind === "available"
          ? se.verdict
            ? (VERDICT_LABEL[se.verdict as keyof typeof VERDICT_LABEL] ?? se.verdict)
            : se.failed
              ? "Call failed"
              : "No verdict"
          : "Not available"}
      </dd>
    </dl>
  );
}

function statusText(dec: { decision: Decision; corrected: [string, string, string] | null } | null, alreadyObserved: boolean): string | null {
  if (!dec) return null;
  if (dec.decision === "accept") return UI.addedStatus;
  if (dec.decision === "reject") return UI.rejectedStatus;
  if (dec.decision === "uncertain") return UI.uncertainStatus;
  return alreadyObserved ? UI.correctedObservedStatus : UI.correctedStatus;
}

/** Interactive Validation: review queue + optional decision for the selected candidate. */
export function ReviewPanel() {
  const s = useIcde();
  const key = s.selectedKey;
  const draftKey = `${s.session?.id}|${key}`;
  const [corr, setCorr] = useState<string[] | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => setCorr(null), [draftKey]);
  const rows = filteredRows(s).filter((r) => structPartition(r) !== "filtered_out");
  const decisions = s.session?.decisions.length ?? 0;
  const accepted = s.session?.decisions.filter((d) => d.decision === "accept" || d.decision === "correct").length ?? 0;
  const rejected = s.session?.decisions.filter((d) => d.decision === "reject").length ?? 0;
  const uncertain = s.session?.decisions.filter((d) => d.decision === "uncertain").length ?? 0;
  const pending = Math.max(0, rows.length - decisions);
  if (!key) {
    return (
      <div className="space-y-4" data-testid="view-review">
        <p className="text-[13px] text-slate-700">{UI.reviewPrompt}</p>
        <dl className="grid grid-cols-2 gap-2 text-[13px]" data-testid="review-queue-summary">
          <div>
            <dt className="text-slate-500">Review queue</dt>
            <dd className="font-semibold text-slate-900">{fmtInt(rows.length)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Pending</dt>
            <dd className="font-semibold text-slate-900">{fmtInt(pending)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Accepted</dt>
            <dd className="font-semibold text-emerald-800">{fmtInt(accepted)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Rejected</dt>
            <dd className="font-semibold text-rose-800">{fmtInt(rejected)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Uncertain</dt>
            <dd className="font-semibold text-amber-800">{fmtInt(uncertain)}</dd>
          </div>
        </dl>
        <p className="text-[12.5px] text-slate-600">Select a candidate to decide. Closing the inspector keeps the queue.</p>
        {!s.session ? <p className="text-[12.5px] text-slate-600">{s.sessionState === "error" ? `Review session unavailable: ${s.sessionError}` : "Opening a review session…"}</p> : null}
        <div className="icde-action-dock flex flex-wrap items-center gap-2">
          {decisions > 0 ? (
            <Btn variant="primary" onClick={s.openSummary} testId="open-summary">
              {UI.viewGraphChanges}
            </Btn>
          ) : null}
          <Btn onClick={() => s.openAdaptation("workspace")} testId="open-adaptation">
            Embedding Adaptation
          </Btn>
        </div>
      </div>
    );
  }
  const triple = JSON.parse(key) as string[];
  const d = s.detail.key === key && s.detail.state === "ready" ? s.detail.value : null;
  const current = s.session?.decisions.find((x) => tripleKey(...x.triple) === key) ?? null;
  const observed = d?.observed_in_training_graph;
  const can = Boolean(s.session) && !s.pendingWrite && observed === false;
  const correctionObserved = Boolean(current?.decision === "correct" && current.corrected && s.session?.overlay.corrections_already_observed.some((t) => tripleKey(...t) === tripleKey(...current.corrected!)));
  const go = async (dec: Decision) => {
    const ok = await s.decide(triple, dec, dec === "correct" ? corr : null, "");
    if (ok && dec === "correct") setCorr(null);
  };
  const btn = (dec: Decision, label: string, testId: string) => (
    <Btn disabled={!can} onClick={() => void go(dec)} testId={testId} pressed={current?.decision === dec}>
      {label}
    </Btn>
  );
  return (
    <div className="space-y-4" data-testid="view-review">
      <SelectedTriple />
      <DetailState />
      {d ? <AssessmentSummary d={d} /> : null}
      {!s.session ? <p className="text-[12.5px] text-slate-600">{s.sessionState === "error" ? `Review session unavailable: ${s.sessionError}` : "Opening a review session…"}</p> : null}
      {observed === true ? <Notice tone="yellow">This triple is already in the observed graph; there is nothing to review.</Notice> : null}
      <p className="text-[12.5px] text-slate-600" data-testid="review-queue-counts">
        Queue {fmtInt(rows.length)} · pending {fmtInt(pending)} · accepted {fmtInt(accepted)} · rejected {fmtInt(rejected)} · uncertain {fmtInt(uncertain)}
      </p>
      <div>
        <div className="mb-1.5 text-[13px] font-semibold text-slate-800" id="decision-label">
          Your decision
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="decision-label" data-testid="decision-bar">
          {btn("accept", "Accept", "decide-accept")}
          {btn("reject", "Reject", "decide-reject")}
          {btn("uncertain", "Uncertain", "decide-uncertain")}
          <Btn disabled={!can} onClick={() => setCorr(corr ? null : [...triple])} testId="decide-correct-open" pressed={Boolean(corr) || current?.decision === "correct"}>
            {corr ? "Cancel correction" : "Correct"}
          </Btn>
        </div>
      </div>
      {corr ? <CorrectionForm original={triple} value={corr} onChange={setCorr} onConfirm={() => void go("correct")} busy={s.pendingWrite} /> : null}
      {s.pendingWrite ? <Spinner label="Saving…" /> : null}
      {current && !s.pendingWrite ? (
        <p className={`rounded-md px-3 py-2 text-[13px] ${current.decision === "accept" || (current.decision === "correct" && !correctionObserved) ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-800"}`} role="status" data-testid="decision-status">
          {statusText(current, correctionObserved)}
        </p>
      ) : null}
      {s.sessionError ? (
        <p className="text-[12.5px] text-rose-700" role="alert">
          {s.sessionError}
        </p>
      ) : null}
      <div className="icde-action-dock flex flex-wrap items-center gap-2">
        {decisions > 0 ? (
          <Btn variant="primary" onClick={s.openSummary} testId="open-summary">
            {UI.viewGraphChanges}
          </Btn>
        ) : null}
        <Btn onClick={() => s.openPicker(!s.pickerOpen)} pressed={s.pickerOpen} testId="review-another">
          {UI.reviewAnother}
        </Btn>
        {s.session?.can_undo ? (
          <button type="button" className="text-[12.5px] text-slate-600 underline" onClick={() => void s.undo()} disabled={s.pendingWrite} data-testid="undo-decision">
            Undo last change
          </button>
        ) : null}
        {decisions > 0 && !confirmReset ? (
          <button type="button" className="text-[12.5px] text-slate-600 underline" onClick={() => setConfirmReset(true)} disabled={s.pendingWrite} data-testid="reset-decisions">
            Reset decisions
          </button>
        ) : null}
      </div>
      {confirmReset && decisions > 0 ? (
        <div role="alertdialog" aria-labelledby="reset-question" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950" data-testid="reset-confirm">
          <p id="reset-question">
            Remove all {decisions} decision{decisions === 1 ? "" : "s"} of this review? The refined KG returns to the original graph. "Undo last change" can bring them back.
          </p>
          <div className="mt-2 flex gap-2">
            <Btn small onClick={() => void s.resetSession().then(() => setConfirmReset(false))} disabled={s.pendingWrite} testId="reset-confirm-yes">
              Reset decisions
            </Btn>
            <Btn small onClick={() => setConfirmReset(false)} testId="reset-confirm-no">
              Cancel
            </Btn>
          </div>
        </div>
      ) : null}
      {s.pickerOpen ? <CandidatePicker /> : null}
      <p className="text-[12px] text-slate-500">Decisions apply to this session’s refined graph only.</p>
    </div>
  );
}

/** Compact picker of the region's candidates for "Review another candidate". */
export function CandidatePicker() {
  const s = useIcde();
  const page = s.cand.value;
  const [q, setQ] = useState("");
  if (!s.committed) return <Notice>Retrieve the candidate triples of a region first.</Notice>;
  if (s.cand.state === "loading") return <Spinner label={UI.retrievingCandidates} />;
  if (!page || !page.rows.length) return <Notice>{UI.emptyCandidates}</Notice>;
  const ql = q.trim().toLowerCase();
  const rows = page.rows.filter((r) => !ql || [r.head, r.relation, r.tail, r.labels.head, r.labels.relation, r.labels.tail].some((x) => (x ?? "").toLowerCase().includes(ql)));
  return (
    <section className="rounded-md border border-slate-200" data-testid="candidate-picker" aria-label="Choose another candidate">
      <div className="flex items-center gap-2 border-b border-slate-100 px-2 py-1.5">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter candidates" aria-label="Filter candidates" className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-[13px]" />
        <button type="button" aria-label="Close" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => s.openPicker(false)}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <ul className="max-h-64 overflow-y-auto p-1">
        {rows.map((r) => {
          const dec = decisionOf(r.key);
          const active = r.key === s.selectedKey;
          return (
            <li key={r.key}>
              <button
                type="button"
                className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left ${active ? "bg-blue-50" : "hover:bg-slate-50"}`}
                onClick={() => void s.pickForReview(r.key)}
                data-testid="picker-row"
                aria-current={active ? "true" : undefined}
              >
                <span className="min-w-0 flex-1">
                  <TripleText h={r.head} r={r.relation} t={r.tail} labels={r.labels} compact />
                </span>
                {dec ? <Badge tone={DECISION_TONE[dec.decision]}>{DECISION_TEXT[dec.decision]}</Badge> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {page.total > page.limit ? (
        <div className="flex items-center justify-between border-t border-slate-100 px-2 py-1 text-[12px] text-slate-600">
          <Btn small disabled={page.offset === 0} onClick={() => void s.loadCandidates(Math.max(0, page.offset - page.limit))}>
            Previous
          </Btn>
          <span>
            {page.offset + 1}–{page.offset + page.rows.length} of {fmtInt(page.total)}
          </span>
          <Btn small disabled={page.next_offset === null} onClick={() => page.next_offset !== null && void s.loadCandidates(page.next_offset)}>
            Next
          </Btn>
        </div>
      ) : null}
    </section>
  );
}

type Hit = { id: string; label: string | null };

/** Search field for one part of a corrected triple (entity or relation of this dataset). */
function IdField({ kind, label, value, valueLabel, onPick }: { kind: "entity" | "relation"; label: string; value: string; valueLabel: string | null; onPick: (h: Hit) => void }) {
  const s = useIcde();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const listId = useId();
  useEffect(() => {
    const qq = q.trim();
    if (!qq) {
      setHits([]);
      return;
    }
    const ctl = new AbortController();
    setBusy(true);
    const t = window.setTimeout(() => {
      const p = kind === "entity" ? archiveApi.entities(s.dataset, qq, 0, 8, ctl.signal).then((r) => r.items.map((i) => ({ id: i.id, label: i.label }))) : archiveApi.relations(s.dataset, qq, 0, 8, ctl.signal).then((r) => r.items.map((i) => ({ id: i.id, label: i.label })));
      p.then((h) => setHits(h))
        .catch((e) => !isAbort(e) && setHits([]))
        .finally(() => !ctl.signal.aborted && setBusy(false));
    }, 200);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [q, kind, s.dataset]);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="min-w-0 truncate text-slate-800" title={value}>
          {display(value, valueLabel)}
        </span>
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={`Search ${kind === "entity" ? "entity" : "relation"} to replace`}
        aria-label={`Corrected ${label.toLowerCase()}`}
        aria-controls={listId}
        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-[13px]"
      />
      {busy ? <Spinner label="Searching…" /> : null}
      {hits.length ? (
        <ul id={listId} className="mt-0.5 max-h-36 overflow-y-auto rounded border border-slate-200 bg-white" aria-label={`${label} results`}>
          {hits.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="block w-full px-2 py-1 text-left text-[13px] hover:bg-slate-50"
                onClick={() => {
                  onPick(h);
                  setQ("");
                  setHits([]);
                }}
              >
                {display(h.id, h.label)} <span className="font-mono text-[11px] text-slate-500">{h.id}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function CorrectionForm({ original, value, onChange, onConfirm, busy }: { original: string[]; value: string[]; onChange: (v: string[]) => void; onConfirm: () => void; busy: boolean }) {
  const s = useIcde();
  const row = s.rowsByKey[s.selectedKey ?? ""];
  const [labels, setLabels] = useState<(string | null)[]>([row?.labels.head ?? null, row?.labels.relation ?? null, row?.labels.tail ?? null]);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const same = value.join("\u0000") === original.join("\u0000");
  useEffect(() => {
    setCheck(null);
    if (same || value.some((x) => !x.trim())) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      archiveApi
        .verify(s.dataset, [value], ctl.signal)
        .then((r) =>
          setCheck(r.observed[0] === null ? { ok: false, text: "An id is not in this dataset." } : r.observed[0] ? { ok: true, text: "Already in the observed graph: nothing would be added." } : { ok: true, text: "Not in the observed graph: it will be added after you confirm." }),
        )
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [value, same, s.dataset]);
  const set = (i: number, h: Hit) => {
    onChange(value.map((x, j) => (j === i ? h.id : x)));
    setLabels(labels.map((x, j) => (j === i ? h.label : x)));
  };
  return (
    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="correction-form">
      <p className="text-[12.5px] text-slate-600">Replace the part that is wrong. Only identifiers of this dataset are accepted.</p>
      <IdField kind="entity" label="Head" value={value[0]} valueLabel={labels[0]} onPick={(h) => set(0, h)} />
      <IdField kind="relation" label="Relation" value={value[1]} valueLabel={labels[1]} onPick={(h) => set(1, h)} />
      <IdField kind="entity" label="Tail" value={value[2]} valueLabel={labels[2]} onPick={(h) => set(2, h)} />
      {same ? <p className="text-[12.5px] text-slate-600">Change at least one part.</p> : null}
      {check ? <p className={`text-[12.5px] ${check.ok ? "text-slate-700" : "text-rose-700"}`}>{check.text}</p> : null}
      <Btn small variant="primary" disabled={same || busy || (check !== null && !check.ok)} onClick={onConfirm} testId="decide-correct">
        Confirm correction
      </Btn>
    </div>
  );
}

/** Entity details and actions for a clicked node (floating card over the graph). */
export function NodeInspector() {
  const s = useIcde();
  const id = s.selectedNode;
  if (!id) return null;
  const n = loadedObserved(s.nb.value, s.branches, s.retained).nodes.find((m) => m.id === id);
  const label = n?.label ?? s.detail.value?.entity_labels?.[id] ?? null;
  const isSeed = s.seeds.some((x) => x.id === id);
  const generation = s.stage === "generation" && s.page === "workspace";
  const exact = s.nodeCounts.value?.counts[id];
  const owner = s.branches.find((b) => b.owner === id);
  return (
    <section className="w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-3 text-[13px] shadow-lg" data-testid="node-inspector" aria-label={`Entity ${display(id, label)}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-semibold text-slate-900" title={label && label !== id ? `${label} — ${id}` : id}>
            {display(id, label)}
          </div>
        </div>
        <button type="button" aria-label="Close entity details" className="rounded p-0.5 text-slate-500 hover:bg-slate-100" onClick={() => s.selectNode(null)}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="mt-1 text-[12.5px] text-slate-600">
        {n ? `${fmtInt(n.degree)} connections in the observed graph` : "Not part of the drawn neighborhood"}
        {exact ? ` · ${fmtInt(exact.unshown_incident_triples)} not drawn` : ""}
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        <Btn small onClick={() => useGraphUi.setState({ previewNode: id })} testId="node-preview">
          Expand neighbors
        </Btn>
        {generation ? (
          isSeed ? (
            <Btn small onClick={() => s.removeSeed(id)}>
              Remove from selection
            </Btn>
          ) : (
            <Btn small onClick={() => s.addSeed({ id, label })} testId="node-add-seed">
              Select entity
            </Btn>
          )
        ) : null}
        <Btn small onClick={() => s.fitTo([id])} testId="node-recenter">
          Center on entity
        </Btn>
        <Btn small onClick={() => s.togglePin(id)} pressed={s.pinned.includes(id)}>
          {s.pinned.includes(id) ? "Unpin" : "Pin"}
        </Btn>
        {owner ? (
          <Btn small onClick={() => s.collapseBranch(id)} testId="node-collapse">
            Collapse branch
          </Btn>
        ) : null}
        <Btn small onClick={() => s.hideNode(id)}>
          Hide
        </Btn>
      </div>
    </section>
  );
}
