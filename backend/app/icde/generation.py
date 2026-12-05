"""Provenance evidence and scope-restricted LIVE candidate generation.

Semantics are those of the validated research pipeline (sparse_generation.candidate_fusion):
  * L0 (OMNIA clustering) = baseline/fast_omnia_l0.generate_omnia_candidates_fast: for every
    (relation, tail) pattern shared by >= 2 heads, cross the heads with the union of their patterns,
    drop observed triples. Computed here *restricted to a scope* with identical semantics (L0 has
    no cap, so a scoped computation is exact).
  * L1 (two-hop rules) = sparse_generation.rule_generator.generate_rule_candidates(train,
    min_support=3, min_confidence=0.1, max_candidates=50000): the research function itself is run
    locally on the full observed graph (cached per dataset) and then filtered to the scope. This
    keeps its first-seen rule attribution, its bounded path sample and its 50k cap bit-for-bit.
  * Union semantics of build_generated_union: rows present in both L0 and L1 keep the L1 row, so
    their rt_freq is 0 (a quirk of the archived pipeline that we reproduce, not fix).
  * Scoring pool P (select_scoring_pool): pre_score = 1.0*multi + 0.4*L0 + 0.3*conf + 0.3*rt/RTmax,
    ordered by (-pre_score, Head, Relation, Tail), top P. Membership of a live candidate is decided
    against the archived last pool row of the same arm (a recorded boundary, not hidden data).
  * Ranking (rank_original_fusion, use_type=False): 1.0*[L0&L1] + 0.4*L0 + 0.3*conf + 0.3*rt/RTmax_pool.

Rules and clusters are always learned on the full observed graph; scope only filters which
candidates are returned. Nothing in this module reads evaluation reference data.
"""
from __future__ import annotations

import threading
import time
from typing import Any, Callable, Dict, List, Optional, Sequence, Set, Tuple

import numpy as np
import pandas as pd

from . import config
from .dataset_store import DatasetStore
from .research import research_import

BRIDGE_SKIP = 2500  # generate_rule_candidates: `if len(ins) * len(outs) > 2500: continue`
L1_PARAMS = {"min_support": 3, "min_confidence": 0.1, "max_candidates": 50000}
POLICIES = ("head", "either", "both")


class Cancelled(Exception):
    pass


def _check(cancel: Optional[Callable[[], bool]]) -> None:
    if cancel and cancel():
        raise Cancelled()


# ============================================================================ research train frame
def research_train_frame(store: DatasetStore) -> pd.DataFrame:
    """The observed training graph in the row order used by the research runner.

    Row order drives first-seen rule attribution in generate_rule_candidates. The campaign canonical
    train.tsv (deduplicated, first occurrence kept) was verified on 2026-12-05 to be identical, row for
    row, to scripts/run_v3._resolve_data(...)["train"] for all ten datasets (see
    icde_evidence/live_generation_equivalence.json), so we read it directly instead of importing run_v3
    (which mutates sys.path).
    """
    canon = config.CAMPAIGN / "manifests" / "canonical" / store.ds / "train.tsv"
    rows, seen = [], set()
    for line in canon.read_text(encoding="utf-8").splitlines():
        line = line.rstrip("\r")
        if not line.strip():
            continue
        p = line.split("\t")
        key = (p[0].strip(), p[1].strip(), p[2].strip())
        if key not in seen:
            seen.add(key)
            rows.append(key)
    df = pd.DataFrame(rows, columns=["Head", "Relation", "Tail"])
    df.attrs["loader"] = "campaign canonical train.tsv (row order == research run_v3._resolve_data)"
    return df


# ============================================================================ L1: research function, cached
_L1: Dict[str, Dict[str, Any]] = {}
_L1_LOCK = threading.Lock()


