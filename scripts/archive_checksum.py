"""Checksum of the recorded-results archive, for before/after comparisons of an interface change.

    python scripts/archive_checksum.py [--rev <git revision>]

Prints, for the tracked archive folders (runtime_data/icde_archive_v3 and runtime_data/icde_import_v1):
  * the number of files and a combined SHA-256 over "relative path  sha256" lines, for the working tree and,
    with --rev, for the same folders in that git revision (read from git objects, the working tree untouched);
  * the result of checking every file listed in archive_manifest.json against its recorded SHA-256.
Only repository-relative paths are printed. Review sessions (runtime_data/archive_sessions) are runtime state,
not research data, and are not part of the checksum.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDERS = ("runtime_data/icde_archive_v3", "runtime_data/icde_import_v1")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def combined(entries: dict[str, str]) -> str:
    return sha256("".join(f"{p}  {h}\n" for p, h in sorted(entries.items())).encode())


def working_tree() -> dict[str, str]:
    out: dict[str, str] = {}
    for folder in FOLDERS:
        for f in sorted((ROOT / folder).rglob("*")):
            if f.is_file():
                out[f.relative_to(ROOT).as_posix()] = sha256(f.read_bytes())
    return out


def at_revision(rev: str) -> dict[str, str]:
    names = subprocess.run(["git", "ls-tree", "-r", "--name-only", rev, "--", *FOLDERS], cwd=ROOT, check=True, capture_output=True, text=True).stdout.split("\n")
    out: dict[str, str] = {}
    for name in filter(None, names):
        blob = subprocess.run(["git", "show", f"{rev}:{name}"], cwd=ROOT, check=True, capture_output=True).stdout
        out[name] = sha256(blob)
    return out


def manifest_check() -> tuple[int, list[str]]:
    base = ROOT / FOLDERS[0]
    manifest = json.loads((base / "archive_manifest.json").read_text(encoding="utf-8"))
    bad: list[str] = []
    for rel, rec in manifest["files"].items():
        expected = rec if isinstance(rec, str) else rec.get("sha256")
        f = base / rel
        if not f.is_file() or (expected and sha256(f.read_bytes()) != expected):
            bad.append(rel)
    return len(manifest["files"]), bad


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rev", help="git revision to compare with (e.g. the verified baseline tag)")
    a = ap.parse_args()
    now = working_tree()
    print(f"working tree: {len(now)} files, combined sha256 {combined(now)}")
    status = 0
    if a.rev:
        then = at_revision(a.rev)
        print(f"{a.rev}: {len(then)} files, combined sha256 {combined(then)}")
        changed = sorted(p for p in set(now) | set(then) if now.get(p) != then.get(p))
        print("identical" if not changed else f"DIFFERENT: {len(changed)} file(s): {', '.join(changed[:10])}")
        status |= bool(changed)
    n, bad = manifest_check()
    print(f"archive_manifest.json: {n - len(bad)}/{n} files match their recorded sha256" + (f"; mismatch: {', '.join(bad[:10])}" if bad else ""))
    status |= bool(bad)
    return status


if __name__ == "__main__":
    sys.exit(main())
