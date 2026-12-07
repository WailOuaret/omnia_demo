/**
 * Left contextual sidebar: dataset, entity search, selected entities, neighbourhood, region and the one
 * action that retrieves the region's candidate triples. Low-frequency settings (direction, relation
 * filters, endpoint rule, candidate set, proposal display, canvas limits) live in the Advanced options
 * dialog, closed by default.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { archiveApi, isAbort } from "../archiveApi";
import type { EntityHit, RelationHit } from "../archiveTypes";
import { UI } from "../copy";
import { EDGE_PRESETS, NODE_PRESETS } from "../graphConfig";
import { display, fmtInt } from "../selectors";
import { SEED_CAP, useIcde } from "../store";
import type { WorkflowUI } from "../visibility";
import { DatasetPicker } from "./DatasetPicker";
import { useObservedSelection } from "./IcdeGraph";
import { Badge, Btn, Notice, Segmented, Spinner } from "./ui";
export { SEED_CAP };

const PAGE = 10;

function SideLabel({ children, htmlFor, id }: { children: ReactNode; htmlFor?: string; id?: string }) {
  return htmlFor ? (
    <label htmlFor={htmlFor} id={id} className="mb-1.5 block text-[13px] font-semibold text-slate-800">
      {children}
    </label>
  ) : (
    <h2 id={id} className="mb-1.5 text-[13px] font-semibold text-slate-800">
      {children}
    </h2>
  );
}

/** Entity search over the whole observed graph: typing invalidates old results; only the latest query can be chosen. */
export function EntitySearch() {
  const s = useIcde();
  const [raw, setRaw] = useState("");
  const [offset, setOffset] = useState(0);
  const [res, setRes] = useState<{ q: string; offset: number; total: number; items: (EntityHit & { reason?: string })[]; kind: "search" | "suggest" } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [retry, setRetry] = useState(0);
  const [focused, setFocused] = useState(false);
  const listId = useId();
  const reqRef = useRef<AbortController | null>(null);
  const epoch = s.epoch;
  const dataset = s.dataset;
  const noSeeds = s.seeds.length === 0;

  useEffect(() => {
    reqRef.current?.abort();
    setRes(null);
    setActive(-1);
    setErr(null);
    if (!dataset) {
      setState("idle");
      return;
    }
    const q = raw.trim();
    const ctl = new AbortController();
    reqRef.current = ctl;
    setState("loading");
    const t = window.setTimeout(
      () => {
        const p = q
          ? archiveApi.entities(dataset, q, offset, PAGE, ctl.signal).then((r) => ({ q, offset, total: r.total, items: r.items, kind: "search" as const }))
          : archiveApi.suggestions(dataset, ctl.signal).then((r) => ({ q: "", offset: 0, total: r.items.length, items: r.items, kind: "suggest" as const }));
        p.then((r) => {
          if (ctl.signal.aborted) return;
          setRes(r);
          setState("ready");
        }).catch((e) => {
          if (isAbort(e) || ctl.signal.aborted) return;
          setErr(e instanceof Error ? e.message : String(e));
          setState("error");
        });
      },
      q ? 200 : 0,
    );
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [raw, offset, dataset, epoch, retry]);

  // suggestions are offered until an entity is chosen (or while the field is focused); search results while typing
  const open = Boolean(raw.trim()) || noSeeds || focused;
  const items = open && state === "ready" && res ? res.items : [];
  const labelCount = new Map<string, number>();
  items.forEach((i) => labelCount.set((i.label ?? "").toLowerCase(), (labelCount.get((i.label ?? "").toLowerCase()) ?? 0) + 1));
  const pick = (it: EntityHit) => {
    if (useIcde.getState().epoch !== epoch) return;
    s.addSeed({ id: it.id, label: it.label });
    setRaw("");
    setOffset(0);
    setFocused(false);
  };
  return (
    <section data-testid="entity-search-section">
      <SideLabel htmlFor="icde-entity-search">Search entity</SideLabel>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
        <input
          id="icde-entity-search"
          data-testid="entity-search"
          value={raw}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setRaw(e.target.value);
            setOffset(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && items.length) {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp" && items.length) {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && items[active]) {
              e.preventDefault();
              pick(items[active]);
            } else if (e.key === "Escape") {
              setRaw("");
            }
          }}
          placeholder="Name or exact id"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
          className="w-full rounded-md border border-slate-300 py-2 pl-8 pr-8 text-sm"
        />
        {raw ? (
          <button type="button" aria-label="Clear search" onClick={() => setRaw("")} className="absolute right-2 top-2 rounded p-0.5 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-1 min-h-[16px] text-[12px] text-slate-600" aria-live="polite">
          {state === "loading" ? <Spinner label={raw.trim() ? "Searching…" : "Loading suggestions…"} /> : null}
          {state === "error" ? (
            <span className="text-rose-700">
              {err}{" "}
              <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>
                retry
              </button>
            </span>
          ) : null}
          {state === "ready" && res?.kind === "suggest" ? "Suggestions" : null}
          {state === "ready" && res?.kind === "search" ? (res.total ? `${fmtInt(res.total)} match${res.total === 1 ? "" : "es"}` : `No entity matches “${res.q}”.`) : null}
        </div>
      ) : null}
      {items.length ? (
        <ul id={listId} role="listbox" aria-label="Entities" className="mt-1 max-h-60 overflow-auto rounded-md border border-slate-200 bg-white" data-testid="entity-results" onMouseDown={(e) => e.preventDefault()}>
          {items.map((it, i) => (
            <li key={it.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                data-testid={`entity-result-${it.id}`}
                onClick={() => pick(it)}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-start justify-between gap-2 px-2.5 py-1.5 text-left ${i === active ? "bg-blue-50" : "hover:bg-slate-50"}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm text-slate-900">
                    {display(it.id, it.label)}
                    {it.label && (it.duplicate_label || (labelCount.get(it.label.toLowerCase()) ?? 0) > 1) ? <Badge tone="yellow">same name, different id</Badge> : null}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">
                    <span className="font-mono">{it.label ? it.id : "label unavailable"}</span> · {fmtInt(it.degree)} connection{it.degree === 1 ? "" : "s"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {open && res?.kind === "search" && res.total > PAGE ? (
        <div className="mt-1 flex items-center justify-between text-xs" onMouseDown={(e) => e.preventDefault()}>
          <Btn small disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
            Previous
          </Btn>
          <span className="text-slate-500">
            {res.offset + 1}–{res.offset + res.items.length}
          </span>
          <Btn small disabled={offset + PAGE >= res.total} onClick={() => setOffset(offset + PAGE)} testId="search-next">
            Next
          </Btn>
        </div>
      ) : null}
    </section>
  );
}

function SelectedEntities() {
  const s = useIcde();
  if (!s.seeds.length) return null;
  // entities are changed in Candidate Generation only (a later stage keeps the region of its candidate)
  const editable = s.stage === "generation" && s.page === "workspace";
  return (
    <section data-testid="selected-entities">
      <div className="mb-1.5 flex items-center justify-between">
        <SideLabel>{s.seeds.length === 1 ? "Selected entity" : `Selected entities (${s.seeds.length})`}</SideLabel>
        {editable && s.seeds.length > 1 ? (
          <button type="button" className="text-xs text-slate-600 underline" onClick={s.clearSeeds}>
            Clear
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1" data-testid="seed-chips">
        {s.seeds.map((x) => (
          <span key={x.id} className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-[13px] text-white" title={x.label ? `${x.label} — ${x.id}` : `${x.id} (label unavailable)`}>
            <span className="truncate">{display(x.id, x.label)}</span>
            {editable ? (
              <button type="button" aria-label={`Remove ${display(x.id, x.label)}`} onClick={() => s.removeSeed(x.id)} className="rounded p-0.5 hover:bg-slate-700">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </span>
        ))}
      </div>
    </section>
  );
}

function HelpTip({ text, testId }: { text: string; testId: string }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  return (
    <span className="relative ml-1 inline-flex align-middle">
      <button
        type="button"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-400 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        aria-label="Help"
        aria-expanded={open}
        aria-controls={tipId}
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        i
      </button>
      {open ? (
        <span
          id={tipId}
          role="tooltip"
          className="absolute left-0 top-5 z-20 w-64 rounded-md border border-slate-200 bg-white p-2 text-[12px] font-normal leading-snug text-slate-700 shadow-md"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}

function NeighborhoodControls() {
  const s = useIcde();
  const nb = s.nb.value;
  return (
    <section data-testid="neighborhood">
      <SideLabel>
        Neighborhood
        <HelpTip text={UI.neighborhoodHelp} testId="neighborhood-help" />
      </SideLabel>
      <Segmented
        label="Neighborhood"
        value={String(s.hops) as "1" | "2" | "3"}
        onChange={(v) => s.setView({ hops: Number(v) as 1 | 2 | 3 })}
        options={[
          { value: "1", label: "1 hop" },
          { value: "2", label: "2 hops" },
          { value: "3", label: "3 hops" },
        ]}
        testId="hops"
      />
      {s.nb.state === "loading" ? (
        <p className="mt-1.5" data-testid="nb-status">
          <Spinner label={UI.loadingGraph} />
        </p>
      ) : s.nb.state === "error" ? (
        <p className="mt-1.5 text-[12px] text-rose-700" data-testid="nb-status" role="alert">
          {s.nb.error}{" "}
          <button type="button" className="underline" onClick={() => void s.loadNeighborhood({ fit: true })}>
            Retry
          </button>
        </p>
      ) : null}
      {nb?.unknown_seeds?.length ? <Notice tone="yellow">Not in this dataset's observed graph: {nb.unknown_seeds.join(", ")}</Notice> : null}
      {s.direction !== "both" || s.observedRelations.length ? (
        <p className="mt-1.5 text-[12px] text-slate-600" data-testid="view-filter-note">
          Showing {s.direction === "in" ? "incoming relationships only" : s.direction === "out" ? "outgoing relationships only" : "both directions"}
          {s.observedRelations.length ? `, ${s.observedRelations.length} relation${s.observedRelations.length === 1 ? "" : "s"}` : ""}.{" "}
          <button type="button" className="underline" onClick={() => s.setView({ direction: "both", observedRelations: [] })}>
            Show all
          </button>
        </p>
      ) : null}
    </section>
  );
}

const MODE_TEXT = { seeds: "Selected entities", displayed: "Visible neighborhood", selected: "Selected nodes" } as const;

function RegionControls({ onAdvanced }: { onAdvanced: () => void }) {
  const s = useIcde();
  const shown = useObservedSelection();
  const draft = s.draftScope();
  const dirty = s.scopeDirty();
  const conflict = s.scopeConflict();
  const tipId = useId();
  const options = [
    { value: "seeds" as const, label: `Selected entities (${s.seeds.length})` },
    { value: "displayed" as const, label: `Visible neighborhood (${shown.nodes.length})`, disabled: s.nb.state !== "ready" },
    ...(s.selection.length || s.scopeMode === "selected" ? [{ value: "selected" as const, label: `Selected nodes (${s.selection.length})` }] : []),
  ];
  const retrieved = s.committed && !dirty;
  const exploreLabel = s.cand.state === "loading" ? UI.retrievingCandidates : dirty && s.committed ? UI.updateCandidates : UI.exploreCandidates;
  return (
    <section data-testid="scope-box" aria-labelledby="candidates-scope-title">
      <h2 id="candidates-scope-title" className="mb-1.5 text-[13px] font-semibold text-slate-800">
        Candidate exploration
        <HelpTip text={UI.scopeHelp} testId="scope-help" />
      </h2>
      <div aria-describedby={tipId}>
        <Segmented label="Candidate exploration" value={s.scopeMode} onChange={(v) => s.setScope({ scopeMode: v })} options={options} testId="scope-mode" />
      </div>
      <p id={tipId} className="sr-only">
        {UI.regionTooltip}
      </p>
      {conflict ? (
        <div className="mt-2">
          <Notice tone="rose" testId="scope-conflict">
            {conflict}
          </Notice>
        </div>
      ) : null}
      {s.committed && dirty ? (
        <div className="mt-2 space-y-2" data-testid="region-changed" role="status">
          <p className="text-[12.5px] font-medium text-amber-900">{UI.regionChanged}</p>
          <Btn variant="primary" onClick={() => void s.commitScope()} disabled={!draft || s.cand.state === "loading"} testId="load-archived">
            {exploreLabel}
          </Btn>
        </div>
      ) : null}
      {!retrieved && !(s.committed && dirty) ? (
        <div className="icde-action-dock mt-3">
          <Btn variant="primary" onClick={() => void s.commitScope()} disabled={!draft || s.cand.state === "loading"} testId="load-archived">
            {exploreLabel}
          </Btn>
        </div>
      ) : null}
      {retrieved ? <span className="sr-only" data-testid="committed-scope">{MODE_TEXT[s.scopeMode]}</span> : null}
      <button type="button" className="mt-3 inline-flex items-center gap-1 text-[12.5px] text-slate-600 underline-offset-2 hover:underline" onClick={onAdvanced} data-testid="advanced-open">
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
        {UI.advancedOptions}
      </button>
    </section>
  );
}

/** Later stages: return to Candidate Generation to change the entity selection (no duplicate region stats). */
function RegionSummary() {
  const s = useIcde();
  const c = s.committed;
  if (!c) return null;
  return (
    <section data-testid="region-summary">
      <button type="button" className="text-[12.5px] text-blue-700 underline-offset-2 hover:underline" onClick={() => s.goToStage("generation")} data-testid="change-region">
        Change entity or selection
      </button>
    </section>
  );
}

function DatasetSummary() {
  const s = useIcde();
  const d = s.datasets.find((x) => x.id === s.dataset);
  const det = s.detailDs.value;
  if (s.detailDs.state === "loading") return <Spinner label="Opening dataset…" />;
  if (!d || !det) return null;
  const sec = det.section as { n_entities?: number | null };
  // an earlier review of this dataset kept by this browser: offered while this visit has no decision of its own
  const offer = s.resumable && s.session && !s.session.decisions.length;
  const regime = (d.regime ?? "—").toString().toLowerCase();
  const train = fmtInt(d.split_counts?.train ?? null);
  const nEnt = typeof sec.n_entities === "number" ? fmtInt(sec.n_entities) : null;
  return (
    <>
      <p className="mt-2 text-[13px] font-semibold leading-snug text-slate-800" data-testid="dataset-summary">
        <span>
          {d.id} (on graph) is a {regime} KG.
        </span>
        <br />
        <span className="font-medium text-slate-700">
          It has{" "}
          <span className="font-bold text-blue-700">{train}</span> training triples
          {nEnt != null ? (
            <>
              {" · "}
              <span className="font-bold text-teal-700">{nEnt}</span> entities
            </>
          ) : null}
          .
        </span>
      </p>
      {offer ? (
        <p className="mt-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[12.5px] text-slate-700" data-testid="resume-offer">
          This browser kept your earlier review of {d.id}.{" "}
          <button type="button" className="font-medium text-blue-700 underline-offset-2 hover:underline disabled:text-slate-500" onClick={() => void s.resumeLastSession()} disabled={s.sessionState === "loading"} data-testid="resume-review">
            Resume earlier review
          </button>
        </p>
      ) : null}
    </>
  );
}

/** The sidebar of the current workflow state (see deriveUI): nothing appears before it can be used. */
export function Sidebar({ ui }: { ui: WorkflowUI }) {
  const s = useIcde();
  const [advanced, setAdvanced] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const openAdvanced = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAdvanced(true);
  };
  const generation = s.stage === "generation" && s.page === "workspace";
  return (
    <div className="space-y-5" data-testid="sidebar">
      <section>
        <SideLabel id="dataset-label">Dataset</SideLabel>
        <DatasetPicker />
        {s.dataset ? <DatasetSummary /> : null}
      </section>
      {ui.showEntitySearch ? <EntitySearch /> : null}
      {s.dataset && s.datasetVersion ? <SelectedEntities /> : null}
      {ui.showRegionControls ? <NeighborhoodControls /> : null}
      {ui.showRegionControls ? <RegionControls onAdvanced={openAdvanced} /> : null}
      {!generation && s.committed ? <RegionSummary /> : null}
      {advanced ? (
        <AdvancedDialog
          onClose={() => {
            setAdvanced(false);
            window.requestAnimationFrame(() => opener.current?.focus());
          }}
        />
      ) : null}
    </div>
  );
}

/** Multi-select relation filter with a draft: nothing is queried until Apply. */
export function RelationFilter({ title, value, onApply, testId }: { title: string; value: string[]; onApply: (ids: string[]) => void; testId: string }) {
  const s = useIcde();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ total: number; items: RelationHit[] } | null>(null);
  const [draft, setDraft] = useState<string[]>(value);
  const [names, setNames] = useState<Record<string, string | null>>({});
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      archiveApi
        .relations(s.dataset, q.trim(), offset, 20, ctl.signal)
        .then((r) => {
          setPage(r);
          setNames((n) => ({ ...n, ...Object.fromEntries(r.items.map((i) => [i.id, i.label])) }));
          setErr(null);
        })
        .catch((e) => !isAbort(e) && setErr(e instanceof Error ? e.message : String(e)));
    }, 180);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [open, q, offset, s.dataset]);
  return (
    <div data-testid={testId} className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-slate-800">{title}</span>
        <button type="button" className="text-[13px] text-blue-700 underline-offset-2 hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Close" : value.length ? `${value.length} chosen · Edit` : "All · Choose"}
        </button>
      </div>
      {value.length ? (
        <div className="mt-1 flex min-w-0 flex-wrap gap-1">
          {value.map((r) => (
            <Badge key={r} tone="blue" title={r}>
              {display(r, names[r] ?? null)}
            </Badge>
          ))}
        </div>
      ) : null}
      {open ? (
        <div className="mt-1.5 min-w-0 rounded-md border border-slate-200 p-2">
          <input value={q} onChange={(e) => (setQ(e.target.value), setOffset(0))} placeholder="Search relations" aria-label={`Search relations: ${title}`} className="w-full rounded-md border border-slate-300 px-2 py-1 text-[13px]" />
          {err ? <p className="mt-1 text-xs text-rose-700">{err}</p> : null}
          <ul className="mt-1 max-h-48 overflow-y-auto overflow-x-hidden">
            {(page?.items ?? []).map((r) => (
              <li key={r.id}>
                <label className="flex min-w-0 items-center gap-2 py-0.5 text-[13px]">
                  <input type="checkbox" checked={draft.includes(r.id)} onChange={(e) => setDraft(e.target.checked ? [...draft, r.id] : draft.filter((x) => x !== r.id))} />
                  <span className="min-w-0 flex-1 truncate" title={r.id}>
                    {display(r.id, r.label)}
                  </span>
                  <span className="shrink-0 text-[12px] text-slate-500">{fmtInt(r.count)}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[12px] text-slate-500">
            <span>{page ? `${fmtInt(page.total)} relation${page.total === 1 ? "" : "s"}` : "…"}</span>
            <span className="flex gap-1">
              <Btn small disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))} ariaLabel="Previous relations">
                ‹
              </Btn>
              <Btn small disabled={!page || offset + 20 >= page.total} onClick={() => setOffset(offset + 20)} ariaLabel="Next relations">
                ›
              </Btn>
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap justify-end gap-1">
            <Btn small variant="ghost" onClick={() => setDraft([])}>
              Clear
            </Btn>
            <Btn small variant="ghost" onClick={() => (setDraft(value), setOpen(false))}>
              Cancel
            </Btn>
            <Btn small variant="primary" onClick={() => (onApply([...new Set(draft)].sort()), setOpen(false))}>
              Apply
            </Btn>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Plain wording of the endpoint rule. */
export const POLICY_TEXT: Record<"head" | "either" | "both", string> = {
  head: "Candidates starting in this region",
  either: "Candidates touching this region",
  both: "Candidates inside this region",
};

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-[13px] font-medium text-slate-800">{label}</div>
      {children}
      {hint ? <p className="text-[12px] leading-snug text-slate-500">{hint}</p> : null}
    </div>
  );
}

/** Deliberate dialog for low-frequency settings; every change applies at once and is reversible. */
export function AdvancedDialog({ onClose }: { onClose: () => void }) {
  const s = useIcde();
  const box = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const run = s.detailDs.value?.section.run;
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-[80] !m-0 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-3 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="advanced-title"
        className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl"
        data-testid="advanced-dialog"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
          if (e.key === "Tab" && box.current) {
            const f = [...box.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex='0']")];
            if (!f.length) return;
            if (e.shiftKey && document.activeElement === f[0]) {
              e.preventDefault();
              f[f.length - 1].focus();
            } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
              e.preventDefault();
              f[0].focus();
            }
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 id="advanced-title" ref={heading} tabIndex={-1} className="text-base font-semibold text-slate-900 outline-none">
            {UI.advancedOptions}
          </h2>
          <button type="button" aria-label="Close advanced options" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={onClose} data-testid="advanced-close">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="max-h-[70vh] space-y-5 overflow-y-auto overflow-x-hidden px-4 py-4">
          <fieldset className="min-w-0 space-y-3">
            <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Graph view</legend>
            <Field label="Relationship direction" hint="Changes what is drawn, not the candidate triples.">
              <Segmented
                label="Relationship direction"
                value={s.direction}
                onChange={(v) => s.setView({ direction: v })}
                options={[
                  { value: "both", label: "Both directions" },
                  { value: "out", label: "Outgoing" },
                  { value: "in", label: "Incoming" },
                ]}
                testId="direction"
              />
            </Field>
            <RelationFilter title="Relations shown" value={s.observedRelations} onApply={(ids) => s.setView({ observedRelations: ids })} testId="observed-relation-filter" />
            <Field label="Canvas size" hint="Upper bounds for the drawn neighborhood; expand nodes with their +n badge for more.">
              <div className="flex flex-wrap gap-3 text-[13px] text-slate-700">
                <label className="flex items-center gap-1.5">
                  Nodes
                  <select value={s.nodeCap} onChange={(e) => s.setView({ nodeCap: Number(e.target.value) })} className="rounded border border-slate-300 px-1.5 py-0.5" aria-label="Maximum nodes drawn">
                    {NODE_PRESETS.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  Edges
                  <select value={s.edgeCap} onChange={(e) => s.setView({ edgeCap: Number(e.target.value) })} className="rounded border border-slate-300 px-1.5 py-0.5" aria-label="Maximum edges drawn">
                    {EDGE_PRESETS.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Field>
          </fieldset>
          <fieldset className="min-w-0 space-y-3">
            <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Candidate triples</legend>
            <Field label="Endpoint rule">
              <Segmented
                label="Endpoint rule"
                value={s.policy}
                onChange={(v) => s.setScope({ policy: v })}
                options={[
                  { value: "head", label: "Starts in region", title: POLICY_TEXT.head },
                  { value: "either", label: "Touches region", title: POLICY_TEXT.either },
                  { value: "both", label: "Inside region", title: POLICY_TEXT.both },
                ]}
                testId="policy"
              />
            </Field>
            <Field label="Candidate set" hint={`Top-ranked: each method's recorded top ${run?.B ?? "B"}. Stored pool: every candidate the run saved (up to ${run?.P ?? "P"} per method).`}>
              <Segmented
                label="Candidate set"
                value={s.population}
                onChange={(v) => s.setScope({ population: v })}
                options={[
                  { value: "global_topB", label: "Top-ranked" },
                  { value: "stored_pool", label: "Stored pool" },
                ]}
                testId="population"
              />
            </Field>
            <RelationFilter title="Candidate relations" value={s.candidateRelations} onApply={(ids) => s.setScope({ candidateRelations: ids })} testId="candidate-relation-filter" />
            <Field label="Candidate triples shown" hint="Compare colours each candidate by the method lists that contain it.">
              <Segmented
                label="Candidate triples shown"
                value={s.method === "compare" ? "compare" : "V1"}
                onChange={(v) => s.setMethod(v)}
                options={[
                  { value: "V1", label: "OMNIA+" },
                  { value: "compare", label: "Compare OMNIA and OMNIA+" },
                ]}
                testId="method"
              />
            </Field>
            {s.committed && s.scopeDirty() ? <p className="text-[12.5px] text-amber-800">{UI.regionChanged}</p> : null}
          </fieldset>
          <fieldset className="min-w-0 space-y-2">
            <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">View</legend>
            <div className="flex flex-wrap gap-1.5">
              <Btn small onClick={s.resetView} title="Reset hops, filters, expansions and positions; the selected entities are kept">
                Reset view
              </Btn>
              {s.hidden.length ? (
                <Btn small onClick={s.unhideAll}>
                  Show {s.hidden.length} hidden
                </Btn>
              ) : null}
              {s.viewHistory.length ? (
                <Btn small onClick={s.back} testId="scope-back">
                  Undo navigation
                </Btn>
              ) : null}
            </div>
          </fieldset>
        </div>
        <div className="flex justify-end border-t border-slate-100 px-4 py-3">
          <Btn variant="primary" onClick={onClose} testId="advanced-done">
            Done
          </Btn>
        </div>
      </div>
    </div>
  );
}