def global_l1(store: DatasetStore) -> Dict[str, Any]:
    """Run research generate_rule_candidates on the full observed graph (cached per dataset version)."""
    with _L1_LOCK:
        if store.version in _L1:
            return _L1[store.version]
    rg = research_import("rule_generator")
    t0 = time.time()
    train = research_train_frame(store)
    loader = train.attrs.get("loader", "")
    l1 = rg.generate_rule_candidates(train, **L1_PARAMS)
    seconds = time.time() - t0
    _, out_e, in_e, observed = rg._build_indexes(train)
    rules = rg._rule_stats(out_e, in_e, observed, min_support=L1_PARAMS["min_support"])
    if len(rules):
        rules = rules[rules["confidence"] >= L1_PARAMS["min_confidence"]].head(100).reset_index(drop=True)
    by_key: Dict[Tuple[int, int, int], Tuple[str, float, int, int]] = {}
    unmapped = 0
    if len(l1):
        for order, (h, r, t, rid, conf, supp) in enumerate(
            zip(l1["Head"], l1["Relation"], l1["Tail"], l1["rule_id"], l1["rule_confidence"], l1["rule_support"])
        ):
            if h in store.e2i and r in store.r2i and t in store.e2i:
                by_key[(store.e2i[h], store.r2i[r], store.e2i[t])] = (str(rid), float(conf), int(supp), order)
            else:
                unmapped += 1
    by_head: Dict[int, List[Tuple[int, int, int]]] = {}
    by_tail: Dict[int, List[Tuple[int, int, int]]] = {}
    for k in by_key:
        by_head.setdefault(k[0], []).append(k)
        by_tail.setdefault(k[2], []).append(k)
    info = {
        "by_key": by_key,
        "by_head": by_head,
        "by_tail": by_tail,
        "n_candidates": int(len(l1)),
        "unmapped": unmapped,
        "capped": bool(len(l1) >= L1_PARAMS["max_candidates"]),
        "rules": rules,
        "n_rules": int(len(rules)),
        "seconds": round(seconds, 3),
        "loader": loader,
        "source": "research sparse_generation.rule_generator.generate_rule_candidates (full observed graph)",
        "params": dict(L1_PARAMS),
    }
    with _L1_LOCK:
        _L1[store.version] = info
    return info


def rule_table(store: DatasetStore) -> List[Dict[str, Any]]:
    info = global_l1(store)
    out = []
    for row in info["rules"].itertuples(index=False):
        out.append(
            {
                "rule_id": f"{row.r1}|{row.r2}|{row.r3}",
                "body": [row.r1, row.r2],
                "head": row.r3,
                "confidence": float(row.confidence),
                "head_support": int(row.head_support),
                "body_support": int(row.body_support),
            }
        )
    return out


# ============================================================================ evidence (recomputed from train)
def _bridge_ok(store: DatasetStore, z: int) -> bool:
    ins = int(store.in_deg[z])
    outs = int(store.out_deg[z])
    return ins > 0 and outs > 0 and ins * outs <= BRIDGE_SKIP


def rule_witnesses(store: DatasetStore, h: str, r1: str, r2: str, t: str, limit: int = 25) -> Dict[str, Any]:
    """Observed two-hop paths h -r1-> z -r2-> t (all from the training graph)."""
    if h not in store.e2i or t not in store.e2i or r1 not in store.r2i or r2 not in store.r2i:
        return {"paths": [], "total": 0, "status": "ids_not_in_training_vocabulary"}
    hi, ti, a, b = store.e2i[h], store.e2i[t], store.r2i[r1], store.r2i[r2]
    rr, zz = store.out_edges(hi)
    zs = zz[rr == a]
    paths = []
    for z in zs.tolist():
        rr2, tt2 = store.out_edges(z)
        if np.any((rr2 == b) & (tt2 == ti)):
            zid = store.entities[z]
            paths.append(
                {
                    "z": zid,
                    "z_label": store.entity_label(zid),
                    "edges": [[h, r1, zid], [zid, r2, t]],
                    "bridge_degree_in_out": [int(store.in_deg[z]), int(store.out_deg[z])],
                    "bridge_used_by_generator": _bridge_ok(store, z),
                }
            )
    total = len(paths)
    return {"paths": paths[:limit], "total": total, "status": "verified" if total else "no_observed_path"}


