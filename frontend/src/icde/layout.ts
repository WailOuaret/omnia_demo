/**
 * Workspace layout state (UI only): panel visibility and the full-screen graph workspace.
 *
 * Full screen is a CSS state of the SAME mounted workspace (position: fixed; inset: 0), so the React Flow
 * instance, the store, positions, camera, decisions and dialogs are kept. On a user click the native
 * Fullscreen API is requested as well where supported; if it is unavailable or refused, the CSS state
 * stays (it is always the fallback). Exiting restores focus, scroll position and the page scroll lock.
 */
import { create } from "zustand";

type Layout = {
  expanded: boolean;
  native: boolean;
  /** Normal desktop layout: side panels and the bottom list are open by default. */
  explorer: boolean;
  inspector: boolean;
  drawer: boolean;
  /** Full-screen layout: drawers start closed and open on demand (they never cover the canvas permanently). */
  xExplorer: boolean;
  xInspector: boolean;
  xDrawer: boolean;
  root: HTMLElement | null;
  returnFocus: HTMLElement | null;
  savedScroll: number;
  savedOverflow: string;
};

export const useLayout = create<Layout>(() => ({
  expanded: false,
  native: false,
  explorer: true,
  inspector: true,
  drawer: true,
  xExplorer: false,
  xInspector: false,
  xDrawer: false,
  root: null,
  returnFocus: null,
  savedScroll: 0,
  savedOverflow: "",
}));

export type Panel = "explorer" | "inspector" | "drawer";
const XKEY = { explorer: "xExplorer", inspector: "xInspector", drawer: "xDrawer" } as const;

/** Is a panel open in the current layout? */
export const panelOpen = (l: Layout, p: Panel) => (l.expanded ? l[XKEY[p]] : l[p]);
export function setPanel(p: Panel, open: boolean) {
  const l = useLayout.getState();
  useLayout.setState(l.expanded ? ({ [XKEY[p]]: open } as Partial<Layout>) : ({ [p]: open } as Partial<Layout>));
}
export const togglePanel = (p: Panel) => setPanel(p, !panelOpen(useLayout.getState(), p));

export function enterFullscreen() {
  const l = useLayout.getState();
  if (l.expanded) return;
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  useLayout.setState({ expanded: true, native: false, returnFocus: trigger, savedScroll: window.scrollY, savedOverflow: document.documentElement.style.overflow, xExplorer: false, xInspector: false, xDrawer: false });
  document.documentElement.style.overflow = "hidden";
  const root = l.root;
  if (root && document.fullscreenEnabled && typeof root.requestFullscreen === "function") {
    root
      .requestFullscreen({ navigationUI: "hide" })
      .then(() => {
        if (useLayout.getState().expanded) useLayout.setState({ native: true });
        else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      })
      .catch(() => undefined); // refused or unsupported: the CSS full-screen state remains
  }
}

export function exitFullscreen() {
  const l = useLayout.getState();
  if (!l.expanded) return;
  useLayout.setState({ expanded: false, native: false });
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  document.documentElement.style.overflow = l.savedOverflow;
  window.requestAnimationFrame(() => {
    window.scrollTo(0, l.savedScroll);
    if (l.returnFocus && document.contains(l.returnFocus)) l.returnFocus.focus();
  });
}

export const toggleFullscreen = () => (useLayout.getState().expanded ? exitFullscreen() : enterFullscreen());
