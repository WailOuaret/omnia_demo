import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, MoreHorizontal, Scan } from "lucide-react";
import { UI } from "../copy";
import { OVERLAY_K_OPTIONS } from "../graphConfig";
import { toggleFullscreen, useLayout } from "../layout";
import { useIcde } from "../store";
import { Btn } from "./ui";

/** Ellipsis menu for occasional graph actions (closed by default; Escape and outside click close it). */
function MoreMenu() {
  const s = useIcde();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  const proposalsDrawn = s.stage === "generation" && s.committed && !s.scopeDirty() && s.cand.state === "ready";
  const item = "block w-full rounded px-2.5 py-1.5 text-left text-[13px] text-slate-800 hover:bg-slate-100 focus:bg-slate-100";
  return (
    <div ref={box} className="relative">
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More graph actions"
        onClick={() => setOpen(!open)}
        className="inline-flex min-h-[30px] items-center rounded-lg border border-slate-300 bg-white px-2 text-slate-800 hover:bg-slate-50"
        data-testid="graph-more"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {open ? (
        <div
          className="absolute right-0 z-40 mt-1 w-64 rounded-md border border-slate-200 bg-white p-1 shadow-xl"
          role="menu"
          aria-label="More graph actions"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
          data-testid="graph-more-panel"
        >
          <button type="button" role="menuitemcheckbox" aria-checked={s.labelsOn} className={item} onClick={() => (s.setDisplay({ labelsOn: !s.labelsOn }), close())} data-testid="labels-toggle">
            {s.labelsOn ? "Hide relation names" : "Show all relation names"}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => (s.relayout(), close())} data-testid="relayout" title="Re-place unpinned nodes (pinned and dragged nodes keep their places)">
            Re-arrange nodes
          </button>
          {s.viewHistory.length ? (
            <button type="button" role="menuitem" className={item} onClick={() => (s.back(), close())} data-testid="view-back">
              Undo navigation ({s.viewHistory[s.viewHistory.length - 1].label})
            </button>
          ) : null}
          {s.hidden.length ? (
            <button type="button" role="menuitem" className={item} onClick={() => (s.unhideAll(), close())}>
              Show {s.hidden.length} hidden node{s.hidden.length === 1 ? "" : "s"}
            </button>
          ) : null}
          <button type="button" role="menuitem" className={item} onClick={() => (s.resetView(), close())} data-testid="reset-view">
            Reset view
          </button>
          {proposalsDrawn ? (
            <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[13px] text-slate-800">
              Candidate triples drawn
              <select value={s.overlayK} onChange={(e) => s.setDisplay({ overlayK: Number(e.target.value) })} className="rounded border border-slate-300 px-1 py-0.5" aria-label="Candidate triples drawn" data-testid="overlay-k">
                {OVERLAY_K_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {k === 0 ? "none" : `first ${k}`}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Visualization-only controls: outlined / muted, never the dark primary workflow style. */
const vizOutline =
  "inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-400 bg-transparent px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500";
const vizFilled =
  "inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 text-xs font-medium text-slate-800 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500";

/** One row: optional title and visualization controls (Fit graph / Graph Explorer), distinct from workflow actions. */
export function GraphToolbar({ title }: { title: string }) {
  const s = useIcde();
  const expanded = useLayout((l) => l.expanded);
  const discarded = (s.session?.overlay.rejected.length ?? 0) + (s.session?.overlay.uncertain.length ?? 0);
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-3 py-1.5" data-testid="graph-toolbar" role="toolbar" aria-label="Graph visualization">
      {title ? (
        <h2 className="mr-auto min-w-0 truncate text-[14px] font-semibold text-slate-900" data-testid="graph-title">
          {title}
        </h2>
      ) : (
        <span className="sr-only" data-testid="graph-title">
          Observed graph
        </span>
      )}
      <div className={`flex flex-wrap items-center gap-1.5 ${title ? "" : "ml-auto"}`}>
        {s.focus ? (
          <Btn small onClick={s.clearFocus} testId="exit-focus">
            Hide supporting path
          </Btn>
        ) : null}
        {s.stage === "refinement" && s.page === "workspace" && discarded > 0 ? (
          <Btn small pressed={s.reviewOverlay} onClick={() => s.setDisplay({ reviewOverlay: !s.reviewOverlay })} testId="review-overlay">
            Show rejected and uncertain
          </Btn>
        ) : null}
        <button type="button" className={vizOutline} onClick={s.requestFit} data-testid="fit" title={UI.fitGraph}>
          <Scan className="h-3.5 w-3.5" aria-hidden /> {UI.fitGraph}
        </button>
        {/* in Graph Explorer the header holds the one way back; this control stays mounted so focus can return to it */}
        <span className={expanded ? "hidden" : "contents"}>
          <button type="button" className={vizFilled} onClick={toggleFullscreen} data-testid="fullscreen-toggle" title={expanded ? UI.backToWorkflow : UI.graphExplorer}>
            {expanded ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
            {expanded ? UI.backToWorkflow : UI.graphExplorer}
          </button>
        </span>
        <MoreMenu />
      </div>
    </div>
  );
}