def cluster_witnesses(store: DatasetStore, h: str, r: str, t: str, limit: int = 10) -> Dict[str, Any]:
    """OMNIA clustering evidence: h shares an observed (r', t') pattern with h2, and (h2, r, t) is observed."""
    if h not in store.e2i or t not in store.e2i or r not in store.r2i:
        return {"witnesses": [], "total": 0, "status": "ids_not_in_training_vocabulary"}
    hi, ri, ti = store.e2i[h], store.r2i[r], store.e2i[t]
    holders = store.heads_of(ri, ti)
    holders = holders[holders != hi]
    if len(holders) == 0:
        return {"witnesses": [], "total": 0, "status": "no_observed_holder"}
    holder_set = set(holders.tolist())
    rr, tt = store.out_edges(hi)
    out = []
    total = 0
    for rp, tp in zip(rr.tolist(), tt.tolist()):
        heads = store.heads_of(rp, tp)
        if len(heads) < 2:
            continue
        shared = [x for x in heads.tolist() if x in holder_set]
        if not shared:
            continue
        total += len(shared)
        if len(out) < limit:
            h2 = shared[0]
            out.append(
                {
                    "shared_pattern": {
                        "relation": store.relations[rp],
                        "tail": store.entities[tp],
                        "relation_label": store.relation_label(store.relations[rp]),
                        "tail_label": store.entity_label(store.entities[tp]),
                    },
                    "cluster_size": int(len(heads)),
                    "witness_head": store.entities[h2],
                    "witness_head_label": store.entity_label(store.entities[h2]),
                    "edges": [
                        [h, store.relations[rp], store.entities[tp]],
                        [store.entities[h2], store.relations[rp], store.entities[tp]],
                        [store.entities[h2], r, t],
                    ],
                    "n_shared_heads_with_target_triple": len(shared),
                }
            )
    return {"witnesses": out, "total": total, "status": "verified" if total else "no_shared_pattern"}


def candidate_evidence(store: DatasetStore, h: str, r: str, t: str, rule_id: Optional[str] = None) -> Dict[str, Any]:
    ev: Dict[str, Any] = {"cluster": cluster_witnesses(store, h, r, t)}
    if rule_id and rule_id.count("|") == 2:
        r1, r2, r3 = rule_id.split("|")
        rw = rule_witnesses(store, h, r1, r2, t)
        rw["rule_id"] = rule_id
        rw["rule_head_matches_candidate_relation"] = r3 == r
        ev["rule"] = rw
        try:
            rules = {x["rule_id"]: x for x in rule_table(store)}
            ev["rule_stats"] = rules.get(rule_id)
        except Exception as exc:  # pragma: no cover
            ev["rule_stats"] = {"status": f"unavailable: {type(exc).__name__}"}
    ok = all(x is not None for x in (store.e2i.get(h), store.r2i.get(r), store.e2i.get(t)))
    ev["observed_in_training_graph"] = bool(ok and store.has(store.e2i[h], store.r2i[r], store.e2i[t]))
    ev["source"] = "recomputed from the observed training graph (canonical split, fingerprint-verified)"
    return ev


# ============================================================================ L0 scoped (exact)
def _co_cluster_heads(store: DatasetStore, h: int) -> Set[int]:
    rr, tt = store.out_edges(h)
    co: Set[int] = set()
    for rp, tp in zip(rr.tolist(), tt.tolist()):
        heads = store.heads_of(rp, tp)
        if len(heads) >= 2:
            co.update(heads.tolist())
    co.discard(h)
    return co


def scoped_l0(store: DatasetStore, scope: Set[int], policy: str, cap: int, cancel=None) -> Tuple[Set[Tuple[int, int, int]], bool]:
    found: Set[Tuple[int, int, int]] = set()

    def add_many(hh: np.ndarray, rr: np.ndarray, tt: np.ndarray) -> bool:
        if len(hh) == 0:
            return False
        keep = ~store.has_many(hh, rr, tt)
        for a, b, c in zip(hh[keep].tolist(), rr[keep].tolist(), tt[keep].tolist()):
            if policy == "both" and c not in scope:
                continue
            found.add((a, b, c))
            if len(found) >= cap:
                return True
        return False

    for h in sorted(scope):
        _check(cancel)
        co = _co_cluster_heads(store, h)
        if not co:
            continue
        idx = np.concatenate([np.arange(store.out_ptr[x], store.out_ptr[x + 1]) for x in co])
        pats = np.unique(store.r[idx] * store.nE + store.t[idx])
        pr, pt = pats // store.nE, pats % store.nE
        if add_many(np.full(len(pr), h, dtype=np.int64), pr, pt):
            return found, True
    if policy != "either":
        return found, False
    for pt in sorted(scope):
        _check(cancel)
        hh2, rr2 = store.in_edges(pt)
        for h2, pr in zip(hh2.tolist(), rr2.tolist()):
            co = _co_cluster_heads(store, h2)
            if not co:
                continue
            arr = np.fromiter(co, dtype=np.int64)
            if add_many(arr, np.full(len(arr), pr, dtype=np.int64), np.full(len(arr), pt, dtype=np.int64)):
                return found, True
    return found, False


