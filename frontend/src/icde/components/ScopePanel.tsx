import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { api, type EntityHit, type RelationHit } from "../api";
import { display, useIcde } from "../store";
import { Badge, Btn, Notice, Segmented, Status } from "./ui";

function useDebounced<T>(v: T, ms = 220): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = window.setTimeout(() => setD(v), ms);
    return () => window.clearTimeout(t);
  }, [v, ms]);
  return d;
}

function EntitySearch() {
  const dataset = useIcde((s) => s.dataset);
  const addSeed = useIcde((s) => s.addSeed);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [items, setItems] = useState<(EntityHit & { reason?: string })[]>([]);
  const [total, setTotal] = useState(0);
  const [active, setActive] = useState(0);
  const [suggest, setSuggest] = useState(true);
  useEffect(() => {
    let off = false;
    if (!dq.trim()) {
      api.suggestions(dataset).then((r) => !off && (setItems(r.items), setTotal(r.items.length), setSuggest(true))).catch(() => undefined);
    } else {
      api.entities(dataset, dq, 0, 12).then((r) => !off && (setItems(r.items), setTotal(r.total), setSuggest(false))).catch(() => undefined);
    }
    setActive(0);
    return () => {
      off = true;
    };
  }, [dq, dataset]);
  const pick = (it: EntityHit) => {
    addSeed({ id: it.id, label: it.label });
    setQ("");
  };
  return (
    <div>
      <label htmlFor="icde-entity-search" className="mb-1 block text-xs font-semibold text-slate-700">
        Find an entity
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
        <input
          id="icde-entity-search"
          data-testid="entity-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, items.length - 1));
            if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            if (e.key === "Enter" && items[active]) pick(items[active]);
          }}
          placeholder="Label or id (e.g. Q30, singer, 0826…)"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls="icde-entity-results"
          aria-activedescendant={items[active] ? `ent-${items[active].id}` : undefined}
          className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500"
        />
      </div>
      <p className="mt-1 text-[10px] text-slate-500">
        {suggest ? "Suggested: heads of top-ranked archived candidates" : `${total.toLocaleString()} matches · exact, then prefix, then substring; ties by degree`}
      </p>
      <ul id="icde-entity-results" role="listbox" aria-label="Entity results" className="mt-1 max-h-52 overflow-auto rounded-lg border border-slate-200">
        {items.map((it, i) => (
          <li key={it.id} id={`ent-${it.id}`} role="option" aria-selected={i === active}>
            <button
              type="button"
              data-testid={`entity-result-${it.id}`}
              onClick={() => pick(it)}
              className={`flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-xs ${i === active ? "bg-blue-50" : "hover:bg-slate-50"}`}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-900">{display(it.id, it.label)}</span>
                <span className="block truncate font-mono text-[10px] text-slate-500">{it.id}{it.reason ? ` · ${it.reason}` : ""}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {it.duplicate_label ? <Badge tone="yellow" title="Several entities share this label">dup label</Badge> : null}
                <span className="text-[10px] text-slate-500">deg {it.degree}</span>
              </span>
            </button>
          </li>
        ))}
        {!items.length ? <li className="px-2 py-2 text-xs text-slate-500">No match.</li> : null}
      </ul>
    </div>
  );
}

