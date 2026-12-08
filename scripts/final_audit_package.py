"""Package the final audit into OMNIAplus_Final_Conference_Demo_Audit_20261208.zip (worktree root).

Usage: python scripts/final_audit_package.py <base_commit>

Layout (one top folder):
  *.md, BROWSER_TEST_RESULTS.json, SCREENSHOT_INDEX.csv, ALL_ENTITY_COVERAGE_*.csv   top level
  OMNIAplus_Cursor_Final_Remaining_Tasks.md                                          top level
  evidence/screenshots*/...                                                          every browser run
  raw/{browser_results_*,coverage,threshold,semantic,adaptation,scenarios}/ + logs   script and test outputs
  patches/*.patch                                                                    git format-patch <base>..HEAD
  SHA256SUMS.txt                                                                     sha256 of every file above
A secret scan runs over every text file before writing; the build stops on a hit.
"""
from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / "docs" / "final-demo-redesign" / "final_audit_20261208"
NAME = "OMNIAplus_Final_Conference_Demo_Audit_20261208"
OUT = ROOT / f"{NAME}.zip"
SECRET = re.compile(
    r"(-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|hf_[A-Za-z0-9]{30,}"
    r"|sk-[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[bp]-[A-Za-z0-9-]{20,}|vercel_[A-Za-z0-9]{20,}"
    r"|(?i:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*['\"][^'\"\s]{8,})"
)
TEXT = {".md", ".json", ".csv", ".txt", ".log", ".patch", ".ts", ".py"}


def main() -> None:
    base = sys.argv[1]
    files: list[tuple[Path, str]] = []
    top = ["FINAL_STATUS.md", "PAPER_TO_IMPLEMENTATION_MATRIX.md", "SUGGESTED_ENTITY_JUSTIFICATION.md",
           "SCIENTIFIC_VERIFICATION.md", "UI_UX_AUDIT.md", "ISSUE_RESOLUTION_LEDGER.md", "THRESHOLD_VERIFICATION.md",
           "SEMANTIC_VALIDATION_AUDIT.md", "EMBEDDING_ADAPTATION_VERIFICATION.md", "PRESENTER_WALKTHROUGH.md",
           "DEPLOYMENT_AND_ROLLBACK.md", "BROWSER_TEST_RESULTS.json", "SCREENSHOT_INDEX.csv"]
    for n in top:
        p = AUDIT / n
        if not p.exists():
            sys.exit(f"missing {p}")
        files.append((p, n))
    for n in ("ALL_ENTITY_COVERAGE_WD_SINGER.csv", "ALL_ENTITY_COVERAGE_NELL23K.csv"):
        files.append((AUDIT / "coverage" / n, n))
    files.append((ROOT / "OMNIAplus_Cursor_Final_Remaining_Tasks.md", "OMNIAplus_Cursor_Final_Remaining_Tasks.md"))
    for p in sorted((AUDIT / "evidence").rglob("*")):
        if p.is_file():
            files.append((p, "evidence/" + p.relative_to(AUDIT / "evidence").as_posix()))
    for sub in sorted(AUDIT.iterdir()):
        if sub.is_dir() and (sub.name.startswith("browser_results_") or sub.name in ("coverage", "threshold", "semantic", "adaptation", "scenarios")):
            for p in sorted(sub.rglob("*")):
                if p.is_file():
                    files.append((p, "raw/" + p.relative_to(AUDIT).as_posix()))
    for p in sorted(AUDIT.glob("browser_run_*.log")):
        files.append((p, "raw/logs/" + p.name))
    pdir = AUDIT / "_patches"
    pdir.mkdir(exist_ok=True)
    for old in pdir.glob("*.patch"):
        old.unlink()
    subprocess.run(["git", "format-patch", f"{base}..HEAD", "-o", str(pdir), "--quiet"], cwd=ROOT, check=True)
    for p in sorted(pdir.glob("*.patch")):
        files.append((p, "patches/" + p.name))

    hits = []
    for p, arc in files:
        if p.suffix.lower() in TEXT:
            for i, line in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                if SECRET.search(line):
                    hits.append(f"{arc}:{i}: {line[:120]}")
    if hits:
        print("secret scan hits:")
        print("\n".join(hits[:20]))
        sys.exit(1)

    sums = []
    with zipfile.ZipFile(OUT, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for p, arc in files:
            data = p.read_bytes()
            sums.append(f"{hashlib.sha256(data).hexdigest()}  {arc}")
            z.writestr(f"{NAME}/{arc}", data)
        z.writestr(f"{NAME}/SHA256SUMS.txt", "\n".join(sums) + "\n")
    zsha = hashlib.sha256(OUT.read_bytes()).hexdigest()
    print(f"{OUT.name}: {len(files)} files + SHA256SUMS.txt, {OUT.stat().st_size / 1e6:.1f} MB, sha256 {zsha}")
    print("patches:", ", ".join(p.name for p in sorted(pdir.glob('*.patch'))))


if __name__ == "__main__":
    main()
