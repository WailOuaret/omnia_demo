import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { archiveApi, isAbort } from "../archiveApi";
import type { EntityHit, RelationHit } from "../archiveTypes";
import { COUNT_TEXT, EDGE_PRESETS, HARD_EDGE_CAP, HARD_NODE_CAP, NODE_PRESETS } from "../graphConfig";
import { display, fmtInt } from "../selectors";
import { SEED_CAP, useIcde } from "../store";
import { useObservedSelection } from "./IcdeGraph";
import { Badge, Btn, Notice, Segmented, Spinner } from "./ui";

const PAGE = 10;

/** Entity search: typing invalidates old results immediately; only the latest query can be chosen. */
export function EntitySearch() {
  const s = useIcde();
  const [raw, setRaw] = useState("");
  const [offset, setOffset] = useState(0);
  const [res, setRes] = useState<{ q: string; offset: number; total: number; items: (EntityHit & { reason?: string })[]; kind: "search" | "suggest" } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [retry, setRetry] = useState(0);
  const listId = useId();
  const reqRef = useRef<AbortController | null>(null);
  const epoch = s.epoch;

  useEffect(() => {
    reqRef.current?.abort();
    setRes(null);
    setActive(-1);
    setErr(null);
    const q = raw.trim();
    const ctl = new AbortController();
    reqRef.current = ctl;
    setState("loading");
    const t = window.setTimeout(
      () => {
        const p = q
          ? archiveApi.entities(s.dataset, q, offset, PAGE, ctl.signal).then((r) => ({ q, offset, total: r.total, items: r.items, kind: "search" as const }))
          : archiveApi.suggestions(s.dataset, ctl.signal).then((r) => ({ q: "", offset: 0, total: r.items.length, items: r.items, kind: "suggest" as const }));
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
  }, [raw, offset, s.dataset, epoch, retry]);

  const items = state === "ready" && res ? res.items : [];
  const labelCount = new Map<string, number>();
  items.forEach((i) => labelCount.set((i.label ?? "").toLowerCase(), (labelCount.get((i.label ?? "").toLowerCase()) ?? 0) + 1));
  const pick = (it: EntityHit) => {
    if (useIcde.getState().epoch !== epoch) return;
    s.addSeed({ id: it.id, label: it.label });
    setRaw("");
    setOffset(0);
  };
  return (
    <div>
      <label htmlFor="icde-entity-search" className="mb-1 block text-xs font-semibold text-slate-700">
        Find an entity (label or exact id)
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
        <input
          id="icde-entity-search"
          data-testid="entity-search"
          value={raw}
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
          placeholder="e.g. Q30, a name, 08260…"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
          className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-8 text-sm"
        />
        {raw ? (
          <button type="button" aria-label="Clear search" onClick={() => setRaw("")} className="absolute right-2 top-2 rounded p-0.5 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="mt-1 min-h-[16px] text-[11px] text-slate-500" aria-live="polite">
        {state === "loading" ? <Spinner label={raw.trim() ? "Searching…" : "Loading suggestions…"} /> : null}
        {state === "error" ? (
          <span className="text-rose-700">
            {err}{" "}
            <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>
              retry
            </button>
          </span>
        ) : null}
        {state === "ready" && res?.kind === "suggest" ? "Suggested starting points (archived rankings and guided cases)" : null}
        {state === "ready" && res?.kind === "search" ? (res.total ? `${fmtInt(res.total)} match(es), showing ${res.offset + 1}–${res.offset + res.items.length}` : `No entity matches “${res.q}”.`) : null}
      </div>
      {items.length ? (
        <ul id={listId} role="listbox" aria-label="Entity results" className="mt-1 max-h-56 overflow-auto rounded-lg border border-slate-200" data-testid="entity-results">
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
                    {it.label && (labelCount.get(it.label.toLowerCase()) ?? 0) > 1 ? <Badge tone="yellow">same name, different id</Badge> : null}
                  </span>
                  {it.label ? <span className="block truncate font-mono text-[11px] text-slate-500">{it.id}{"reason" in it && it.reason ? ` · ${it.reason}` : ""}</span> : null}
                </span>
                <span className="shrink-0 text-[11px] text-slate-500">deg {it.degree}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {res?.kind === "search" && res.total > PAGE ? (
        <div className="mt-1 flex items-center justify-between text-xs">
          <Btn small disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
            Previous
          </Btn>
          <Btn small disabled={offset + PAGE >= res.total} onClick={() => setOffset(offset + PAGE)} testId="search-next">
            Next
          </Btn>
        </div>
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
        .relations(s.dataset, q.trim(), offset, 30, ctl.signal)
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
    <div data-testid={testId}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">{title}</span>
        <button type="button" className="text-xs text-blue-700 underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "close" : value.length ? `${value.length} chosen · edit` : "all · choose"}
        </button>
      </div>
      {value.length ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {value.map((r) => (
            <Badge key={r} tone="blue" title={r}>
              {display(r, names[r] ?? null)}
            </Badge>
          ))}
        </div>
      ) : null}
      {open ? (
        <div className="mt-1 rounded-lg border border-slate-200 p-2">
          <input value={q} onChange={(e) => (setQ(e.target.value), setOffset(0))} placeholder="Search relations" aria-label={`Search relations for ${title}`} className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs" />
          {err ? <p className="mt-1 text-xs text-rose-700">{err}</p> : null}
          <ul className="mt-1 max-h-40 overflow-auto">
            {(page?.items ?? []).map((r) => (
              <li key={r.id}>
                <label className="flex items-center gap-2 py-0.5 text-xs">
                  <input type="checkbox" checked={draft.includes(r.id)} onChange={(e) => setDraft(e.target.checked ? [...draft, r.id] : draft.filter((x) => x !== r.id))} />
                  <span className="min-w-0 flex-1 truncate" title={r.id}>
                    {display(r.id, r.label)}
                  </span>
                  <span className="text-slate-500">{fmtInt(r.count)}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
            <span>{page ? `${page.total} relation(s)` : "…"}</span>
            <span className="flex gap-1">
              <Btn small disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 30))}>
                ‹
              </Btn>
              <Btn small disabled={!page || offset + 30 >= page.total} onClick={() => setOffset(offset + 30)}>
                ›
              </Btn>
            </span>
          </div>
          <div className="mt-1 flex justify-end gap-1">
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

export function ScopePanel() {
  const s = useIcde();
  const nb = s.nb.value;
  const draft = s.draftScope();
  const dirty = s.scopeDirty();
  const conflict = s.scopeConflict();
  const shown = useObservedSelection();
  const run = s.detailDs.value?.section.run;
  return (
    <div className="space-y-3" data-testid="scope-panel">
      <EntitySearch />
      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            Seeds ({s.seeds.length}/{SEED_CAP})
          </span>
          {s.seeds.length ? (
            <button type="button" className="text-xs text-blue-700 underline" onClick={s.clearSeeds}>
              clear all
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1" data-testid="seed-chips">
          {s.seeds.length === 0 ? <span className="text-xs text-slate-500">No seed: search an entity above.</span> : null}
          {s.seeds.map((x) => (
            <span key={x.id} className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-1.5 py-0.5 text-[12px] text-white" title={x.id}>
              {display(x.id, x.label)}
              <button type="button" aria-label={`Remove seed ${display(x.id, x.label)}`} onClick={() => s.removeSeed(x.id)} className="rounded hover:bg-slate-700">
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      </div>

      <fieldset className="space-y-2 rounded-lg border border-slate-200 p-2">
        <legend className="px-1 text-xs font-semibold text-slate-700">Observed graph view</legend>
        <Segmented small label="Hops" value={String(s.hops) as "1" | "2" | "3"} onChange={(v) => s.setView({ hops: Number(v) as 1 | 2 | 3 })} options={[{ value: "1", label: "1 hop" }, { value: "2", label: "2 hops" }, { value: "3", label: "3 hops" }]} testId="hops" />
        <Segmented small label="Direction" value={s.direction} onChange={(v) => s.setView({ direction: v })} options={[{ value: "both", label: "both" }, { value: "out", label: "outgoing" }, { value: "in", label: "incoming" }]} testId="direction" />
        <label className="flex items-center justify-between gap-2 text-xs text-slate-600">
          node cap
          <select value={s.nodeCap} onChange={(e) => s.setView({ nodeCap: Number(e.target.value) })} className="rounded border border-slate-300 px-1 py-0.5 text-xs" aria-label="Node cap">
            {NODE_PRESETS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 text-xs text-slate-600">
          edge cap
          <select value={s.edgeCap} onChange={(e) => s.setView({ edgeCap: Number(e.target.value) })} className="rounded border border-slate-300 px-1 py-0.5 text-xs" aria-label="Edge cap">
            {EDGE_PRESETS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <p className="text-[11px] leading-snug text-slate-500">
          Caps choose the observed base view (default 60 nodes / 120 edges). The whole canvas never exceeds {HARD_NODE_CAP} nodes / {HARD_EDGE_CAP} edges, including candidates, evidence and session edges.
        </p>
        <RelationFilter title="Observed relations shown (view filter, not the candidate scope)" value={s.observedRelations} onApply={(ids) => s.setView({ observedRelations: ids })} testId="observed-relation-filter" />
        <p className="text-[11px] text-slate-500" aria-live="polite" data-testid="nb-status">
          {s.nb.state === "loading" ? "Loading observed neighbourhood…" : s.nb.state === "error" ? <span className="text-rose-700">{s.nb.error}</span> : nb ? `${nb.counts.displayed_nodes} of ${nb.counts.available_is_lower_bound ? "≥" : ""}${nb.counts.available_nodes} reachable nodes shown${nb.counts.truncated ? " (capped)" : ""}` : "Add a seed to see its observed neighbourhood."}
        </p>
        {nb?.unknown_seeds?.length ? <Notice tone="yellow">Not in the training graph: {nb.unknown_seeds.join(", ")}</Notice> : null}
        <div className="flex flex-wrap gap-1">
          <Btn small onClick={s.resetView} title="Reset hops, filters, expansions and positions (keeps seeds and scope)">
            Reset view
          </Btn>
          {s.hidden.length ? (
            <Btn small onClick={s.unhideAll}>
              Show {s.hidden.length} hidden
            </Btn>
          ) : null}
          <Btn small disabled={!s.viewHistory.length} onClick={s.back} testId="scope-back">
            Back
          </Btn>
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-2" data-testid="scope-box">
        <legend className="px-1 text-xs font-semibold text-blue-900">Explore archived candidates for this region</legend>
        <Segmented
          small
          label="Scope entities"
          value={s.scopeMode}
          onChange={(v) => s.setScope({ scopeMode: v })}
          options={[
            { value: "seeds", label: `Seeds (${s.seeds.length})` },
            { value: "selected", label: `Selected (${s.selection.length})`, title: "Click nodes in the graph; Ctrl/Cmd-click to add or remove from the selection" },
            { value: "displayed", label: `Displayed (${shown.nodes.length})`, disabled: s.nb.state !== "ready", title: COUNT_TEXT.displayedScope },
          ]}
          testId="scope-mode"
        />
        <Segmented
          small
          label="Endpoint policy"
          value={s.policy}
          onChange={(v) => s.setScope({ policy: v })}
          options={[
            { value: "head", label: "head in scope" },
            { value: "either", label: "head or tail" },
            { value: "both", label: "both ends" },
          ]}
          testId="policy"
        />
        <Segmented
          small
          label="Population"
          value={s.population}
          onChange={(v) => s.setScope({ population: v })}
          options={[
            { value: "global_topB", label: `archived top-${run?.B ?? "B"}`, title: COUNT_TEXT.globalTopB },
            { value: "stored_pool", label: `stored pool (P=${run?.P ?? "?"})`, title: COUNT_TEXT.storedPool },
          ]}
          testId="population"
        />
        <RelationFilter title="Candidate relations" value={s.candidateRelations} onApply={(ids) => s.setScope({ candidateRelations: ids })} testId="candidate-relation-filter" />
        <p className="text-[11px] leading-snug text-slate-600" data-testid="scope-definition">
          {s.scopeMode === "displayed" ? `${COUNT_TEXT.displayedScope} ` : ""}
          {s.population === "global_topB" ? COUNT_TEXT.globalTopB : COUNT_TEXT.storedPool} Inclusion: {s.policy === "head" ? "the head is in the scope" : s.policy === "either" ? "head or tail is in the scope" : "both ends are in the scope"}.
          {draft ? ` Draft: ${draft.entityIds.length} entit(y/ies).` : ""}
        </p>
        {conflict ? (
          <Notice tone="rose" testId="scope-conflict">
            {conflict}
          </Notice>
        ) : null}
        <p className="text-[11px] leading-snug text-slate-600">
          Filters the candidates the HPC run already produced (campaign {run?.campaign ?? "—"}, seed {run?.seed ?? "—"}, B={run?.B ?? "—"}, P={run?.P ?? "—"}). Nothing is generated now; global ranks are kept.
        </p>
        <Btn variant="primary" onClick={() => void s.commitScope()} disabled={!draft || s.cand.state === "loading"} testId="load-archived" title={draft ? `${draft.entityIds.length} entit(y/ies), ${draft.policy}` : "Choose entities first"}>
          {s.cand.state === "loading" ? "Reading archive…" : dirty && s.committed ? "Scope changed · load archived candidates" : "Show archived candidates"}
        </Btn>
        {s.committed ? (
          <p className="text-[11px] text-slate-600" data-testid="committed-scope">
            Loaded scope: {s.committed.entityIds.length} entit(y/ies), {s.committed.policy}, {s.committed.population === "global_topB" ? "top-B" : "stored pool"}
            {s.committed.candidateRelationIds.length ? `, ${s.committed.candidateRelationIds.length} relation(s)` : ""}
            {dirty ? <strong className="ml-1 text-amber-700">(scope changed — the list and overlay still show the loaded scope; reload to update)</strong> : null}{" "}
            <button type="button" className="underline" onClick={s.clearScope}>
              clear
            </button>
          </p>
        ) : null}
      </fieldset>
    </div>
  );
}
