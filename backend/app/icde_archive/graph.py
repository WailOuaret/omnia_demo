"""Observed-graph exploration for the archive presentation: traversal, exact counts and paged browsing.

These are ordinary index operations over the verified TRAINING graph (CSR arrays of DatasetStore).
Nothing here generates, scores or ranks candidates, and no held-out/reference split is read.

Identity: a triple is its row index in the (h, r, t)-sorted training arrays, so a self-loop found
through both the outgoing and the incoming adjacency is one triple. The unit of neighbour selection is
an exact (relation_id, direction) pair relative to the expanded node; a self-loop belongs to both
direction groups of its relation and is counted once in any union.

Functions take any object with the DatasetStore attributes used below (entities, relations, e2i, r2i,
h, r, t, keys, nE, nR, out_ptr, in_order, in_ptr, degree, entity_label, relation_label, version), so
unit tests can use a small synthetic graph without touching the production archive.
"""
from __future__ import annotations

import base64
import hashlib
import json
import threading
from collections import OrderedDict
from typing import Any, Dict, FrozenSet, Iterable, List, Optional, Sequence, Set, Tuple

import numpy as np

from . import limits as L

PAGE_ORDER = "relation id, then head id, then tail id (string order; immutable archive)"
SELF_LOOP_NOTE = "A self-loop belongs to both direction groups of its relation; every total here counts it once."
_EMPTY = np.zeros(0, dtype=np.int64)


class GraphRequestError(Exception):
    """A request the archive refuses instead of silently broadening or truncating it."""

    def __init__(self, status: int, error: str, detail: Any = None):
        super().__init__(error)
        self.status = status
        self.detail = {"error": error, **({"detail": detail} if detail is not None else {})}


# ------------------------------------------------------------------ validation helpers
def _check_id(x: Any, what: str) -> str:
    if not isinstance(x, str) or not x or len(x) > L.MAX_ID_LEN:
        raise GraphRequestError(422, "INVALID_ID", f"{what} must be a non-empty string of at most {L.MAX_ID_LEN} characters")
    return x


def entity_index(st, eid: str) -> int:
    _check_id(eid, "entity id")
    i = st.e2i.get(eid)
    if i is None:
        raise GraphRequestError(404, "ENTITY_NOT_IN_TRAINING_GRAPH", eid)
    return i


def relation_mask(st, relations: Optional[Iterable[str]]) -> Optional[np.ndarray]:
    """None means every relation. Unknown relation ids are refused (never dropped into 'all')."""
    if relations is None:
        return None
    rels = list(relations)
    if not rels:
        return None
    unknown = [r for r in rels if _check_id(r, "relation id") not in st.r2i]
    if unknown:
        raise GraphRequestError(422, "UNKNOWN_RELATION", sorted(set(unknown))[:20])
    m = np.zeros(st.nR, dtype=bool)
    m[[st.r2i[r] for r in rels]] = True
    return m


def check_direction(direction: str) -> str:
    if direction not in ("in", "out", "both"):
        raise GraphRequestError(422, "INVALID_DIRECTION", "direction must be in, out or both")
    return direction


def triple_indices(st, triples: Optional[Iterable[Sequence[str]]], cap: int) -> np.ndarray:
    """Row indices of the given [h, r, t] that are observed training triples (others are ignored: an
    endpoint that exists does not imply that an edge exists)."""
    if triples is None:
        return _EMPTY
    tl = list(triples)
    if len(tl) > cap:
        raise GraphRequestError(422, "TOO_MANY_VISIBLE_EDGES", f"at most {cap}")
    hh, rr, tt = [], [], []
    for x in tl:
        if not isinstance(x, (list, tuple)) or len(x) != 3:
            raise GraphRequestError(422, "MALFORMED_TRIPLE", "visible edges are [head, relation, tail]")
        h, r, t = (_check_id(v, "triple id") for v in x)
        if h in st.e2i and r in st.r2i and t in st.e2i:
            hh.append(st.e2i[h])
            rr.append(st.r2i[r])
            tt.append(st.e2i[t])
    if not hh:
        return _EMPTY
    k = (np.asarray(hh, dtype=np.int64) * st.nR + np.asarray(rr, dtype=np.int64)) * st.nE + np.asarray(tt, dtype=np.int64)
    idx = np.searchsorted(st.keys, k)
    idx = np.minimum(idx, len(st.keys) - 1)
    ok = st.keys[idx] == k
    return np.unique(idx[ok].astype(np.int64))


