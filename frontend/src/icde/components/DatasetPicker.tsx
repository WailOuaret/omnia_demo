import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useIcde } from "../store";
import { Badge } from "./ui";

export function DatasetPicker() {
  const datasets = useIcde((s) => s.datasets);
  const dataset = useIcde((s) => s.dataset);
  const setDataset = useIcde((s) => s.setDataset);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [open]);
  const cur = datasets.find((d) => d.id === dataset);
  return (
    <div ref={ref} className="relative w-52">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid="dataset-picker"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-blue-500 bg-blue-50 px-3 py-1.5 text-left text-sm font-semibold text-blue-900"
      >
        <span className="truncate">
          {dataset} {cur?.regime ? <span className="ml-1 text-[11px] font-normal text-blue-700">· {cur.regime}</span> : null}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <ul role="listbox" aria-label="Choose dataset" className="absolute left-0 z-30 mt-1 max-h-[70vh] w-[420px] overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {datasets.map((d) => {
            const missing = d.capabilities?.missing_artifacts?.length ?? 0;
            return (
              <li key={d.id} role="option" aria-selected={d.id === dataset}>
                <button
                  type="button"
                  data-testid={`dataset-option-${d.id}`}
                  onClick={() => {
                    setDataset(d.id);
                    setOpen(false);
                  }}
                  className={`flex w-full flex-col gap-1 px-3 py-2 text-left text-sm ${d.id === dataset ? "bg-blue-50" : "hover:bg-slate-50"}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{d.id}</span>
                    <span className="flex gap-1">
                      {d.regime ? <Badge tone={d.regime === "sparse" ? "orange" : "slate"}>{d.regime}</Badge> : null}
                      {d.adaptation_live ? <Badge tone="emerald">learn live</Badge> : null}
                      {d.structural_local_reproduction ? <Badge tone="yellow">TransE local</Badge> : null}
                      {missing ? <Badge tone="rose" title={d.capabilities.missing_artifacts.join(", ")}>{missing} missing</Badge> : null}
                      {d.integrity && d.integrity.status !== "VERIFIED" ? (
                        <Badge tone="rose" title={d.integrity.problems?.join("; ") ?? d.integrity.status}>
                          {d.integrity.status === "FAILED" ? "integrity failed" : "not imported"}
                        </Badge>
                      ) : null}
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {d.n_entities?.toLocaleString()} entities · {d.n_relations} relations · {d.n_train?.toLocaleString()} train triples
                    {d.label_coverage ? ` · labels ${Math.round(d.label_coverage.entities * 100)}%` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
