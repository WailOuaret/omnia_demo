/**
 * Feature flag for the opt-in OMNIA+ICDE workspace (recorded HPC results; archive mode).
 *
 * Enabled when VITE_ICDE_INTERACTIVE=true at build time (public Vercel release), or ?icde=1 in the URL
 * (remembered in this browser). ?icde=0 clears it. Local default without the env flag: disabled, so
 * /icde redirects to /paper-demo for rollback.
 * Reading the flag has no side effect; persisting the query choice is a separate call made in an effect.
 * The flag only shows the page: it is not an access-control boundary, and it never enables execution.
 */
const STORAGE_KEY = "omnia.icde.enabled";

function stored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function icdeEnabled(params?: URLSearchParams): boolean {
  const q = params?.get("icde");
  if (q === "0") return false;
  if (q === "1") return true;
  if ((import.meta.env.VITE_ICDE_INTERACTIVE ?? "").toString().trim().toLowerCase() === "true") return true;
  return stored();
}

/** Remember ?icde=1 / forget on ?icde=0. Call from an effect, never during render. */
export function persistIcdeFlag(params?: URLSearchParams): void {
  const q = params?.get("icde");
  try {
    if (q === "1") window.localStorage.setItem(STORAGE_KEY, "1");
    if (q === "0") window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: query/env only */
  }
}
