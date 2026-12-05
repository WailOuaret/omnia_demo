"""In-memory, lazily loaded index over one imported dataset (observed TRAIN graph only).

Graph arrays come from graph.npz (sorted by head, relation, tail). Evaluation reference
positives are loaded by a separate accessor that only evaluation code paths call.
"""
from __future__ import annotations

import json
import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

import numpy as np
import pandas as pd

from . import config

Triple = Tuple[str, str, str]


class DatasetNotImported(KeyError):
    pass


class DatasetCorrupted(RuntimeError):
    """The imported copy does not match its manifest (malformed manifest, missing or altered file)."""

    def __init__(self, ds: str, problems: List[str]):
        super().__init__(f"{ds}: " + "; ".join(problems))
        self.ds = ds
        self.problems = problems


def _sha256_file(p: Path) -> str:
    import hashlib

    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_import(ds: str, root: Path) -> Dict[str, Any]:
    """Check manifest.json parses and every output file exists with the recorded sha256 (hashing bytes only)."""
    mf = root / "manifest.json"
    if not mf.exists():
        raise DatasetNotImported(ds)
    try:
        manifest = json.loads(mf.read_text(encoding="utf-8"))
        files = manifest["output_files"]
        if not isinstance(files, dict) or not files:
            raise ValueError("output_files is empty")
    except (ValueError, KeyError, TypeError) as exc:
        raise DatasetCorrupted(ds, [f"manifest.json is malformed ({type(exc).__name__}: {exc})"])
    problems = []
    for name, meta in files.items():
        p = root / name
        if not p.exists():
            problems.append(f"{name} is missing")
        elif _sha256_file(p) != meta.get("sha256"):
            problems.append(f"{name} does not match its manifest sha256")
    if problems:
        raise DatasetCorrupted(ds, problems)
    return manifest


