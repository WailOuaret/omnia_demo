"""Write CODE_AUDIT_V3.md: every first-party frontend/backend file classified against the original base tag
(icde-local-base-20261205 = main 1840405) and the V2 snapshot tag, using git (no guessing).

  python scripts/write_code_audit_v3.py
"""
from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE, V2 = "icde-local-base-20261205", "icde-v2-live-snapshot-20261205"


def git(*a: str) -> str:
    return subprocess.run(["git", *a], capture_output=True, text=True, cwd=ROOT, encoding="utf-8").stdout


def files_at(ref: str) -> set:
    return set(git("ls-tree", "-r", "--name-only", ref).split())


def changed(ref: str, path: str) -> bool:
    return subprocess.run(["git", "diff", "--quiet", ref, "--", path], cwd=ROOT).returncode != 0


NOTES = {
    "frontend/src/icde/archiveApi.ts": "NEW. Archive-only client (`/api/icde/archive/v1`): AbortSignal + 20 s timeout, content-type and shape checks, typed ApiError; no live/score/semantic/adapt/job method (P0-01, §5).",
    "frontend/src/icde/archiveTypes.ts": "NEW. Recorded/not_recorded/missing states, exact `tripleKey`, archived row, session, adaptation and evaluation types (§4.4).",
    "frontend/src/icde/api.ts": "REMOVED from the presentation (V2 live client; kept in tag icde-v2-live-snapshot-20261205) (P0-01).",
    "frontend/src/icde/selectors.ts": "NEW. Pure graph model keyed by exact directed triple, overlay by archived ranks, caps counting every drawn element, stable placement, stage availability, nullable evaluation, CSV safety. Unit tests: scripts/test-icde-selectors.mjs (10/10) (P0-03/04, P1-05, §8.2, §15).",
    "frontend/src/icde/store.ts": "REWRITTEN. Per-operation AbortController + token + dataset epoch; committed scope separate from view; scope echo check; selection by key; detail validated; session writes serialized with revision; validated URL stage; no compute actions (P0-02, §6).",
    "frontend/src/icde/IcdeWorkspace.tsx": "REWRITTEN. Persistent graph-first shell (one canvas for all four stages), explorer/inspector/tray, presenter mode, guided scenarios, source drawer, explicit archive-down state, mobile stage select and bottom tabs (P0-03, P0-09, P1-02, §7).",
    "frontend/src/icde/flag.ts": "CHANGED. `icdeEnabled` has no side effect; `persistIcdeFlag` is called from an effect (§7.2).",
    "frontend/src/icde/icde.css": "CHANGED. Scoped light React Flow theme, focus outline, reduced motion (§7.2, §16).",
    "frontend/src/icde/components/IcdeGraph.tsx": "REWRITTEN. Controlled viewport and positions (no fit on selection/stage), one logical edge per triple, parallel/reverse offsets, self-loops, labels on demand, evidence focus dimming, node context menu, expansion preview with exact counts, legend toggles with counts, side-by-side synchronized compare, display caps (P0-03, P1-01, P1-03, P1-05, §8).",
    "frontend/src/icde/components/ScopePanel.tsx": "REWRITTEN. Search invalidates on keystroke, abortable, paged, keyboard combobox; observed vs candidate relation filters with Apply; scope seeds/selected/displayed; population top-B/stored pool; “Show archived candidates”; no live run (P1-04, §9).",
    "frontend/src/icde/components/CandidatePanels.tsx": "REWRITTEN. Candidate list with membership from full archived lists, global ranks, filters, real paging; tri-state evidence; recorded rule + reconstructed observed paths; reconstructed L0 support; decision bar keyed by session+candidate; correction form with vocabulary check; node and edge inspectors (P0-04, P0-07, §10).",
    "frontend/src/icde/components/StepViews.tsx": "REWRITTEN. Structural/semantic inspectors read recorded records only (distance + threshold, keep decision 'not recorded'; verdict, verbatim prompt/answer, WN18RR identifier warning); independent track browsers with back-to-candidate (P0-05, §11).",
    "frontend/src/icde/components/RefinementView.tsx": "REWRITTEN. Session panel (overlay counts, graph modes, undo/reset-confirm/export, new/resume) separate from immutable recorded adaptation runs (probe stats, paged probes, slope chart, review batch, declines in red) and the S7 regeneration track (P0-06, §12).",
    "frontend/src/icde/components/EvaluationView.tsx": "REWRITTEN. Strict matched pairs from the archive, null never zero, recorded zero kept, responsive dumbbell with keyboard tooltips, separate comparator columns, CSV export by filter (P0-08, §15).",
    "frontend/src/icde/components/StageStrip.tsx": "REWRITTEN. Pure availability line (recorded / not recorded / missing / session), not a gate chain (P1-06, §14).",
    "frontend/src/icde/components/DatasetPicker.tsx": "REWRITTEN. Listbox with keyboard, viewport-clamped width, honest per-track availability, integrity-failed rows disabled (§13).",
    "frontend/src/icde/components/ui.tsx": "REWRITTEN. Archive status words, roving-tabindex radio group, null-safe formatting, wrapping triple text, spinner with live region (§16).",
    "frontend/src/App.tsx": "CHANGED (targeted). /icde entry persists the flag in an effect; legacy routes unchanged.",
    "frontend/vite.config.ts": "CHANGED in V2 (proxy target from OMNIA_API_TARGET, default 8000 unchanged); not changed in V3.",
    "frontend/package.json": "CHANGED. Added test:icde:archive, capture:icde:archive, verify:icde:archive; dependencies unchanged.",
    "frontend/playwright.icde-archive.config.ts": "NEW. Dedicated archive-mode Playwright config (no legacy servers, no model daemon).",
    "frontend/e2e-archive/icde-archive.spec.ts": "NEW. Network gate, direct compute refusal, delayed-answer race, positional stability (4/4).",
    "frontend/scripts/capture-icde-archive.mjs": "NEW. Full browser verification + screenshots with request allowlist (see capture_checks.json).",
    "frontend/scripts/test-icde-selectors.mjs": "NEW. Node unit tests for selectors (esbuild + node:test, no new dependency).",
    "frontend/scripts/capture-icde.mjs": "UNCHANGED in V3: V2 live capture, kept as history; never run in archive mode.",
    "backend/app/icde_archive/__init__.py": "NEW. Archive-only service package.",
    "backend/app/icde_archive/paths.py": "NEW. Locations (env-overridable), standard library only.",
    "backend/app/icde_archive/app.py": "NEW. FastAPI app: read/review routes only; middleware refuses every other /api path and every compute path with 410; health reports loaded research/model modules; serves the built frontend.",
    "backend/app/icde_archive/store.py": "NEW. Read-only archive: manifest sha verification at start, imported datasets sha-verified at first load, scope query by archived ranks, exact joins for S7 TransE and LLM traces, evidence, expansion preview, recorded tracks.",
    "backend/app/icde_archive/evidence.py": "NEW. Indexed checks only: observed 2-hop paths for a recorded rule body, reconstructed relation–tail support; no rule mining.",
    "backend/app/icde_archive/sessions.py": "NEW. Revisioned session-local review: one decision per triple, observed triples refused, corrections validated, unique overlay, undo/reset, CSV-injection-safe export.",
    "backend/app/icde/dataset_store.py": "REUSED read-only by the archive service (numpy/pandas only; verified by the clean-process module test).",
    "backend/app/icde/config.py": "V2 (unchanged in V3); imported indirectly by dataset_store (os/pathlib only).",
    "scripts/build_icde_archive.py": "NEW. Preparation-only archive build (no model/rule/LLM/training).",
    "scripts/run_archive_server.py": "NEW. Loopback-only start of the archive service.",
    "scripts/measure_icde_archive_performance.py": "NEW. A15 measurements (cold start, p50/p95 n≥20, RSS).",
    "scripts/write_icde_archive_docs.py": "NEW. Generates DATASET_ARTIFACT_AUDIT_V3.md, MISSING_HPC_ARTIFACTS.md, evidence copies.",
    "tests/test_icde_archive.py": "NEW. 41 tests: execution gate (clean process), 410 refusals, scope = independent filter, exact joins, sessions, adaptation immutability, strict evaluation, integrity failures, all ten datasets.",
}

