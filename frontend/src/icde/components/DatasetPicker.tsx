import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { DatasetItem } from "../archiveTypes";
import { fmtInt } from "../selectors";
import { useIcde } from "../store";
import { Badge } from "./ui";

const STATE_TEXT: Record<string, string> = { recorded: "recorded", partial: "partly recorded", missing: "not recorded" };
const stateText = (x: string | null | undefined) => STATE_TEXT[x ?? "missing"] ?? String(x);
/** “Limited evidence” = some recorded stage (candidates, structural scores or semantic checks) is not fully available. */
const limited = (d: DatasetItem) => d.availability.generation.state !== "recorded" || d.availability.structural.state !== "recorded" || d.availability.semantic.state !== "recorded" || d.missing_artifacts.length > 0;
const limitedText = (d: DatasetItem) =>
  `Candidates ${stateText(d.availability.generation.state)}; structural scores ${stateText(d.availability.structural.state)}; semantic checks ${stateText(d.availability.semantic.state)}. Missing records are shown as unavailable, never as rejections.`;

/** Full capabilities of the current dataset (kept out of the dropdown). */
export function DatasetDetails() {
  const s = useIcde();
  const d = s.datasets.find((x) => x.id === s.dataset);
  if (!d) return null;
  const av = d.availability;
  const row = (k: string, st: string | null | undefined, why?: string) => (
    <li className="flex items-baseline justify-between gap-2">
      <span>{k}</span>
      <span className="text-right text-slate-700" title={why}>
        {stateText(st)}
      </span>
    </li>
  );
  return (
    <section className="space-y-1 text-[12.5px] text-slate-600" data-testid="dataset-details">
      <h4 className="font-semibold text-slate-800">
        {d.id} · {d.regime ?? "—"} · {fmtInt(d.split_counts?.train ?? null)} training triples
      </h4>
      <ul className="space-y-0.5">
        {row("Recorded candidates (OMNIA and OMNIA+)", av.generation.state)}
        {row("Structural scores (TransE)", av.structural.state, av.structural.reason)}
        {row("Semantic checks (LLM)", av.semantic.state, av.semantic.reason)}
        <li className="flex items-baseline justify-between gap-2">
          <span>Recorded feedback experiments</span>
          <span className="text-slate-700">{d.adaptation_records ? `${d.adaptation_records} run(s)` : "none"}</span>
        </li>
      </ul>
      {av.integrity.status === "FAILED" ? <p className="text-rose-700">Integrity check failed: {av.integrity.problems.join("; ")}</p> : null}
      {d.missing_artifacts.length ? <p>Missing recorded files: {d.missing_artifacts.join(", ")}</p> : null}
    </section>
  );
}

export function DatasetPicker() {
  const s = useIcde();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const items = s.datasets;
  const cur = items.find((d) => d.id === s.dataset);
  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, items.findIndex((d) => d.id === s.dataset)));
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, items, s.dataset]);
  const choose = (id: string) => {
    setOpen(false);
    btn.current?.focus();
    void s.openDataset(id);
  };
  return (
    <div ref={ref} className="relative">
      <button
        ref={btn}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        data-testid="dataset-picker"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="flex min-h-[36px] w-[min(15rem,60vw)] items-center justify-between gap-2 rounded-lg border border-blue-500 bg-blue-50 px-3 py-1 text-left text-sm font-semibold text-blue-900"
      >
        <span className="truncate">
          {s.dataset}
          {cur?.regime ? <span className="ml-1 text-[11px] font-normal text-blue-700">· {cur.regime}</span> : null}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Choose dataset"
          tabIndex={-1}
          aria-activedescendant={`${listId}-${active}`}
          ref={(el) => el?.focus()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              btn.current?.focus();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(items.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Home") setActive(0);
            else if (e.key === "End") setActive(items.length - 1);
            else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              const d = items[active];
              if (d && d.availability.integrity.status !== "FAILED") choose(d.id);
            }
          }}
          className="absolute left-0 z-40 mt-1 max-h-[70vh] w-[min(440px,calc(100vw-24px))] overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl outline-none"
        >
          {items.map((d, i) => {
            const av = d.availability;
            const failed = av.integrity.status === "FAILED";
            return (
              <li
                key={d.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={d.id === s.dataset}
                aria-disabled={failed}
                data-testid={`dataset-option-${d.id}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => !failed && choose(d.id)}
                className={`cursor-pointer px-3 py-2 text-sm ${i === active ? "bg-slate-100" : ""} ${d.id === s.dataset ? "border-l-4 border-blue-600" : "border-l-4 border-transparent"} ${failed ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{d.id}</span>
                  <span className="flex items-center gap-1.5 text-[12px] text-slate-600">
                    {d.regime ?? "—"} · {fmtInt(d.split_counts?.train ?? null)} training triples
                    {failed ? (
                      <Badge tone="rose" title={av.integrity.problems.join("; ")}>
                        unavailable
                      </Badge>
                    ) : limited(d) ? (
                      <Badge tone="yellow" title={limitedText(d)}>
                        Limited evidence
                      </Badge>
                    ) : null}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