function RelationFilter() {
  const dataset = useIcde((s) => s.dataset);
  const relations = useIcde((s) => s.relations);
  const setParam = useIcde((s) => s.setParam);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [items, setItems] = useState<RelationHit[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let off = false;
    api.relations(dataset, dq).then((r) => !off && setItems(r.items.slice(0, 30))).catch(() => undefined);
    return () => {
      off = true;
    };
  }, [dq, dataset]);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">Relation filter</span>
        <button type="button" className="text-[11px] text-blue-700 underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "hide" : "choose"}
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {relations.length === 0 ? <span className="text-[11px] text-slate-500">All relations</span> : null}
        {relations.map((r) => (
          <button key={r} type="button" onClick={() => setParam({ relations: relations.filter((x) => x !== r) })} className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-900" aria-label={`Remove relation ${r}`}>
            {items.find((x) => x.id === r)?.label || r} <X className="h-3 w-3" aria-hidden />
          </button>
        ))}
      </div>
      {open ? (
        <div className="mt-1">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search relations" aria-label="Search relations" className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs" />
          <ul className="mt-1 max-h-36 overflow-auto rounded-md border border-slate-200">
            {items.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setParam({ relations: relations.includes(r.id) ? relations.filter((x) => x !== r.id) : [...relations, r.id] })}
                  className={`flex w-full justify-between px-2 py-1 text-left text-[11px] ${relations.includes(r.id) ? "bg-blue-50" : "hover:bg-slate-50"}`}
                >
                  <span className="truncate">{r.label || r.id} <span className="font-mono text-slate-400">{r.label ? r.id : ""}</span></span>
                  <span className="text-slate-500">{r.triples.toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function ScopePanel() {
  const st = useIcde();
  const nb = st.neighborhood;
  const scope = st.scopeEntities();
  const live = st.liveJob;
  const running = live && ["queued", "running"].includes(live.state);
  const statusRef = useRef<HTMLDivElement>(null);
  return (
    <div className="space-y-4" data-testid="scope-panel">
      <EntitySearch />
      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-700">Seed entities ({st.seeds.length})</span>
        <div className="flex flex-wrap gap-1">
          {st.seeds.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-900 px-1.5 py-0.5 text-[11px] text-white">
              {display(s.id, s.label)}
              <button type="button" aria-label={`Remove seed ${display(s.id, s.label)}`} onClick={() => st.removeSeed(s.id)} className="rounded hover:bg-slate-700">
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ))}
          {st.seeds.length === 0 ? <span className="text-[11px] text-slate-500">Add one or more entities.</span> : null}
        </div>
      </div>
      <RelationFilter />
      <div className="space-y-2">
        <span className="block text-xs font-semibold text-slate-700">Neighbourhood</span>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Hops" value={String(st.hops)} onChange={(v) => st.setParam({ hops: Number(v) })} options={[{ value: "1", label: "1 hop" }, { value: "2", label: "2 hops" }, { value: "3", label: "3" }]} testId="hops" />
          <Segmented label="Direction" value={st.direction} onChange={(v) => st.setParam({ direction: v })} options={[{ value: "both", label: "both" }, { value: "out", label: "out" }, { value: "in", label: "in" }]} />
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
          <label className="flex flex-col gap-0.5">
            Max nodes ({st.nodeCap})
            <input type="range" min={20} max={200} step={10} value={st.nodeCap} onChange={(e) => st.setParam({ nodeCap: Number(e.target.value) })} aria-label="Maximum nodes" />
          </label>
          <label className="flex flex-col gap-0.5">
            Max edges ({st.edgeCap})
            <input type="range" min={40} max={400} step={20} value={st.edgeCap} onChange={(e) => st.setParam({ edgeCap: Number(e.target.value) })} aria-label="Maximum edges" />
          </label>
        </div>
        {nb ? (
          <p className="text-[11px] text-slate-600" data-testid="nb-counts">
            Showing <strong>{nb.counts.displayed_nodes}</strong> of {nb.counts.available_nodes.toLocaleString()}
            {nb.counts.available_is_lower_bound ? "+" : ""} nodes and <strong>{nb.counts.displayed_edges}</strong> edges
            {nb.counts.truncated ? <Badge tone="yellow">truncated</Badge> : null} · {nb.elapsed_ms} ms
          </p>
        ) : null}
        {st.nbError ? <Notice tone="rose">{st.nbError}</Notice> : null}
        <Btn small variant="ghost" onClick={st.resetView}>Reset view</Btn>
      </div>
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <span className="block text-xs font-semibold text-slate-700">Completion scope</span>
        <Segmented label="Scope entities" value={st.scopeMode} onChange={(v) => st.setParam({ scopeMode: v })} options={[{ value: "seeds", label: `Seeds (${st.seeds.length})` }, { value: "displayed", label: `Displayed (${Math.min(nb?.nodes.length ?? 0, 200)})` }]} testId="scope-mode" />
        <Segmented
          label="Endpoint policy"
          value={st.policy}
          onChange={(v) => st.setParam({ policy: v })}
          options={[
            { value: "head", label: "head in scope", title: "Missing facts whose subject is in the scope" },
            { value: "either", label: "head or tail", title: "Missing facts touching the scope" },
            { value: "both", label: "both", title: "Missing facts between scope entities" },
          ]}
          testId="policy"
        />
        <p className="text-[10px] leading-snug text-slate-500">
          Rules and clusters are always learned on the full observed graph; the scope only selects which candidates are returned.
        </p>
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => void st.runReplay()} disabled={!scope.length || st.replayLoading} testId="run-replay" title="Archived campaign results in this scope">
            {st.replayLoading ? "Loading…" : "Prepared results"}
          </Btn>
          <Btn variant="secondary" onClick={() => void st.runLive()} disabled={!scope.length || Boolean(running)} testId="run-live" title="Recompute L0/L1 and ranking locally for this scope">
            {running ? "Running…" : "Run live (local)"}
          </Btn>
          {running ? <Btn small variant="danger" onClick={() => void st.cancelLive()} testId="cancel-live">Cancel</Btn> : null}
        </div>
        <div ref={statusRef} aria-live="polite" className="text-[11px] text-slate-600" data-testid="run-status">
          {st.runMode === "live" && live ? (
            <span className="flex flex-wrap items-center gap-1">
              <Status s={live.state} /> live job {live.id} · {live.elapsed_s.toFixed(1)} s
              {Object.entries(live.stages ?? {}).map(([k, v]) => (
                <Badge key={k} tone="slate">{k}: {String((v as { status?: string }).status)}{(v as { count?: number }).count !== undefined ? ` (${(v as { count?: number }).count})` : ""}</Badge>
              ))}
            </span>
          ) : st.runMode === "replay" && st.replay ? (
            <span className="flex items-center gap-1"><Status s="PREPARED_REPLAY" /> archived campaign artifacts (seed 42, B=200)</span>
          ) : null}
        </div>
        {st.runError ? <Notice tone="rose">{st.runError}</Notice> : null}
      </div>
    </div>
  );
}
