import { useEffect, useRef, useState } from "react";
import { List, Maximize2, Minimize2, MoreHorizontal, PanelLeft, PanelRight } from "lucide-react";
import { OVERLAY_K_OPTIONS } from "../graphConfig";
import { panelOpen, toggleFullscreen, togglePanel, useLayout } from "../layout";
import { useIcde } from "../store";
import { Btn, Segmented } from "./ui";

type View = "observed" | "candidates" | "evidence" | "refined";

/** Small popover menu for advanced graph actions (closed by default, Escape and outside click close it). */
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
  return (
    <div ref={box} className="relative">
      <button
        ref={btn}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
        data-testid="graph-more"
        title="More graph options"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden /> More
      </button>
      {open ? (
        <div
          className="absolute right-0 z-40 mt-1 w-72 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-xl"
          role="group"
          aria-label="More graph options"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
              btn.current?.focus();
            }
          }}
          data-testid="graph-more-panel"
        >
          <label className="flex items-center justify-between gap-2">
            <span>Proposals drawn per method</span>
            <select value={s.overlayK} onChange={(e) => s.setDisplay({ overlayK: Number(e.target.value) })} className="rounded border border-slate-300 px-1 py-0.5" aria-label="Recorded proposals drawn per method" data-testid="overlay-k">
              {OVERLAY_K_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k === 0 ? "none" : `first ${k}`}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[11px] text-slate-500">The list and the summary always count every recorded proposal; drawing is limited for readability.</p>
          <div className="flex flex-wrap gap-1">
            <Btn small pressed={s.labelsOn} onClick={() => s.setDisplay({ labelsOn: !s.labelsOn })} testId="labels-toggle">
              Relation labels
            </Btn>
            <Btn small onClick={s.relayout} title="Re-place unpinned nodes (pinned and dragged nodes keep their places)" testId="relayout">
              Re-arrange
            </Btn>
            <Btn small pressed={s.graphMode === "review"} onClick={() => s.setDisplay({ graphMode: s.graphMode === "review" ? "refined" : "review" })} testId="review-overlay" title="Also show proposals you rejected or marked uncertain">
              Review overlay
            </Btn>
          </div>
          <div>
            <div className="mb-1 font-semibold text-slate-700">Starting view</div>
            <Segmented
              small
              label="Starting view"
              value={s.graphExplore}
              onChange={(v) => s.setGraphExplore(v)}
              options={[
                { value: "overview", label: "Hub overview", title: "Most connected entities and their neighbours (a sample, never the whole graph)" },
                { value: "entity", label: "Selected entities" },
                { value: "completion", label: "Region", disabled: !s.committed },
              ]}
              testId="graph-explore"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function GraphToolbar() {
  const s = useIcde();
  const l = useLayout();
  const expanded = l.expanded;
  const view: View = s.focus ? "evidence" : s.graphMode === "before" ? "observed" : s.graphMode === "refined" || s.graphMode === "review" ? "refined" : "candidates";
  const setView = (v: View) => {
    if (v === "evidence") {
      if (s.graphMode === "before") s.setDisplay({ graphMode: "candidates" });
      if (!s.showEvidence()) useIcde.setState({ notice: "Select a proposal with recorded or reconstructed evidence first (dashed edge or list row)." });
      return;
    }
    s.clearFocus();
    s.setDisplay({ graphMode: v === "observed" ? "before" : v === "refined" ? "refined" : "candidates" });
  };
  const dirty = s.seeds.length > 0 && (!s.committed || s.scopeDirty());
  const candCount = s.cand.value?.total;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-2 py-1.5" data-testid="graph-toolbar" role="toolbar" aria-label="Graph">
      <span className={expanded ? "contents" : "hidden lg:contents"}>
        <Btn small pressed={panelOpen(l, "explorer")} onClick={() => togglePanel("explorer")} testId="x-explorer" title="Search, selected entities and region">
          <PanelLeft className="h-4 w-4" aria-hidden /> Explore
        </Btn>
        <Btn small pressed={panelOpen(l, "drawer")} onClick={() => togglePanel("drawer")} testId="x-drawer" title="Candidate list">
          <List className="h-4 w-4" aria-hidden /> Candidates{typeof candCount === "number" ? ` (${candCount})` : ""}
        </Btn>
      </span>
      <Segmented
        small
        label="Graph view"
        value={view}
        onChange={setView}
        options={[
          { value: "observed", label: "Original", title: "Observed facts only" },
          { value: "candidates", label: "Proposals", title: "Original graph plus recorded proposals (dashed)", disabled: !s.committed },
          { value: "evidence", label: "Evidence", title: "Highlight the evidence path of the selected proposal", disabled: !s.selectedKey },
          { value: "refined", label: "Refined", title: "Original graph plus the relationships you added in this session" },
        ]}
        testId="graph-view"
      />
      {s.method === "compare" && s.committed && s.graphMode !== "before" ? (
        <Btn small pressed={s.compareLayout === "split"} onClick={() => s.setDisplay({ compareLayout: s.compareLayout === "split" ? "overlay" : "split" })} testId="compare-layout" title="OMNIA and OMNIA+ side by side (same positions, synchronised pan and zoom)">
          Side by side
        </Btn>
      ) : null}
      <Btn small onClick={s.requestFit} testId="fit" title="Fit the graph to the canvas">
        Fit graph
      </Btn>
      {s.focus ? (
        <>
          <Btn small onClick={s.returnToRegion} testId="return-region" title="Leave the evidence path and frame the region again">
            Return to region
          </Btn>
          <Btn small variant="primary" onClick={s.clearFocus} testId="exit-focus">
            Exit evidence
          </Btn>
        </>
      ) : null}
      <Btn small disabled={!s.viewHistory.length} onClick={s.back} title={s.viewHistory.length ? `Undo the last navigation step (${s.viewHistory[s.viewHistory.length - 1].label}); review decisions are not affected` : "Nothing to undo"} testId="view-back">
        Undo
      </Btn>
      {s.selection.length ? (
        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-900" data-testid="selection-badge">
          {s.selection.length} node{s.selection.length > 1 ? "s" : ""} selected
          <button type="button" className="font-semibold underline" onClick={() => s.setScope({ scopeMode: "selected" })} data-testid="use-selected">
            Use selected nodes
          </button>
          <button type="button" aria-label="Clear node selection" className="px-0.5" onClick={() => s.setSelection([])}>
            ✕
          </button>
        </span>
      ) : null}
      {dirty ? (
        <span className={expanded || !l.explorer ? "contents" : "contents lg:hidden"}>
          <Btn small variant="primary" disabled={!s.draftScope() || s.cand.state === "loading"} onClick={() => void s.commitScope()} testId="show-archived-near-graph" title="Retrieve recorded candidate triples for this region">
            {s.committed ? "Update candidates" : "Explore candidate triples"}
          </Btn>
        </span>
      ) : null}
      <span className="ml-auto flex items-center gap-1.5">
        <MoreMenu />
        <span className={expanded ? "contents" : "hidden lg:contents"}>
          <Btn small pressed={panelOpen(l, "inspector")} onClick={() => togglePanel("inspector")} testId="x-inspector" title="Details of the selected proposal or node">
            <PanelRight className="h-4 w-4" aria-hidden /> Details
          </Btn>
        </span>
        <Btn small variant={expanded ? "primary" : "secondary"} pressed={expanded} onClick={toggleFullscreen} testId="fullscreen-toggle" title={expanded ? "Return to the workflow layout" : "Open an expanded workspace for knowledge graph exploration"}>
          {expanded ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
          {expanded ? "Back to Workflow" : "Graph Explorer"}
        </Btn>
      </span>
    </div>
  );
}