def scoped_l1(store: DatasetStore, scope: Set[int], policy: str) -> Dict[Tuple[int, int, int], Tuple[str, float, int, int]]:
    info = global_l1(store)
    keys: Set[Tuple[int, int, int]] = set()
    for e in scope:
        for k in info["by_head"].get(e, []):
            if policy != "both" or k[2] in scope:
                keys.add(k)
        if policy == "either":
            keys.update(info["by_tail"].get(e, []))
    return {k: info["by_key"][k] for k in keys}


# ============================================================================ archived boundaries (recorded constants)
_BOUNDS: Dict[Tuple[str, str], Dict[str, Any]] = {}


def archived_bounds(store: DatasetStore, arm: str) -> Dict[str, Any]:
    key = (store.version, arm)
    if key in _BOUNDS:
        return _BOUNDS[key]
    df = store.candidates
    sub = df[df["arm"] == arm]
    out: Dict[str, Any] = {"arm": arm, "available": bool(len(sub))}
    if len(sub):
        rt = pd.to_numeric(sub["rt_freq"], errors="coerce").fillna(0.0)
        # Pool max of rt_freq. If > 0 it also equals the union max (pre_score is monotone in rt among
        # L0-only rows, so the highest-rt L0-only row is in the pool whenever any L0-only row is).
        out["rt_max_pool"] = float(rt.max())
        pool = sub[sub["pool_rank"] > 0]
        P = int((store.manifest.get("budgets") or {}).get("scoring_pool_cap_P", 10000) or 10000)
        out["pool_size"] = int(len(pool))
        out["pool_cap"] = P
        out["pool_full"] = bool(len(pool) >= P)
        if len(pool):
            pre = pd.to_numeric(pool["pre_score"], errors="coerce")
            order = sorted(zip((-pre).tolist(), pool["head"].tolist(), pool["relation"].tolist(), pool["tail"].tolist()))
            out["pool_boundary"] = order[-1]  # select_scoring_pool order (-pre, H, R, T): last kept row
        out["topB_size"] = int(sub["in_topB"].sum())
    _BOUNDS[key] = out
    return out


TIE_EPS = 1e-12  # archived CSV scores carry ~16 significant digits; exact ties must stay ties


def _pre_score(has0: bool, has1: bool, conf: float, rt: float, rt_max: float) -> float:
    # Same float operation order as pandas in select_scoring_pool (rt_norm = rt / (max or 1)).
    return 1.0 * float(has0 and has1) + 0.4 * float(has0) + 0.3 * conf + 0.3 * (rt / (rt_max or 1.0))


def _fusion_score(has0: bool, has1: bool, conf: float, rt: float, rt_max: float) -> float:
    # rank_original_fusion(use_type=False); _norm returns zeros when the pool max is 0.
    rt_norm = (rt / rt_max) if rt_max > 0 else 0.0
    return 1.0 * (float(has0) * float(has1)) + 0.4 * float(has0) + 0.3 * conf + 0.3 * rt_norm


def _in_pool(bounds: Dict[str, Any], pre: Optional[float], key: Tuple[str, str, str]) -> Optional[bool]:
    """Recomputed membership in the archived scoring pool; None = cannot be decided from records."""
    if not bounds.get("pool_full"):
        return True
    if pre is None:
        return None
    bneg, bh, br, bt = bounds["pool_boundary"]
    bpre = -bneg
    if pre > bpre + TIE_EPS:
        return True
    if pre < bpre - TIE_EPS:
        return False
    return key <= (bh, br, bt)