def entity_indices(st, ids: Optional[Iterable[str]], cap: int) -> np.ndarray:
    if ids is None:
        return _EMPTY
    il = list(ids)
    if len(il) > cap:
        raise GraphRequestError(422, "TOO_MANY_VISIBLE_NODES", f"at most {cap}")
    return np.unique(np.asarray([st.e2i[_check_id(e, "entity id")] for e in il if e in st.e2i], dtype=np.int64))


# ------------------------------------------------------------------ adjacency primitives
def incident(st, u: int, direction: str = "both", mask: Optional[np.ndarray] = None) -> np.ndarray:
    """Sorted unique row indices of the training triples incident to u (self-loops once)."""
    out_i = np.arange(st.out_ptr[u], st.out_ptr[u + 1], dtype=np.int64) if direction in ("out", "both") else _EMPTY
    in_i = np.asarray(st.in_order[st.in_ptr[u]: st.in_ptr[u + 1]], dtype=np.int64) if direction in ("in", "both") else _EMPTY
    if direction == "both" and len(in_i):
        in_i = in_i[st.h[in_i] != u]  # a self-loop is already in the outgoing range: count it once
    # both ranges are duplicate-free and disjoint now; sort only to keep a canonical order
    idx = np.sort(np.concatenate((out_i, in_i))) if len(in_i) and len(out_i) else (out_i if len(out_i) else in_i)
    if mask is not None and len(idx):
        idx = idx[mask[st.r[idx]]]
    return idx


def neighbours(st, u: int, idx: np.ndarray) -> np.ndarray:
    """The other endpoint of each incident triple (u itself for a self-loop)."""
    return np.where(st.h[idx] == u, st.t[idx], st.h[idx])


def _triple_payload(st, i: int) -> Dict[str, Any]:
    h, r, t = st.entities[int(st.h[i])], st.relations[int(st.r[i])], st.entities[int(st.t[i])]
    return {"source": h, "target": t, "relation": r, "relation_label": _label(st.relation_label(r))}


def _label(v: Any) -> Optional[str]:
    return v.strip() if isinstance(v, str) and v.strip() else None


def _node_payload(st, e: int) -> Dict[str, Any]:
    eid = st.entities[e]
    return {"id": eid, "label": _label(st.entity_label(eid)), "degree": int(st.degree[e])}


# ------------------------------------------------------------------ group selection (exact pairs)
Group = Tuple[int, str]  # (relation index, "in" | "out")


def parse_groups(st, groups: Optional[Iterable[Dict[str, Any]]]) -> FrozenSet[Group]:
    if groups is None:
        return frozenset()
    gl = list(groups)
    if len(gl) > L.MAX_GROUPS:
        raise GraphRequestError(422, "TOO_MANY_GROUPS", f"at most {L.MAX_GROUPS}")
    out: Set[Group] = set()
    for g in gl:
        if not isinstance(g, dict):
            raise GraphRequestError(422, "MALFORMED_GROUP", "a group is {relation, direction}")
        rel, d = g.get("relation"), g.get("direction")
        _check_id(rel, "relation id")
        if d not in ("in", "out"):
            raise GraphRequestError(422, "INVALID_GROUP_DIRECTION", "group direction must be in or out")
        if rel not in st.r2i:
            raise GraphRequestError(422, "UNKNOWN_RELATION", [rel])
        out.add((st.r2i[rel], d))
    return frozenset(out)


def in_groups(st, u: int, idx: np.ndarray, groups: FrozenSet[Group]) -> np.ndarray:
    """Triples of idx that belong to at least one exact (relation, direction) pair."""
    if not len(idx) or not groups:
        return idx[:0]
    out_m = np.zeros(st.nR, dtype=bool)
    in_m = np.zeros(st.nR, dtype=bool)
    for r, d in groups:
        (out_m if d == "out" else in_m)[r] = True
    rr = st.r[idx]
    keep = ((st.h[idx] == u) & out_m[rr]) | ((st.t[idx] == u) & in_m[rr])
    return idx[keep]


def _ordered(st, idx: np.ndarray) -> List[int]:
    return sorted((int(i) for i in idx), key=lambda i: (st.relations[int(st.r[i])], st.entities[int(st.h[i])], st.entities[int(st.t[i])]))