@dataclass
class DatasetStore:
    ds: str
    root: Path
    manifest: Dict[str, Any] = field(default_factory=dict)

    # ------------------------------------------------------------------ loading
    def __post_init__(self) -> None:
        self.manifest = verify_import(self.ds, self.root)
        g = np.load(self.root / "graph.npz", allow_pickle=False)
        self.entities: List[str] = [str(x) for x in g["entities"]]
        self.relations: List[str] = [str(x) for x in g["relations"]]
        self.h = g["h"].astype(np.int64)
        self.r = g["r"].astype(np.int64)
        self.t = g["t"].astype(np.int64)
        self.nE = len(self.entities)
        self.nR = len(self.relations)
        self.e2i = {e: i for i, e in enumerate(self.entities)}
        self.r2i = {r: i for i, r in enumerate(self.relations)}
        # out CSR (already sorted by h, r, t)
        self.out_ptr = np.searchsorted(self.h, np.arange(self.nE + 1))
        # in CSR (sorted by t, r, h)
        self.in_order = np.lexsort((self.h, self.r, self.t))
        self.in_ptr = np.searchsorted(self.t[self.in_order], np.arange(self.nE + 1))
        # membership keys (monotone in (h, r, t) order)
        self.keys = (self.h * self.nR + self.r) * self.nE + self.t
        # (r, t) -> heads, for clustering evidence
        self.rt_order = np.lexsort((self.h, self.t, self.r))
        self.rt_keys = (self.r * self.nE + self.t)[self.rt_order]
        out_deg = np.diff(self.out_ptr)
        in_deg = np.diff(self.in_ptr)
        self.degree = out_deg + in_deg
        self.out_deg = out_deg
        self.in_deg = in_deg
        lab = json.loads((self.root / "labels.json").read_text(encoding="utf-8"))
        self.label_source: str = lab.get("source", "")
        self.ent_labels: Dict[str, str] = lab.get("entities") or {}
        self.rel_labels: Dict[str, str] = lab.get("relations") or {}
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ basics
    @property
    def version(self) -> str:
        return self.manifest["dataset_version"]

    def has(self, h: int, r: int, t: int) -> bool:
        k = (h * self.nR + r) * self.nE + t
        i = int(np.searchsorted(self.keys, k))
        return i < len(self.keys) and int(self.keys[i]) == k

    def has_many(self, hh: np.ndarray, rr: np.ndarray, tt: np.ndarray) -> np.ndarray:
        k = (hh.astype(np.int64) * self.nR + rr.astype(np.int64)) * self.nE + tt.astype(np.int64)
        idx = np.searchsorted(self.keys, k)
        idx = np.minimum(idx, len(self.keys) - 1)
        return self.keys[idx] == k

    def out_edges(self, e: int) -> Tuple[np.ndarray, np.ndarray]:
        a, b = self.out_ptr[e], self.out_ptr[e + 1]
        return self.r[a:b], self.t[a:b]

    def in_edges(self, e: int) -> Tuple[np.ndarray, np.ndarray]:
        sl = self.in_order[self.in_ptr[e] : self.in_ptr[e + 1]]
        return self.h[sl], self.r[sl]

    def heads_of(self, r: int, t: int) -> np.ndarray:
        k = r * self.nE + t
        a = np.searchsorted(self.rt_keys, k, side="left")
        b = np.searchsorted(self.rt_keys, k, side="right")
        return self.h[self.rt_order[a:b]]

    def entity_label(self, eid: str) -> Optional[str]:
        return self.ent_labels.get(eid)

    def relation_label(self, rid: str) -> Optional[str]:
        return self.rel_labels.get(rid)

    def node_payload(self, e: int) -> Dict[str, Any]:
        eid = self.entities[e]
        return {
            "id": eid,
            "label": self.ent_labels.get(eid),
            "degree": int(self.degree[e]),
        }

    # ------------------------------------------------------------------ search
    @cached_property
    def _search_arrays(self):
        ids_l = [e.lower() for e in self.entities]
        labs_l = [(self.ent_labels.get(e) or "").lower() for e in self.entities]
        counts: Dict[str, int] = {}
        for e in self.entities:
            lab = self.ent_labels.get(e)
            if lab:
                counts[lab] = counts.get(lab, 0) + 1
        return ids_l, labs_l, counts

    def search_entities(self, q: str, offset: int = 0, limit: int = 20) -> Dict[str, Any]:
        q = (q or "").strip().lower()
        ids_l, labs_l, dup = self._search_arrays
        scored: List[Tuple[int, int, int]] = []  # (tier, -degree, idx)
        if not q:
            order = np.argsort(-self.degree, kind="stable")
            hits = [(3, -int(self.degree[i]), int(i)) for i in order[: offset + limit]]
            total = self.nE
            scored = hits
        else:
            for i, (sid, slab) in enumerate(zip(ids_l, labs_l)):
                if sid == q or slab == q:
                    tier = 0
                elif slab.startswith(q) or sid.startswith(q):
                    tier = 1
                elif q in slab or q in sid:
                    tier = 2
                else:
                    continue
                scored.append((tier, -int(self.degree[i]), i))
            scored.sort()
            total = len(scored)
        page = scored[offset : offset + limit]
        items = []
        for tier, negdeg, i in page:
            eid = self.entities[i]
            lab = self.ent_labels.get(eid)
            items.append(
                {
                    "id": eid,
                    "label": lab,
                    "degree": -negdeg,
                    "match": ["exact", "prefix", "substring", "browse"][tier],
                    "duplicate_label": bool(lab and dup.get(lab, 0) > 1),
                }
            )
        return {"query": q, "total": total, "offset": offset, "limit": limit, "items": items}

    def search_relations(self, q: str) -> Dict[str, Any]:
        q = (q or "").strip().lower()
        counts = np.bincount(self.r, minlength=self.nR)
        items = []
        for i, rid in enumerate(self.relations):
            lab = self.rel_labels.get(rid) or ""
            if q and q not in rid.lower() and q not in lab.lower():
                continue
            items.append({"id": rid, "label": lab or None, "triples": int(counts[i])})
        items.sort(key=lambda x: (-x["triples"], x["id"]))
        return {"query": q, "total": len(items), "items": items}

    # ------------------------------------------------------------------ neighbourhood
    def neighborhood(
        self,
        seeds: Sequence[str],
        hops: int = 1,
        direction: str = "both",
        relations: Optional[Sequence[str]] = None,
        node_cap: int = config.DEFAULT_NODE_CAP,
        edge_cap: int = config.DEFAULT_EDGE_CAP,
        per_node: int = config.PER_NODE_NEIGHBOR_PAGE,
        expand: Optional[Dict[str, int]] = None,
        collapsed: Optional[Sequence[str]] = None,
    ) -> Dict[str, Any]:
        """Bounded BFS over the observed graph with explicit truncation accounting."""
        hops = max(0, min(int(hops), config.MAX_HOPS))
        node_cap = max(1, min(int(node_cap), config.HARD_NODE_CAP))
        edge_cap = max(1, min(int(edge_cap), config.HARD_EDGE_CAP))
        rel_filter = {self.r2i[r] for r in (relations or []) if r in self.r2i} or None
        expand = {self.e2i[k]: int(v) for k, v in (expand or {}).items() if k in self.e2i}
        collapsed_ids = {self.e2i[c] for c in (collapsed or []) if c in self.e2i}
        seed_ids = [self.e2i[s] for s in seeds if s in self.e2i]
        unknown = [s for s in seeds if s not in self.e2i]

        hop_of: "OrderedDict[int, int]" = OrderedDict()
        for s in seed_ids:
            hop_of.setdefault(s, 0)
        edges: "OrderedDict[Tuple[int, int, int], None]" = OrderedDict()
        omitted: Dict[int, int] = {}
        truncated = False
        frontier = list(seed_ids)
        for depth in range(1, hops + 1):
            nxt: List[int] = []
            for u in frontier:
                if u in collapsed_ids and u not in seed_ids:
                    continue
                inc = self._incident(u, direction, rel_filter)
                limit = per_node * (1 + expand.get(u, 0)) if depth > 1 or len(seed_ids) > 1 else max(per_node * 2, per_node * (1 + expand.get(u, 0)))
                shown = 0
                for (hh, rr, tt, nb) in inc:
                    if shown >= limit:
                        break
                    if nb not in hop_of:
                        if len(hop_of) >= node_cap:
                            truncated = True
                            break
                        hop_of[nb] = depth
                        nxt.append(nb)
                    if len(edges) < edge_cap:
                        edges[(hh, rr, tt)] = None
                    else:
                        truncated = True
                    shown += 1
                omitted[u] = max(0, len(inc) - shown)
            frontier = nxt
        # induced edges among displayed nodes (bounded)
        shown_set = set(hop_of)
        for u in list(hop_of):
            if len(edges) >= edge_cap:
                break
            rr, tt = self.out_edges(u)
            for r_, t_ in zip(rr.tolist(), tt.tolist()):
                if t_ in shown_set and (rel_filter is None or r_ in rel_filter):
                    if len(edges) >= edge_cap:
                        truncated = True
                        break
                    edges[(u, r_, t_)] = None
        avail = self._available_counts(seed_ids, hops, direction, rel_filter)
        nodes = []
        for e, d in hop_of.items():
            p = self.node_payload(e)
            p["hop"] = d
            p["is_seed"] = e in seed_ids
            p["omitted_neighbors"] = int(omitted.get(e, len(self._incident(e, direction, rel_filter)) if d == hops else 0))
            p["boundary"] = p["omitted_neighbors"] > 0
            nodes.append(p)
        edge_list = [
            {
                "id": f"o:{self.entities[a]}|{self.relations[b]}|{self.entities[c]}",
                "source": self.entities[a],
                "target": self.entities[c],
                "relation": self.relations[b],
                "relation_label": self.rel_labels.get(self.relations[b]),
                "kind": "observed",
            }
            for (a, b, c) in edges
        ]
        return {
            "dataset": self.ds,
            "dataset_version": self.version,
            "seeds": [self.entities[s] for s in seed_ids],
            "unknown_seeds": unknown,
            "hops": hops,
            "direction": direction,
            "relations": [self.relations[i] for i in sorted(rel_filter)] if rel_filter else [],
            "nodes": nodes,
            "edges": edge_list,
            "counts": {
                "displayed_nodes": len(nodes),
                "displayed_edges": len(edge_list),
                "available_nodes": avail["nodes"],
                "available_edges": avail["edges"],
                "available_is_lower_bound": avail["lower_bound"],
                "truncated": truncated or avail["nodes"] > len(nodes),
                "node_cap": node_cap,
                "edge_cap": edge_cap,
            },
            "source": "observed training graph (canonical split, verified)",
        }

    def _incident(self, u: int, direction: str, rel_filter: Optional[Set[int]]) -> List[Tuple[int, int, int, int]]:
        out: List[Tuple[int, int, int, int]] = []
        if direction in ("out", "both"):
            rr, tt = self.out_edges(u)
            for r_, t_ in zip(rr.tolist(), tt.tolist()):
                if rel_filter is None or r_ in rel_filter:
                    out.append((u, r_, t_, t_))
        if direction in ("in", "both"):
            hh, rr = self.in_edges(u)
            for h_, r_ in zip(hh.tolist(), rr.tolist()):
                if rel_filter is None or r_ in rel_filter:
                    out.append((h_, r_, u, h_))
        # deterministic: relation, then higher-degree neighbours first, then id
        out.sort(key=lambda x: (x[1], -int(self.degree[x[3]]), x[3]))
        return [x for x in out if x[3] != u] + [x for x in out if x[3] == u]

    def _available_counts(self, seeds: List[int], hops: int, direction: str, rel_filter, limit: int = 50_000) -> Dict[str, Any]:
        seen = set(seeds)
        edges = 0
        frontier = list(seeds)
        lower = False
        for _ in range(hops):
            nxt = []
            for u in frontier:
                inc = self._incident(u, direction, rel_filter)
                edges += len(inc)
                for x in inc:
                    if x[3] not in seen:
                        seen.add(x[3])
                        nxt.append(x[3])
                if len(seen) > limit:
                    lower = True
                    break
            frontier = nxt
            if lower:
                break
        return {"nodes": len(seen), "edges": edges, "lower_bound": lower}

    # ------------------------------------------------------------------ archived candidates
    @cached_property
    def candidates(self) -> pd.DataFrame:
        p = self.root / "candidates.parquet"
        if not p.exists():
            return pd.DataFrame(columns=["cid", "head", "relation", "tail", "arm"])
        return pd.read_parquet(p)

    @cached_property
    def _cand_entity_index(self) -> Dict[str, np.ndarray]:
        df = self.candidates
        idx: Dict[str, List[int]] = {}
        for i, (h, t) in enumerate(zip(df["head"].tolist(), df["tail"].tolist())):
            idx.setdefault(h, []).append(i)
            if t != h:
                idx.setdefault(t, []).append(i)
        return {k: np.asarray(v, dtype=np.int64) for k, v in idx.items()}

    def candidate_rows_for_entities(self, ents: Iterable[str]) -> pd.DataFrame:
        idx = self._cand_entity_index
        parts = [idx[e] for e in ents if e in idx]
        if not parts:
            return self.candidates.iloc[0:0]
        rows = np.unique(np.concatenate(parts))
        return self.candidates.iloc[rows]

    @cached_property
    def recorded_structural(self) -> Dict[str, float]:
        df = self.candidates
        if "transe_l2" not in df.columns:
            return {}
        s = df[(df["arm"] == "S7_adaptive") & df["transe_l2"].notna()]
        return dict(zip(s["cid"], s["transe_l2"].astype(float)))

    @cached_property
    def llm_records(self) -> Dict[str, Dict[str, Any]]:
        p = self.root / "llm_records.json"
        if not p.exists():
            return {}
        recs = json.loads(p.read_text(encoding="utf-8"))
        return {r["cid"]: r for r in recs if r.get("cid")}

    @cached_property
    def evaluation(self) -> Dict[str, Any]:
        return json.loads((self.root / "evaluation.json").read_text(encoding="utf-8"))

    # ------------------------------------------------------------------ evaluation only
    def reference_keys_for_evaluation(self) -> np.ndarray:
        """EVALUATION ONLY. Never call from generation, evidence, semantic or adaptation code."""
        z = np.load(self.root / "eval" / "reference.npz", allow_pickle=False)
        return (z["h"].astype(np.int64) * self.nR + z["r"].astype(np.int64)) * self.nE + z["t"].astype(np.int64)

    def triple_key(self, h: str, r: str, t: str) -> Optional[int]:
        if h not in self.e2i or t not in self.e2i or r not in self.r2i:
            return None
        return (self.e2i[h] * self.nR + self.r2i[r]) * self.nE + self.e2i[t]


_STORES: Dict[str, DatasetStore] = {}
_STORES_LOCK = threading.Lock()


def get_store(ds: str) -> DatasetStore:
    with _STORES_LOCK:
        st = _STORES.get(ds)
        if st is None:
            st = DatasetStore(ds, config.dataset_dir(ds))
            _STORES[ds] = st
        return st


def catalog() -> Dict[str, Any]:
    idx = config.import_dir() / "index.json"
    if not idx.exists():
        return {"status": "NOT_IMPORTED", "datasets": [], "import_dir": str(config.import_dir())}
    return json.loads(idx.read_text(encoding="utf-8"))
