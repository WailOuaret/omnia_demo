"""Evidence for archived candidates: recorded fields plus indexed checks on the training graph.

Allowed at presentation time (V3 policy 1.1): looking up whether specific triples exist in the observed
training graph. Nothing here learns rules, ranks candidates or predicts facts:
  * rule_paths      - for a rule id recorded by the HPC run (body1|body2|head), list observed 2-hop paths
                      head -body1-> z -body2-> tail. The rule itself, its confidence and support are recorded.
  * cluster_support - observed relation-tail patterns that the candidate's head shares with heads that
                      already have the candidate's (relation, tail). Reconstructed, labelled as such: the run
                      did not save cluster membership.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np

HUB_BRIDGE_IN_X_OUT = 2500  # the generator skipped bridges with in-degree x out-degree above this


def parse_rule_id(rule_id: str) -> Optional[Dict[str, Any]]:
    toks = [t for t in str(rule_id or "").split("|")]
    if len(toks) != 3 or any(not t.strip() for t in toks):
        return None
    return {"id": rule_id, "body": [toks[0], toks[1]], "head": toks[2]}


def observed(st, h: str, r: str, t: str) -> Optional[bool]:
    hi, ri, ti = st.e2i.get(h), st.r2i.get(r), st.e2i.get(t)
    if hi is None or ri is None or ti is None:
        return None
    return bool(st.has(hi, ri, ti))


def rule_paths(st, h: str, t: str, body: List[str], limit: int = 4, max_mid: int = 20000) -> Dict[str, Any]:
    hi, ti = st.e2i.get(h), st.e2i.get(t)
    b1, b2 = st.r2i.get(body[0]), st.r2i.get(body[1])
    if None in (hi, ti, b1, b2):
        return {"total": 0, "paths": [], "status": "ids_not_in_training_vocabulary"}
    rr, tt = st.out_edges(hi)
    mids = tt[rr == b1][:max_mid]
    paths: List[Dict[str, Any]] = []
    total = 0
    for z in mids.tolist():
        if st.has(int(z), b2, ti):
            total += 1
            if len(paths) < limit:
                zid = st.entities[int(z)]
                hub = int(st.in_deg[int(z)]) * int(st.out_deg[int(z)]) > HUB_BRIDGE_IN_X_OUT
                paths.append({"edges": [[h, body[0], zid], [zid, body[1], t]], "bridge": zid, "bridge_hub": hub})
    return {"total": total, "paths": paths, "status": "verified" if total else "no_observed_path",
            "truncated": bool(len(mids) >= max_mid)}


def cluster_groups(st, h: str, r: str, t: str, max_clusters: int = 8, member_cap: int = 10, prop_cap: int = 6) -> Dict[str, Any]:
    """Clusters supporting (h, r, t), grouped exactly as OMNIA forms them (upstream
    candidates_generation/triple_gen.py): a cluster is the set of heads sharing one observed (relation, tail)
    pattern (kept when it has more than one head; clusters overlap). A cluster proposes (h, r, t) when h is a
    member and another member already has (r, t) in the training graph. Reconstructed by index lookup; the run did
    not save cluster membership. Members drawn are capped; sizes and counts are exact."""
    hi, ri, ti = st.e2i.get(h), st.r2i.get(r), st.e2i.get(t)
    if None in (hi, ri, ti):
        return {"status": "ids_not_in_training_vocabulary", "clusters": [], "n_supporting_clusters": 0}
    rt_heads = st.heads_of(ri, ti)
    rt_heads = rt_heads[rt_heads != hi]
    hr, ht = st.out_edges(hi)
    patterns = sorted({(int(a), int(b)) for a, b in zip(hr.tolist(), ht.tolist())} - {(int(ri), int(ti))})
    found: List[Dict[str, Any]] = []
    for a, b in patterns:
        members = st.heads_of(a, b)
        if len(members) < 2:
            continue
        prop_mask = np.isin(members, rt_heads)
        n_prop = int(prop_mask.sum())
        if n_prop == 0:
            continue
        found.append({"a": a, "b": b, "members": members, "prop": members[prop_mask], "n_prop": n_prop})
    # most propagating members first, then the tighter cluster; deterministic tie-break on ids
    found.sort(key=lambda c: (-c["n_prop"], len(c["members"]), st.relations[c["a"]], st.entities[c["b"]]))
    out: List[Dict[str, Any]] = []
    for c in found[:max_clusters]:
        a_id, b_id = st.relations[c["a"]], st.entities[c["b"]]
        prop_idx = sorted(int(x) for x in c["prop"].tolist())
        prop_set = set(prop_idx)
        prop_ids = [st.entities[x] for x in prop_idx[:prop_cap]]
        others = [int(x) for x in sorted(c["members"].tolist()) if int(x) != int(hi) and int(x) not in prop_set]
        other_ids = [st.entities[x] for x in others[: max(0, member_cap - len(prop_ids))]]
        shown = prop_ids + other_ids
        edges = [[h, a_id, b_id]] + [[m, a_id, b_id] for m in shown] + [[p, r, t] for p in prop_ids]
        out.append({
            "pattern": [a_id, b_id],
            "size": int(len(c["members"])),
            "propagators_total": c["n_prop"],
            "propagators_shown": prop_ids,
            "members_shown": shown,
            "edges": edges,
        })
    return {"status": "reconstructed" if found else "none_found", "n_supporting_clusters": len(found), "clusters": out}


def cluster_support(st, h: str, r: str, t: str, max_heads: int = 300, limit: int = 4) -> Dict[str, Any]:
    hi, ri, ti = st.e2i.get(h), st.r2i.get(r), st.e2i.get(t)
    if None in (hi, ri, ti):
        return {"status": "ids_not_in_training_vocabulary", "witnesses": [], "heads_with_rt": 0}
    heads = st.heads_of(ri, ti)
    heads = heads[heads != hi]
    hr, ht = st.out_edges(hi)
    mine = set(zip(hr.tolist(), ht.tolist()))
    out: List[Dict[str, Any]] = []
    n_with_shared = 0
    for h2 in heads[:max_heads].tolist():
        r2, t2 = st.out_edges(int(h2))
        shared = [(a, b) for a, b in zip(r2.tolist(), t2.tolist()) if (a, b) in mine and not (a == ri and b == ti)]
        if shared:
            n_with_shared += 1
            if len(out) < limit:
                h2id = st.entities[int(h2)]
                a, b = shared[0]
                out.append({
                    "head": h2id,
                    "shared": [[st.relations[x], st.entities[y]] for x, y in shared[:3]],
                    "n_shared": len(shared),
                    "edges": [[h, st.relations[a], st.entities[b]], [h2id, st.relations[a], st.entities[b]], [h2id, r, t]],
                })
    return {"status": "reconstructed" if n_with_shared else "none_found", "heads_with_rt": int(len(heads)),
            "heads_checked": int(min(len(heads), max_heads)), "with_shared_pattern": n_with_shared, "witnesses": out}