base, v2 = files_at(BASE), files_at(V2)
head = set(git("ls-files").split())
scope = sorted(p for p in head | v2 if p.startswith(("frontend/src/", "frontend/e2e/", "frontend/e2e-archive/", "frontend/scripts/", "backend/app/", "scripts/", "tests/"))
               or p in ("frontend/package.json", "frontend/vite.config.ts", "frontend/playwright.config.ts", "frontend/playwright.icde-archive.config.ts", "frontend/vercel.json",
                        "frontend/tailwind.config.ts", "frontend/tsconfig.json", "frontend/index.html", "frontend/package-lock.json"))
rows = []
for p in scope:
    in_head = p in head
    if p in NOTES:
        cls = "changed" if (not in_head or p not in v2 or changed(V2, p) or (p not in base)) else "reviewed-no-change"
        if not in_head:
            cls = "removed-from-presentation"
        rows.append((p, cls, NOTES[p]))
        continue
    if not in_head:
        rows.append((p, "removed", "not in the V3 tree"))
    elif p in base and not changed(BASE, p):
        rows.append((p, "legacy-protected", "identical to main 1840405 (git diff empty)"))
    elif p.startswith("backend/app/icde/") or p.startswith(("scripts/", "tests/test_icde_api")):
        rows.append((p, "v2-unchanged" if p in v2 and not changed(V2, p) else "changed", "V2 live layer/tooling; not mounted or imported by the archive service"))
    else:
        rows.append((p, "changed" if changed(V2, p) else "v2-unchanged", "see git diff"))

out = ["# Code audit — V3 archive-only presentation", "",
       f"Generated by `scripts/write_code_audit_v3.py` from git: `{BASE}` = original main 1840405, `{V2}` = V2 live demo snapshot (commit {git('rev-parse', '--short', V2).strip()}).",
       "Classes: **changed** (differs from V2 or new), **removed-from-presentation**, **legacy-protected** (byte-identical to main 1840405), **v2-unchanged** (V2 live layer kept as history, not used by the presentation), **reviewed-no-change**.",
       "The Python backend was not in the supplied frontend archive; it was audited here directly.", "",
       "| File | Class | What and why |", "|---|---|---|"]
for p, c, n in rows:
    out.append(f"| `{p}` | {c} | {n} |")
counts = {}
for _, c, _ in rows:
    counts[c] = counts.get(c, 0) + 1
out += ["", "Summary: " + ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())) + ".", "",
        "Execution reachability after the change: `rg` over `frontend/src/icde` finds no `waitJob`, `candidates/live`, `structural/score`, `semantic/run`, `ollama` or `/adapt` call; the archive service refuses those paths with 410 and its clean-process test shows that no research, torch, LLM or V2 live module is imported."]
(ROOT / "CODE_AUDIT_V3.md").write_text("\n".join(out) + "\n", encoding="utf-8")
print(counts)