# ------------------------------------------------------------------ expansion preview (exact counts)
def preview(st, node: str, *, direction: str = "both", relations: Optional[List[str]] = None,
            visible_nodes: Optional[List[str]] = None, visible_edges: Optional[List[List[str]]] = None,
            archive_id: str = "") -> Dict[str, Any]:
    u = entity_index(st, node)
    check_direction(direction)
    mask = relation_mask(st, relations)
    vis_e = triple_indices(st, visible_edges, L.MAX_VISIBLE_EDGES)
    vis_n = entity_indices(st, visible_nodes, L.MAX_VISIBLE_NODES)
    every = incident(st, u, "both", None)
    idx = incident(st, u, direction, mask)
    nb = neighbours(st, u, idx)
    is_vis_e = np.isin(idx, vis_e)
    groups = []
    for d in (("out", "in") if direction == "both" else (direction,)):
        side = (st.h[idx] == u) if d == "out" else (st.t[idx] == u)
        if not side.any():
            continue
        for rel in np.unique(st.r[idx][side]):
            m = side & (st.r[idx] == rel)
            g_nb = np.unique(nb[m])
            g_nb = g_nb[g_nb != u]
            vis_nb = int(np.isin(g_nb, vis_n).sum())
            tot = int(m.sum())
            vis = int((is_vis_e & m).sum())
            rid = st.relations[int(rel)]
            groups.append({
                "relation": rid, "direction": d, "label": _label(st.relation_label(rid)),
                "total_triples": tot, "visible_triples": vis, "remaining_triples": tot - vis,
                "unique_neighbors": int(len(g_nb)), "visible_neighbors": vis_nb, "remaining_neighbors": int(len(g_nb)) - vis_nb,
                "self_loops": int((m & (st.h[idx] == st.t[idx])).sum()),
                "count": tot,  # legacy alias (V3 clients)
            })
    groups.sort(key=lambda g: (-g["total_triples"], g["relation"], g["direction"]))
    uniq = np.unique(nb)
    uniq = uniq[uniq != u]
    vis_nb_all = int(np.isin(uniq, vis_n).sum())
    vis_inc = int(is_vis_e.sum())
    filtered = mask is not None or direction != "both"
    return {
        "archive_id": archive_id, "dataset_version": st.version, "node": node, "label": _label(st.entity_label(node)),
        "counts_exact": True,
        "filter": {"direction": direction, "relations": sorted(relations or []), "active": filtered},
        "incident_triples": int(len(idx)), "unique_neighbors": int(len(uniq)),
        "visible_incident_triples": vis_inc, "unshown_incident_triples": int(len(idx)) - vis_inc,
        "visible_neighbor_entities": vis_nb_all, "unshown_neighbor_entities": int(len(uniq)) - vis_nb_all,
        "all_relations_incident_triples": int(len(every)),
        "self_loops": int((st.h[idx] == st.t[idx]).sum()),
        "groups": groups,
        "self_loop_note": SELF_LOOP_NOTE,
        "neighbor_note": "Neighbour entities exclude the node itself; one neighbour can appear in several groups, so group neighbour counts are not additive.",
        # legacy fields (V3 clients)
        "degree": int(st.degree[u]), "out_degree": int(st.out_ptr[u + 1] - st.out_ptr[u]), "in_degree": int(st.in_ptr[u + 1] - st.in_ptr[u]), "exact": True,
    }


# ------------------------------------------------------------------ paged browsing with a bound cursor
_CACHE_LOCK = threading.Lock()
_ORDER_CACHE: "OrderedDict[Tuple, List[int]]" = OrderedDict()
_ORDER_CACHE_MAX = 64


def _cached_order(st, key: Tuple, build) -> List[int]:
    with _CACHE_LOCK:
        if key in _ORDER_CACHE:
            _ORDER_CACHE.move_to_end(key)
            return _ORDER_CACHE[key]
    val = build()
    with _CACHE_LOCK:
        _ORDER_CACHE[key] = val
        while len(_ORDER_CACHE) > _ORDER_CACHE_MAX:
            _ORDER_CACHE.popitem(last=False)
    return val


