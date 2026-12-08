"""Collect per-scenario Playwright audit records into BROWSER_TEST_RESULTS.json
and SCREENSHOT_INDEX.csv.

Usage: python scripts/final_audit_collect_browser.py <audit_dir> <target> [<target> ...]

Each target reads <audit_dir>/browser_results_<target>/*.json (written by
frontend/e2e-audit/*.spec.ts). Nothing is invented: a scenario's status is
FAIL if any check failed or the test raised, PASS otherwise.
"""
from __future__ import annotations

import csv
import glob
import json
import os
import sys


def main() -> None:
    audit = sys.argv[1]
    targets = sys.argv[2:] or ["local"]
    out = {"generated_by": "scripts/final_audit_collect_browser.py", "targets": {}}
    rows = []
    for t in targets:
        recs = []
        for f in sorted(glob.glob(os.path.join(audit, f"browser_results_{t}", "*.json"))):
            with open(f, encoding="utf-8") as fh:
                r = json.load(fh)
            checks = r.get("checks", [])
            n = {s: sum(1 for c in checks if c.get("status") == s) for s in ("PASS", "FAIL", "INFO")}
            failed = [c for c in checks if c.get("status") == "FAIL"]
            status = "FAIL" if (failed or r.get("error")) else "PASS"
            recs.append({
                "scenario": r.get("scenario"),
                "dataset": r.get("dataset"),
                "entity": r.get("entity"),
                "label": r.get("label"),
                "kind": r.get("kind"),
                "why": r.get("why"),
                "archive_id": r.get("archive_id"),
                "next_with_selection": r.get("next_with_selection"),
                "expected": r.get("expected"),
                "status": status,
                "checks_pass": n["PASS"],
                "checks_fail": n["FAIL"],
                "checks_info": n["INFO"],
                "failed_checks": [{k: c.get(k) for k in ("stage", "name", "expected", "actual", "note")} for c in failed],
                "error": r.get("error"),
                "console_errors": r.get("console_errors", []),
                "failed_requests": r.get("failed_requests", []),
                "started": r.get("started"),
                "finished": r.get("finished"),
                "checks": checks,
            })
            for s in r.get("shots", []):
                rows.append({
                    "target": t,
                    "filename": s.get("file"),
                    "scenario": r.get("scenario"),
                    "dataset": r.get("dataset") or "",
                    "entity": r.get("entity") or "",
                    "label": r.get("label") or "",
                    "stage": s.get("stage"),
                    "what": s.get("what"),
                    "url": s.get("url"),
                    "archive_id": r.get("archive_id") or "",
                    "population": s.get("population"),
                    "expected": s.get("expected"),
                    "actual": s.get("actual"),
                    "status": s.get("status") or "PASS",
                })
        out["targets"][t] = {"recs": recs}
    # "<t>_rerun" supersedes the same scenarios of "<t>" (re-run after a fix): report both and the combined view
    for t in list(out["targets"]):
        if t.endswith("_rerun") and t[: -len("_rerun")] in out["targets"]:
            b = t[: -len("_rerun")]
            newer = {r["scenario"]: r for r in out["targets"][t]["recs"]}
            merged = [dict(newer[r["scenario"]], superseded_by_rerun=True) if r["scenario"] in newer else r for r in out["targets"][b]["recs"]]
            out["targets"][b + "_final"] = {"recs": merged, "note": f"{b} with the scenarios of {t} replaced by their re-run"}
    for t, v in list(out["targets"].items()):
        recs = v.pop("recs")
        summ = {
            "scenarios": len(recs),
            "pass": sum(1 for x in recs if x["status"] == "PASS"),
            "fail": sum(1 for x in recs if x["status"] == "FAIL"),
            "checks_pass": sum(x["checks_pass"] for x in recs),
            "checks_fail": sum(x["checks_fail"] for x in recs),
            "by_dataset": {},
        }
        for x in recs:
            d = "edge" if str(x["scenario"]).startswith("EDGE") else (x["dataset"] or "edge")
            b = summ["by_dataset"].setdefault(d, {"scenarios": 0, "pass": 0, "fail": 0})
            b["scenarios"] += 1
            b["pass" if x["status"] == "PASS" else "fail"] += 1
        out["targets"][t] = {**v, "summary": summ, "scenarios": recs}
    with open(os.path.join(audit, "BROWSER_TEST_RESULTS.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
    cols = ["target", "filename", "scenario", "dataset", "entity", "label", "stage", "what", "url",
            "archive_id", "population", "expected", "actual", "status"]
    with open(os.path.join(audit, "SCREENSHOT_INDEX.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for row in rows:
            w.writerow({k: ("" if row.get(k) is None else str(row.get(k)).replace("\n", " | ")) for k in cols})
    for t, v in out["targets"].items():
        print(t, json.dumps(v["summary"]))
    missing = [r["filename"] for r in rows if r["filename"] and not os.path.exists(os.path.join(audit, r["filename"]))]
    print("screenshots indexed:", len(rows), "missing files:", len(missing))
    for m in missing[:10]:
        print("  missing", m)


if __name__ == "__main__":
    main()
