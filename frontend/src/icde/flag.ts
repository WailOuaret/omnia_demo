/**
 * Feature flag for the opt-in OMNIA+ICDE local interactive workspace.
 *
 * Enabled when any of these holds:
 *   - build/dev env VITE_ICDE_INTERACTIVE=true
 *   - URL query ?icde=1 (persisted in localStorage so links inside the workspace keep working)
 * Disabled explicitly with ?icde=0. Default: disabled -> legacy behaviour everywhere.
 */
const STORAGE_KEY = "omnia.icde.enabled";

export function icdeEnabled(params?: URLSearchParams): boolean {
  const q = params?.get("icde");
  try {
    if (q === "1") window.localStorage.setItem(STORAGE_KEY, "1");
    if (q === "0") window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: fall back to query/env only */
  }
  if (q === "0") return false;
  if (q === "1") return true;
  if ((import.meta.env.VITE_ICDE_INTERACTIVE ?? "").toString().trim().toLowerCase() === "true") return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