def fingerprint(archive_id: str, version: str, node: str, selection: Any) -> str:
    raw = json.dumps([archive_id, version, node, selection, PAGE_ORDER], ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def encode_cursor(fp: str, offset: int) -> str:
    return base64.urlsafe_b64encode(json.dumps({"v": 1, "fp": fp, "o": offset}, separators=(",", ":")).encode()).decode().rstrip("=")


def decode_cursor(cursor: str, fp: str) -> int:
    if not isinstance(cursor, str) or not cursor or len(cursor) > L.MAX_CURSOR_LEN:
        raise GraphRequestError(422, "MALFORMED_CURSOR")
    try:
        pad = "=" * (-len(cursor) % 4)
        obj = json.loads(base64.urlsafe_b64decode(cursor + pad).decode("utf-8"))
        if not isinstance(obj, dict) or obj.get("v") != 1 or not isinstance(obj.get("o"), int) or not isinstance(obj.get("fp"), str):
            raise ValueError
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
        raise GraphRequestError(422, "MALFORMED_CURSOR")
    if obj["fp"] != fp:
        raise GraphRequestError(409, "STALE_OR_FOREIGN_CURSOR", "the cursor belongs to another node, selection, filter or archive version; restart from the first page")
    if obj["o"] < 0:
        raise GraphRequestError(422, "MALFORMED_CURSOR")
    return obj["o"]


def browse(st, node: str, *, groups: Optional[List[Dict[str, Any]]] = None, all_groups: bool = False,
           direction: str = "both", relations: Optional[List[str]] = None, limit: int = L.DEFAULT_PAGE,
           cursor: Optional[str] = None, visible_nodes: Optional[List[str]] = None,
           visible_edges: Optional[List[List[str]]] = None, archive_id: str = "") -> Dict[str, Any]:
    """One page of incident triples for exact (relation, direction) pairs, in a stable order."""
    u = entity_index(st, node)
    check_direction(direction)
    if not isinstance(limit, int) or not 1 <= limit <= L.MAX_PAGE:
        raise GraphRequestError(422, "INVALID_PAGE_SIZE", f"1..{L.MAX_PAGE}")
    if all_groups and groups:
        raise GraphRequestError(422, "AMBIGUOUS_SELECTION", "send either groups or all_groups, not both")
    gs = parse_groups(st, groups)
    if not all_groups and not gs:
        raise GraphRequestError(422, "EMPTY_SELECTION", "choose at least one (relation, direction) group, or send all_groups=true with an explicit filter")
    mask = relation_mask(st, relations) if all_groups else None
    if all_groups:
        selection: Any = {"all_groups": True, "direction": direction, "relations": sorted(relations or [])}
    else:
        selection = {"groups": sorted([st.relations[r], d] for r, d in gs)}
    fp = fingerprint(archive_id, st.version, node, selection)

    def build() -> List[int]:
        if all_groups:
            idx = incident(st, u, direction, mask)
        else:
            idx = in_groups(st, u, incident(st, u, "both", None), gs)
        return _ordered(st, idx)

    order = _cached_order(st, (id(st), st.version, fp), build)
    offset = decode_cursor(cursor, fp) if cursor else 0
    total = len(order)
    if offset > total:
        raise GraphRequestError(422, "MALFORMED_CURSOR", "cursor past the end")
    page = order[offset: offset + limit]
    vis_e = set(triple_indices(st, visible_edges, L.MAX_VISIBLE_EDGES).tolist())
    vis_n = set(entity_indices(st, visible_nodes, L.MAX_VISIBLE_NODES).tolist())
    edges, ends = [], []
    for i in page:
        h_, t_ = int(st.h[i]), int(st.t[i])
        nb = t_ if h_ == u else h_
        edges.append({**_triple_payload(st, i), "direction": "self" if h_ == t_ else ("out" if h_ == u else "in"),
                      "neighbor": st.entities[nb], "already_visible": i in vis_e})
        ends += [h_, t_]
    seen: Set[int] = set()
    nodes = []
    for e in ends:
        if e in seen:
            continue
        seen.add(e)
        nodes.append({**_node_payload(st, e), "already_visible": e in vis_n})
    nxt = offset + len(page)
    has_more = nxt < total
    return {
        "archive_id": archive_id, "dataset_version": st.version, "node": node, "query_fingerprint": fp,
        "selection": selection, "order": PAGE_ORDER,
        "edges": edges, "nodes": nodes,
        "offset": offset, "limit": limit, "returned_triples": len(page), "total_matching_triples": total,
        "remaining_after_page": total - nxt, "has_more": has_more, "next_cursor": encode_cursor(fp, nxt) if has_more else None,
        "new_nodes_in_page": sum(1 for n in nodes if not n["already_visible"]),
        "already_visible_triples_in_page": sum(1 for e in edges if e["already_visible"]),
        "self_loop_note": SELF_LOOP_NOTE,
    }


def legacy_expansion(st, node: str, relations: List[str], direction: str, limit: int, exclude: Iterable[str]) -> Dict[str, Any]:
    """V3 request shape {relations, direction} kept for already-deployed clients. Its meaning is every
    relation in `relations` for every direction in `direction` (a product); new clients use exact pairs.
    Unknown and empty relation lists are refused instead of widening to all edges."""
    u = entity_index(st, node)
    check_direction(direction)
    if not relations:
        raise GraphRequestError(422, "EMPTY_SELECTION", "choose at least one relation")
    mask = relation_mask(st, relations)
    idx = _ordered(st, incident(st, u, direction, mask))
    excl = set(exclude)
    page = idx[:limit]
    edges, nodes, seen = [], [], set()
    for i in page:
        edges.append(_triple_payload(st, i))
        h_, t_ = int(st.h[i]), int(st.t[i])
        nb = t_ if h_ == u else h_
        nid = st.entities[nb]
        if nid not in excl and nid not in seen and nb != u:
            seen.add(nid)
            nodes.append({**_node_payload(st, nb), "hop": 1, "is_seed": False, "omitted_neighbors": 0, "boundary": False})
    return {"node": node, "direction": direction, "relations": sorted(relations), "edges": edges, "nodes": nodes,
            "available": len(idx), "shown": len(page), "omitted": max(0, len(idx) - len(page)), "contract": "legacy relations x direction"}


# ------------------------------------------------------------------ bounded neighbourhood
def _bfs_order(st, u: int, direction: str, mask: Optional[np.ndarray]) -> List[Tuple[int, int]]:
    """(triple, neighbour) incident to u: by relation index, higher-degree neighbours first, then id;
    self-loops last. Topology only; no model score."""
    idx = incident(st, u, direction, mask)
    if not len(idx):
        return []
    nb = neighbours(st, u, idx)
    loops = nb == u
    keys = np.lexsort((nb, -st.degree[nb], st.r[idx], loops))
    return [(int(idx[k]), int(nb[k])) for k in keys]


def neighborhood(st, seeds: List[str], hops: int = 1, direction: str = "both", relations: Optional[List[str]] = None,
                 node_cap: int = L.DEFAULT_NODE_CAP, edge_cap: int = L.DEFAULT_EDGE_CAP, max_seeds: int = L.MAX_SEEDS) -> Dict[str, Any]:
    """Bounded traversal of the observed graph with exact per-node accounting.

    One hop: seeds take turns (round-robin) until the node or edge cap is reached, so a single seed can
    fill the whole cap. Two or three hops: each seed contributes at most max(HOP_FANOUT, room/(2*seeds))
    direct neighbours so deeper nodes can appear, and every intermediate node at most HOP_FANOUT new
    neighbours. A node is only added together with an edge that connects it.
    """
    if not isinstance(seeds, list) or len(seeds) > max_seeds:
        raise GraphRequestError(422, "TOO_MANY_SEEDS", f"at most {max_seeds} seeds")
    if not 1 <= hops <= L.MAX_HOPS:
        raise GraphRequestError(422, "INVALID_HOPS", f"1..{L.MAX_HOPS}")
    if not 1 <= node_cap <= L.HARD_NODE_CAP or not 1 <= edge_cap <= L.HARD_EDGE_CAP:
        raise GraphRequestError(422, "INVALID_CAP", f"node cap 1..{L.HARD_NODE_CAP}, edge cap 1..{L.HARD_EDGE_CAP}")
    check_direction(direction)
    mask = relation_mask(st, relations)
    seed_ids: List[int] = []
    unknown: List[str] = []
    for s in seeds:
        _check_id(s, "seed id")
        if s in st.e2i:
            if st.e2i[s] not in seed_ids:
                seed_ids.append(st.e2i[s])
        else:
            unknown.append(s)
    if len(seed_ids) > node_cap:
        raise GraphRequestError(422, "SEEDS_EXCEED_NODE_CAP", f"{len(seed_ids)} seeds do not fit a node cap of {node_cap}; raise the cap or remove seeds")
    hop_of: "OrderedDict[int, int]" = OrderedDict((s, 0) for s in seed_ids)
    edges: "OrderedDict[int, None]" = OrderedDict()
    truncated = False
    full = False

    def room() -> bool:
        return len(hop_of) < node_cap and len(edges) < edge_cap

    # depth 1: round-robin over seeds
    per_seed = None if hops == 1 else max(L.HOP_FANOUT, (node_cap - len(seed_ids)) // max(1, 2 * len(seed_ids)))
    lists = [_bfs_order(st, s, direction, mask) for s in seed_ids]
    ptr = [0] * len(seed_ids)
    added = [0] * len(seed_ids)
    frontier: List[int] = []
    progress = True
    while progress and not full:
        progress = False
        for k in range(len(seed_ids)):
            lst = lists[k]
            while ptr[k] < len(lst):
                i, nb = lst[ptr[k]]
                if nb in hop_of:
                    ptr[k] += 1
                    if i not in edges:
                        if len(edges) < edge_cap:
                            edges[i] = None
                        else:
                            truncated = True
                    continue
                if per_seed is not None and added[k] >= per_seed:
                    truncated = True
                    ptr[k] = len(lst)
                    break
                if not room():
                    truncated = full = True
                    break
                ptr[k] += 1
                hop_of[nb] = 1
                edges[i] = None
                added[k] += 1
                frontier.append(nb)
                progress = True
                break
            if full:
                break
    # deeper hops: bounded fan-out per intermediate node
    for depth in range(2, hops + 1):
        nxt: List[int] = []
        for u in frontier:
            if full:
                break
            new = 0
            for i, nb in _bfs_order(st, u, direction, mask):
                if nb in hop_of:
                    if i not in edges and len(edges) < edge_cap:
                        edges[i] = None
                    continue
                if new >= L.HOP_FANOUT:
                    truncated = True
                    break
                if not room():
                    truncated = full = True
                    break
                hop_of[nb] = depth
                edges[i] = None
                nxt.append(nb)
                new += 1
        frontier = nxt
    # induced observed edges among the displayed nodes (relation filter applies)
    shown = np.fromiter(hop_of.keys(), dtype=np.int64, count=len(hop_of))
    for u in hop_of:
        if len(edges) >= edge_cap:
            break
        idx = np.arange(st.out_ptr[u], st.out_ptr[u + 1], dtype=np.int64)
        if mask is not None and len(idx):
            idx = idx[mask[st.r[idx]]]
        if not len(idx):
            continue
        for i in idx[np.isin(st.t[idx], shown)].tolist():
            if i in edges:
                continue
            if len(edges) >= edge_cap:
                truncated = True
                break
            edges[i] = None
    shown_e = np.fromiter(edges.keys(), dtype=np.int64, count=len(edges))
    nodes = []
    for e, d in hop_of.items():
        c = node_counts(st, e, direction, mask, shown_e, shown)
        nodes.append({**_node_payload(st, e), "hop": d, "is_seed": e in seed_ids, **c,
                      "omitted_neighbors": c["unshown_incident_triples"],  # legacy alias: unshown incident triples, not entities
                      "boundary": c["unshown_incident_triples"] > 0})
    edge_list = []
    for i in edges:
        p = _triple_payload(st, i)
        edge_list.append({"id": "o:" + "|".join((p["source"], p["relation"], p["target"])), **p, "kind": "observed"})
    reach = reachable(st, seed_ids, hops, direction, mask)
    return {
        "dataset_version": st.version, "seeds": [st.entities[s] for s in seed_ids], "unknown_seeds": unknown,
        "hops": hops, "direction": direction, "relations": sorted(relations or []),
        "nodes": nodes, "edges": edge_list,
        "counts": {
            "displayed_nodes": len(nodes), "displayed_edges": len(edge_list),
            "available_nodes": reach["nodes"], "available_edges": reach["triples"], "available_is_lower_bound": reach["lower_bound"],
            "truncated": bool(truncated or reach["nodes"] > len(nodes) or reach["lower_bound"]),
            "node_cap": node_cap, "edge_cap": edge_cap, "hop_fanout": L.HOP_FANOUT if hops > 1 else None,
            "per_seed_first_hop": per_seed,
        },
        "count_definitions": {
            "available_nodes": "unique entities reachable within the requested hops/direction/filter, seeds included",
            "available_edges": "unique observed triples traversed from nodes closer than the last hop",
            "unshown_incident_triples": "per node: its incident triples in the requested direction/filter that are not drawn",
            "unshown_neighbor_entities": "per node: distinct adjacent entities (other than itself) not among the displayed nodes",
        },
        "source": "observed training graph (canonical split, verified)",
    }


def node_counts(st, e: int, direction: str, mask: Optional[np.ndarray], shown_edges: np.ndarray, shown_nodes: np.ndarray) -> Dict[str, int]:
    idx = incident(st, e, direction, mask)
    vis = int(np.isin(idx, shown_edges).sum()) if len(idx) else 0
    nb = np.unique(neighbours(st, e, idx)) if len(idx) else _EMPTY
    nb = nb[nb != e]
    vis_nb = int(np.isin(nb, shown_nodes).sum()) if len(nb) else 0
    return {"incident_triples": int(len(idx)), "visible_incident_triples": vis, "unshown_incident_triples": int(len(idx)) - vis,
            "unique_neighbors": int(len(nb)), "unshown_neighbor_entities": int(len(nb)) - vis_nb}


def _ranges(starts: np.ndarray, ends: np.ndarray) -> np.ndarray:
    """Concatenation of arange(s, e) for every pair, vectorized."""
    lens = (ends - starts).astype(np.int64)
    tot = int(lens.sum())
    if tot <= 0:
        return _EMPTY
    base = np.repeat(starts.astype(np.int64) - np.concatenate(([0], np.cumsum(lens)[:-1])), lens)
    return base + np.arange(tot, dtype=np.int64)


def reachable(st, seed_ids: List[int], hops: int, direction: str, mask: Optional[np.ndarray]) -> Dict[str, Any]:
    """Exact unique entities and traversed triples within `hops` (vectorized frontier expansion)."""
    seen = np.zeros(st.nE, dtype=bool)
    frontier = np.asarray(seed_ids, dtype=np.int64)
    seen[frontier] = True
    parts: List[np.ndarray] = []
    lower = False
    for _ in range(hops):
        if not len(frontier):
            break
        nb_parts = []
        if direction in ("out", "both"):
            oi = _ranges(st.out_ptr[frontier], st.out_ptr[frontier + 1])
            if mask is not None and len(oi):
                oi = oi[mask[st.r[oi]]]
            parts.append(oi)
            nb_parts.append(st.t[oi])
        if direction in ("in", "both"):
            ii = np.asarray(st.in_order, dtype=np.int64)[_ranges(st.in_ptr[frontier], st.in_ptr[frontier + 1])]
            if mask is not None and len(ii):
                ii = ii[mask[st.r[ii]]]
            parts.append(ii)
            nb_parts.append(st.h[ii])
        nb = np.unique(np.concatenate(nb_parts)) if nb_parts else _EMPTY
        new = nb[~seen[nb]]
        seen[new] = True
        frontier = new
        if int(seen.sum()) > L.REACH_LIMIT:
            lower = True
            break
    triples = int(len(np.unique(np.concatenate(parts)))) if parts else 0
    return {"nodes": int(seen.sum()), "triples": triples, "lower_bound": lower}


def incidence_counts(st, nodes: List[str], visible_edges: Optional[List[List[str]]], direction: str = "both",
                     relations: Optional[List[str]] = None) -> Dict[str, Any]:
    """Exact per-node counts against the client's currently drawn observed nodes and edges (one batch)."""
    if not isinstance(nodes, list) or len(nodes) > L.MAX_COUNT_NODES:
        raise GraphRequestError(422, "TOO_MANY_NODES", f"at most {L.MAX_COUNT_NODES}")
    check_direction(direction)
    mask = relation_mask(st, relations)
    shown_e = triple_indices(st, visible_edges, L.MAX_VISIBLE_EDGES)
    shown_n = entity_indices(st, nodes, L.MAX_COUNT_NODES)
    out: Dict[str, Any] = {}
    unknown = []
    for n in nodes:
        _check_id(n, "entity id")
        if n not in st.e2i:
            unknown.append(n)
            continue
        out[n] = node_counts(st, st.e2i[n], direction, mask, shown_e, shown_n)
    return {"dataset_version": st.version, "direction": direction, "relations": sorted(relations or []), "counts": out,
            "unknown": unknown, "visible_observed_triples_matched": int(len(shown_e)), "exact": True}
