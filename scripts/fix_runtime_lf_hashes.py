"""Normalize runtime_data text to LF and refresh sha256 records for Linux deploy."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
ARCHIVE = REPO / "runtime_data" / "icde_archive_v3"
IMPORT = REPO / "runtime_data" / "icde_import_v1"
TEXT_SUFFIX = {".json", ".csv", ".md", ".txt", ".tsv"}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def to_lf(p: Path) -> bool:
    raw = p.read_bytes()
    fixed = raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    if fixed != raw:
        p.write_bytes(fixed)
        return True
    return False


def main() -> None:
    changed = 0
    for root in (ARCHIVE, IMPORT):
        for p in root.rglob("*"):
            if p.is_file() and p.suffix.lower() in TEXT_SUFFIX:
                if to_lf(p):
                    changed += 1
                    print("lf", p.relative_to(REPO))

    # Refresh per-dataset import manifest self-hashes for files that are text (none usually),
    # and archive_manifest import_manifest_sha256 + files[].sha256 for text artifacts.
    aman_path = ARCHIVE / "archive_manifest.json"
    aman = json.loads(aman_path.read_text(encoding="utf-8"))

    for name, meta in (aman.get("files") or {}).items():
        p = ARCHIVE / name
        if p.exists():
            meta["sha256"] = sha256_file(p)
            meta["bytes"] = p.stat().st_size

    for d in aman.get("datasets") or []:
        ds = d["id"]
        mf = IMPORT / "datasets" / ds / "manifest.json"
        if not mf.exists():
            continue
        # ensure dataset manifest is LF already
        to_lf(mf)
        dman = json.loads(mf.read_text(encoding="utf-8"))
        # refresh output file hashes (binary unchanged; text would update)
        for name, meta in (dman.get("output_files") or {}).items():
            p = mf.parent / name
            if p.exists() and isinstance(meta, dict):
                meta["sha256"] = sha256_file(p)
                meta["bytes"] = p.stat().st_size
        mf.write_text(json.dumps(dman, indent=2) + "\n", encoding="utf-8", newline="\n")
        d["import_manifest_sha256"] = sha256_file(mf)
        print("dataset", ds, d["import_manifest_sha256"][:12])

    aman_path.write_text(json.dumps(aman, indent=1) + "\n", encoding="utf-8", newline="\n")
    # archive_manifest itself may be listed under files
    if "archive_manifest.json" in (aman.get("files") or {}):
        # can't include self easily after write; skip
        pass

    # verify
    from backend.app.icde_archive.store import Archive
    from backend.app.icde_archive import paths

    a = Archive(paths.ARCHIVE_DIR, paths.IMPORT_DIR)
    print("archive_problems", a.problems)
    for ds in a.dataset_ids():
        probs = a.import_problems(ds)
        print("import", ds, probs or "OK")
        if not probs:
            st = a.store(ds)
            print("  store_ok", ds, "n_cand", len(st.candidates))
    print("text_files_rewritten", changed)


if __name__ == "__main__":
    main()
