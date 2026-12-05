"""Normalize archive text files to LF and refresh sha256 entries in archive_manifest.json."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "runtime_data" / "icde_archive_v3"
TEXT = [
    "adaptation/records.json",
    "archive_audit.csv",
    "archive_coverage.json",
    "GUIDED_CASES.json",
    "missing_hpc_artifacts.json",
    "paper_results_matched.csv",
]


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    for rel in TEXT:
        p = ROOT / rel
        raw = p.read_bytes().replace(b"\r\n", b"\n").replace(b"\r", b"\n")
        p.write_bytes(raw)
        print("normalized", rel, sha256(p))

    man_path = ROOT / "archive_manifest.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))
    updated = 0

    def walk(obj):
        nonlocal updated
        if isinstance(obj, dict):
            if "sha256" in obj and "path" in obj and isinstance(obj["path"], str):
                p = ROOT / obj["path"]
                if p.exists():
                    obj["sha256"] = sha256(p)
                    updated += 1
            for k, v in list(obj.items()):
                if (
                    isinstance(v, str)
                    and len(v) == 64
                    and all(c in "0123456789abcdef" for c in v.lower())
                ):
                    p = ROOT / k
                    if p.exists():
                        obj[k] = sha256(p)
                        updated += 1
                        continue
                walk(v)
        elif isinstance(obj, list):
            for x in obj:
                walk(x)

    walk(man)
    # also rewrite manifest itself as LF
    man_path.write_text(json.dumps(man, indent=1) + "\n", encoding="utf-8", newline="\n")
    print("updated_hash_fields", updated)
    print("top_keys", list(man.keys())[:40])


if __name__ == "__main__":
    main()
