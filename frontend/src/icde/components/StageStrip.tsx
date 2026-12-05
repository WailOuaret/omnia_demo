import { deriveStageSummary, type StageState } from "../selectors";
import { useIcde } from "../store";

const TONE: Record<StageState, string> = {
  recorded: "text-emerald-700",
  partially_recorded: "text-yellow-800",
  not_recorded: "text-slate-600",
  missing: "text-rose-700",
  not_selected: "text-slate-500",
  loading: "text-sky-700",
  error: "text-rose-700",
  session_review: "text-purple-700",
};
const WORD: Record<StageState, string> = {
  recorded: "recorded",
  partially_recorded: "partly recorded",
  not_recorded: "not recorded",
  missing: "missing",
  not_selected: "—",
  loading: "loading",
  error: "error",
  session_review: "session",
};

/** Availability of archived evidence for the current scope and selection. Tracks are independent, not a gate chain. */
export function StageStrip() {
  const s = useIcde();
  const det = s.detailDs.value;
  const run = det?.section.run as { B?: number; P?: number } | undefined;
  const structural = det?.section.structural as { state?: string; n_scored?: number; keep_decision_recorded?: boolean } | undefined;
  const semantic = det?.section.semantic as { state?: string; n?: number } | undefined;
  const items = deriveStageSummary({
    hasScope: Boolean(s.committed),
    loading: s.cand.state === "loading",
    error: s.cand.state === "error",
    total: s.cand.value?.total ?? null,
    counts: s.cand.value?.counts ?? null,
    structuralState: structural?.state ?? null,
    semanticState: semantic?.state ?? null,
    rowsLoaded: s.cand.value?.rows ?? [],
    selected: s.selectedKey ? s.rowsByKey[s.selectedKey] ?? null : null,
    session: s.session,
    adaptationRecords: (s.adaptList.value?.records ?? []).filter((r) => r.dataset === s.dataset).length,
  });
  return (
    <div className="space-y-1" data-testid="stage-strip-wrap">
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]" aria-label="Archived evidence availability" data-testid="stage-strip">
        {items.map((it) => (
          <li key={it.key} className="flex items-center gap-1" title={it.detail}>
            <span className="text-slate-500">{it.title}:</span>
            <span className={`font-semibold ${TONE[it.state]}`}>{WORD[it.state]}</span>
            <span className="hidden text-slate-500 xl:inline">({it.detail})</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-slate-500" data-testid="pipeline-populations">
        Archived populations: generation top-B={run?.B ?? "—"} · structural S7 pool={structural?.state === "recorded" ? structural.n_scored ?? "—" : "missing"} · semantic LLM top-{semantic?.state === "recorded" ? semantic.n ?? 40 : "missing"} · keep/filter decisions{" "}
        {structural?.keep_decision_recorded ? "recorded" : "not recorded"} · adaptation runs for {s.dataset}: {(s.adaptList.value?.records ?? []).filter((r) => r.dataset === s.dataset).length}
        {s.dataset !== "CoDEx-M" ? " (CoDEx-M only in this archive)" : ""}
      </p>
    </div>
  );
}
