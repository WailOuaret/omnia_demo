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
  const items = deriveStageSummary({
    hasScope: Boolean(s.committed),
    loading: s.cand.state === "loading",
    error: s.cand.state === "error",
    total: s.cand.value?.total ?? null,
    counts: s.cand.value?.counts ?? null,
    structuralState: det?.section.structural?.state ?? null,
    semanticState: det?.section.semantic?.state ?? null,
    rowsLoaded: s.cand.value?.rows ?? [],
    selected: s.selectedKey ? s.rowsByKey[s.selectedKey] ?? null : null,
    session: s.session,
    adaptationRecords: (s.adaptList.value?.records ?? []).filter((r) => r.dataset === s.dataset).length,
  });
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]" aria-label="Archived evidence availability" data-testid="stage-strip">
      {items.map((it) => (
        <li key={it.key} className="flex items-center gap-1" title={it.detail}>
          <span className="text-slate-500">{it.title}:</span>
          <span className={`font-semibold ${TONE[it.state]}`}>{WORD[it.state]}</span>
          <span className="hidden text-slate-500 xl:inline">({it.detail})</span>
        </li>
      ))}
    </ul>
  );
}
