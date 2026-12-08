/**
 * Left contextual sidebar: dataset, entity search, selected entities, neighbourhood, region and the one
 * action that retrieves the region's candidate triples.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { archiveApi, isAbort } from "../archiveApi";
import type { EntityHit } from "../archiveTypes";
import { UI } from "../copy";
import { display, fmtInt } from "../selectors";
import { SEED_CAP, useIcde } from "../store";
import type { WorkflowUI } from "../visibility";
import { DatasetPicker } from "./DatasetPicker";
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

function NeighborhoodControls() {
  const s = useIcde();
  const nb = s.nb.value;
  return (
    <section data-testid="neighborhood">
      <SideLabel>Neighbourhood</SideLabel>
      <Segmented
        label="Neighbourhood"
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

const MODE_TEXT = { seeds: "Selected entities", displayed: "Visible neighbourhood", selected: "Selected nodes" } as const;

function RegionControls() {
  const s = useIcde();
  const draft = s.draftScope();
  const dirty = s.scopeDirty();
  const conflict = s.scopeConflict();
  const retrieved = s.committed && !dirty;
  const exploreLabel = s.cand.state === "loading" ? UI.retrievingCandidates : dirty && s.committed ? UI.updateCandidates : UI.exploreCandidates;
  return (
    <section data-testid="scope-box">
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
  const regime = (d.regime ?? "—").toString().toLowerCase();
  const train = fmtInt(d.split_counts?.train ?? null);
  const nEnt = typeof sec.n_entities === "number" ? fmtInt(sec.n_entities) : null;
  return (
    <p className="mt-2 text-[13px] font-semibold leading-snug text-slate-800" data-testid="dataset-summary">
      <span className="capitalize">{regime}</span> knowledge graph
      {" · "}
      <span className="font-bold text-blue-700">{train}</span> training triples
      {nEnt != null ? (
        <>
          {" · "}
          <span className="font-bold text-teal-700">{nEnt}</span> entities
        </>
      ) : null}
    </p>
  );
}

/** The sidebar of the current workflow state (see deriveUI): nothing appears before it can be used. */
export function Sidebar({ ui }: { ui: WorkflowUI }) {
  const s = useIcde();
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
      {ui.showRegionControls ? <RegionControls /> : null}
      {!generation && s.committed ? <RegionSummary /> : null}
    </div>
  );
}