# ============================================================================ live scoped run
def live_generate(
    store: DatasetStore,
    scope_entities: Sequence[str],
    relations: Optional[Sequence[str]] = None,
    policy: str = "head",
    cap: int = config.MAX_LIVE_CANDIDATES,
    progress: Optional[Callable[[str, Dict[str, Any]], None]] = None,
    cancel: Optional[Callable[[], bool]] = None,
) -> Dict[str, Any]:
    if policy not in POLICIES:
        raise ValueError(f"policy must be one of {POLICIES}")
    scope = {store.e2i[e] for e in scope_entities if e in store.e2i}
    rel_filter = {store.r2i[r] for r in (relations or []) if r in store.r2i} or None
    t0 = time.time()
    if progress:
        progress("l0", {"status": "running"})
    l0, trunc0 = scoped_l0(store, scope, policy, cap, cancel)
    t_l0 = time.time() - t0
    if progress:
        progress("l0", {"status": "succeeded", "count": len(l0), "truncated": trunc0, "seconds": round(t_l0, 3)})
        progress("l1", {"status": "running", "note": "first call per dataset runs the research rule generator on the full graph"})
    t1 = time.time()
    _check(cancel)
    l1_info = global_l1(store)
    l1 = scoped_l1(store, scope, policy)
    t_l1 = time.time() - t1
    if progress:
        progress("l1", {"status": "succeeded", "count": len(l1), "seconds": round(t_l1, 3), "rules": l1_info["n_rules"],
                        "global_rule_candidates": l1_info["n_candidates"], "global_cap_reached": l1_info["capped"]})
    b_v1 = archived_bounds(store, "V1_matched")
    b_a0 = archived_bounds(store, "A0_cluster")
    b_rule = archived_bounds(store, "RULE_only")
    keys = set(l0) | set(l1)
    if rel_filter is not None:
        keys = {k for k in keys if k[1] in rel_filter}
    rows: List[Dict[str, Any]] = []
    for i, k in enumerate(sorted(keys)):
        if i % 5000 == 0:
            _check(cancel)
        h, r, t = k
        has0 = k in l0
        rec1 = l1.get(k)
        has1 = rec1 is not None
        conf = rec1[1] if has1 else 0.0
        rt_true = float(len(store.heads_of(r, t)))
        rt_union = 0.0 if has1 else rt_true  # L1 row wins the union dedup -> rt_freq filled with 0
        hid, rid, tid = store.entities[h], store.relations[r], store.entities[t]
        row: Dict[str, Any] = {
            "head": hid,
            "relation": rid,
            "tail": tid,
            "has_l0": has0,
            "has_l1": has1,
            "sources": "|".join(x for x, f in (("L0_omnia", has0), ("L1_rule", has1)) if f),
            "rule_id": rec1[0] if has1 else "",
            "rule_confidence": conf if has1 else None,
            "rule_support": rec1[2] if has1 else None,
            "rt_freq_union": rt_union,
            "rt_freq_observed": rt_true,
            "endpoint_in_scope": "both" if (h in scope and t in scope) else ("head" if h in scope else "tail"),
        }
        key3 = (hid, rid, tid)
        if b_v1.get("available"):
            if has0 and not has1 and b_v1["rt_max_pool"] <= 0:
                # The archived pool holds no L0-only row, so the union RT max is not recorded. An L0-only
                # pre_score is at most 0.4 + 0.3 = 0.7; decide membership only when that bound settles it.
                row["v1_pre_score"] = None
                bpre = -b_v1["pool_boundary"][0] if b_v1.get("pool_full") else None
                row["v1_in_pool"] = False if (bpre is not None and bpre > 0.7 + TIE_EPS) else None
            else:
                pre = _pre_score(has0, has1, conf, rt_union, b_v1["rt_max_pool"])
                row["v1_pre_score"] = pre
                row["v1_in_pool"] = _in_pool(b_v1, pre, key3)
            row["v1_rank_score"] = _fusion_score(has0, has1, conf, rt_union, b_v1["rt_max_pool"])
        if has0 and b_a0.get("available"):
            pre0 = _pre_score(True, False, 0.0, rt_true, b_a0["rt_max_pool"])
            row["a0_pre_score"] = pre0
            row["a0_in_pool"] = _in_pool(b_a0, pre0, key3)
            row["a0_rank_score"] = _fusion_score(True, False, 0.0, rt_true, b_a0["rt_max_pool"])
        if has1 and b_rule.get("available"):
            row["rule_in_pool"] = _in_pool(b_rule, _pre_score(False, True, conf, 0.0, 0.0), key3)
        rows.append(row)
    return {
        "rows": rows,
        "l0_count": len(l0),
        "l1_count": len(l1),
        "truncated": trunc0,
        "l1_global": {k: l1_info[k] for k in ("n_candidates", "unmapped", "capped", "n_rules", "seconds", "loader", "source", "params")},
        "bounds": {"V1_matched": _jsonable(b_v1), "A0_cluster": _jsonable(b_a0), "RULE_only": _jsonable(b_rule)},
        "seconds": {"l0": round(t_l0, 3), "l1": round(t_l1, 3), "total": round(time.time() - t0, 3)},
        "scope_size": len(scope),
        "policy": policy,
        "relations": [store.relations[i] for i in sorted(rel_filter)] if rel_filter else [],
    }


def _jsonable(d: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(d)
    if "pool_boundary" in out:
        b = out["pool_boundary"]
        out["pool_boundary"] = {"pre_score": -b[0], "head": b[1], "relation": b[2], "tail": b[3]}
    return out
