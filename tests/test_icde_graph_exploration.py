"""Graph exploration release (G01–G05, G09/G10 server side, G16/G18 security): exact pairs, counts, paging.

Synthetic fixtures check invariants; they live only in this file and never enter the production archive.
Real-archive tests use the verified import (training graph only; no held-out split is read).

Run: python -m pytest tests/test_icde_graph_exploration.py -q
"""
from __future__ import annotations

import json
import sys
import time
from collections import OrderedDict
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.icde_archive import app as appmod, graph, limits, paths, sessions  # noqa: E402

P = "/api/icde/archive/v1"


# ------------------------------------------------------------------ synthetic CSR store (same construction as DatasetStore)
class FakeStore:
    version = "fixture-v1"

    def __init__(self, triples):
        ents = sorted({x for h, _, t in triples for x in (h, t)})
        rels = sorted({r for _, r, _ in triples})
        self.entities, self.relations = ents, rels
        self.e2i = {e: i for i, e in enumerate(ents)}
        self.r2i = {r: i for i, r in enumerate(rels)}
        arr = sorted({(self.e2i[h], self.r2i[r], self.e2i[t]) for h, r, t in triples})
        self.h = np.array([a for a, _, _ in arr], dtype=np.int64)
        self.r = np.array([b for _, b, _ in arr], dtype=np.int64)
        self.t = np.array([c for _, _, c in arr], dtype=np.int64)
        self.nE, self.nR = len(ents), len(rels)
        self.out_ptr = np.searchsorted(self.h, np.arange(self.nE + 1))
        self.in_order = np.lexsort((self.h, self.r, self.t))
        self.in_ptr = np.searchsorted(self.t[self.in_order], np.arange(self.nE + 1))
        self.keys = (self.h * self.nR + self.r) * self.nE + self.t
        self.degree = np.diff(self.out_ptr) + np.diff(self.in_ptr)

    def entity_label(self, e):
        return None

    def relation_label(self, r):
        return None


# N: outgoing r1 (A, B, self-loop), incoming r2 (C), outgoing r2 (D), incoming r1 (E, A),
# parallel N -r3-> A, and a hub H with 120 r4 neighbours for paging.
FIX = [("N", "r1", "A"), ("N", "r1", "B"), ("N", "r1", "N"), ("C", "r2", "N"), ("N", "r2", "D"), ("E", "r1", "N"), ("A", "r1", "N"), ("N", "r3", "A")]
FIX += [("H", "r4", f"x{i:03d}") for i in range(120)] + [("H", "r1", "N")]
ST = FakeStore(FIX)


def keys(edges):
    return {(e["source"], e["relation"], e["target"]) for e in edges}


def browse_all(st, node, **kw):
    cur, out, pages = None, [], 0
    while True:
        r = graph.browse(st, node, cursor=cur, **kw)
        out += r["edges"]
        pages += 1
        if not r["has_more"]:
            return out, pages, r
        cur = r["next_cursor"]


# ------------------------------------------------------------------ G03 exact pairs, no Cartesian product
def test_g03_exact_pairs_no_cartesian_product():
    sel = [{"relation": "r1", "direction": "out"}, {"relation": "r2", "direction": "in"}]
    edges, _, last = browse_all(ST, "N", groups=sel, limit=48)
    assert keys(edges) == {("N", "r1", "A"), ("N", "r1", "B"), ("N", "r1", "N"), ("C", "r2", "N")}
    # the product (r1,r2) x (in,out) would also contain these; they must be absent
    assert not keys(edges) & {("N", "r2", "D"), ("E", "r1", "N"), ("A", "r1", "N")}
    assert last["total_matching_triples"] == 4
    loop = [e for e in edges if e["source"] == e["target"]]
    assert len(loop) == 1 and loop[0]["direction"] == "self"


def test_g03_self_loop_once_when_both_direction_groups_selected():
    edges, _, last = browse_all(ST, "N", groups=[{"relation": "r1", "direction": "out"}, {"relation": "r1", "direction": "in"}], limit=48)
    assert sum(1 for e in edges if e["source"] == e["target"] == "N") == 1
    assert last["total_matching_triples"] == 6  # N->A, N->B, N->N, E->N, A->N, H->N
    assert ("A", "r1", "N") in keys(edges) and ("N", "r1", "A") in keys(edges)  # reverse edges stay distinct


def test_g03_parallel_relations_between_same_endpoints_are_distinct():
    edges, _, _ = browse_all(ST, "N", all_groups=True, limit=48)
    ks = keys(edges)
    assert ("N", "r1", "A") in ks and ("N", "r3", "A") in ks and ("A", "r1", "N") in ks
    assert len(edges) == len(ks)


@pytest.mark.parametrize("bad,err", [
    ({"groups": []}, "EMPTY_SELECTION"),
    ({"groups": None}, "EMPTY_SELECTION"),
    ({"groups": [{"relation": "nope", "direction": "out"}]}, "UNKNOWN_RELATION"),
    ({"groups": [{"relation": "r1", "direction": "sideways"}]}, "INVALID_GROUP_DIRECTION"),
    ({"groups": [{"relation": "r1", "direction": "out"}], "all_groups": True}, "AMBIGUOUS_SELECTION"),
    ({"all_groups": True, "relations": ["nope"]}, "UNKNOWN_RELATION"),
])
def test_g03_invalid_or_empty_selection_never_broadens(bad, err):
    with pytest.raises(graph.GraphRequestError) as e:
        graph.browse(ST, "N", **bad)
    assert e.value.detail["error"] == err


def test_unknown_entity_is_404():
    with pytest.raises(graph.GraphRequestError) as e:
        graph.preview(ST, "ZZZ")
    assert e.value.status == 404


# ------------------------------------------------------------------ G04 preview counts recomputed independently
def test_g04_preview_counts_match_independent_recount():
    vis_n = ["N", "A", "C"]
    vis_e = [["N", "r1", "A"], ["C", "r2", "N"], ["A", "r1", "N"], ["N", "r9", "A"]]  # the last one is not observed: ignored
    pv = graph.preview(ST, "N", visible_nodes=vis_n, visible_edges=vis_e)
    inc = {x for x in FIX if "N" in (x[0], x[2])}
    nbrs = {x[2] if x[0] == "N" else x[0] for x in inc} - {"N"}
    assert pv["incident_triples"] == len(inc) == 9
    assert pv["unique_neighbors"] == len(nbrs) == 6  # A B C D E H
    assert pv["visible_incident_triples"] == 3 and pv["unshown_incident_triples"] == 6
    assert pv["visible_neighbor_entities"] == 2 and pv["unshown_neighbor_entities"] == 4
    g = {(x["direction"], x["relation"]): x for x in pv["groups"]}
    assert g[("out", "r1")]["total_triples"] == 3 and g[("out", "r1")]["self_loops"] == 1
    assert g[("out", "r1")]["unique_neighbors"] == 2 and g[("out", "r1")]["visible_neighbors"] == 1 and g[("out", "r1")]["remaining_neighbors"] == 1
    assert g[("in", "r1")]["total_triples"] == 4 and g[("in", "r1")]["visible_triples"] == 1  # E, A, H, self-loop
    # group neighbour counts are not additive (A appears in three groups)
    assert sum(x["unique_neighbors"] for x in pv["groups"]) > pv["unique_neighbors"]
    # group triple totals over-count only by the self-loop (it belongs to both r1 groups)
    assert sum(x["total_triples"] for x in pv["groups"]) == pv["incident_triples"] + pv["self_loops"]


def test_g04_filtered_preview_reports_the_unfiltered_total():
    pv = graph.preview(ST, "N", direction="out", relations=["r1"])
    assert pv["filter"]["active"] and pv["incident_triples"] == 3 and pv["all_relations_incident_triples"] == 9
    assert {(x["direction"], x["relation"]) for x in pv["groups"]} == {("out", "r1")}


# ------------------------------------------------------------------ G05 paging: stable, complete, cursor-bound
def test_g05_hub_pages_complete_and_deterministic():
    sel = [{"relation": "r4", "direction": "out"}]
    a, pages, last = browse_all(ST, "H", groups=sel, limit=48)
    b, _, _ = browse_all(ST, "H", groups=sel, limit=48)
    assert pages == 3 and len(a) == 120 == len(keys(a)) == last["total_matching_triples"]
    assert [tuple(e.values()) for e in a] == [tuple(e.values()) for e in b]
    assert [e["target"] for e in a] == sorted(e["target"] for e in a)  # documented order (relation, head, tail)


def test_g05_cursor_is_bound_to_node_and_selection():
    sel = [{"relation": "r4", "direction": "out"}]
    p1 = graph.browse(ST, "H", groups=sel, limit=12)
    with pytest.raises(graph.GraphRequestError) as e:
        graph.browse(ST, "H", groups=[{"relation": "r1", "direction": "out"}], cursor=p1["next_cursor"])
    assert e.value.status == 409
    with pytest.raises(graph.GraphRequestError) as e:
        graph.browse(ST, "N", groups=sel, cursor=p1["next_cursor"])
    assert e.value.status == 409
    for bad in ("x", "e30", "!!!", "a" * 600):
        with pytest.raises(graph.GraphRequestError) as e:
            graph.browse(ST, "H", groups=sel, cursor=bad)
        assert e.value.status == 422


def test_g06_page_with_no_new_node_but_new_edge():
    # A is already visible; N -r3-> A is a new observed edge between visible nodes
    r = graph.browse(ST, "N", groups=[{"relation": "r3", "direction": "out"}], visible_nodes=["N", "A"], visible_edges=[["N", "r1", "A"]])
    assert r["returned_triples"] == 1 and r["new_nodes_in_page"] == 0
    assert r["edges"][0]["already_visible"] is False and all(n["already_visible"] for n in r["nodes"])


# ------------------------------------------------------------------ neighbourhood (G01) on the fixture
def test_g01_one_hop_fills_cap_and_counts_are_exact():
    nb = graph.neighborhood(ST, ["H"], hops=1, node_cap=60, edge_cap=120)
    assert nb["counts"]["displayed_nodes"] == 60 and nb["counts"]["displayed_edges"] >= 59
    assert nb["counts"]["available_nodes"] == 122 and not nb["counts"]["available_is_lower_bound"]  # H + 120 + N
    hub = next(n for n in nb["nodes"] if n["id"] == "H")
    assert hub["incident_triples"] == 121 and hub["unshown_incident_triples"] == 121 - sum(1 for e in nb["edges"] if "H" in (e["source"], e["target"]))
    ids = {n["id"] for n in nb["nodes"]}
    assert all(e["source"] in ids and e["target"] in ids for e in nb["edges"])  # no dangling edge


def test_g01_seeds_never_silently_dropped():
    with pytest.raises(graph.GraphRequestError):
        graph.neighborhood(ST, ["N"] * 21)
    with pytest.raises(graph.GraphRequestError) as e:
        graph.neighborhood(ST, ["N", "H", "A"], node_cap=2)
    assert e.value.detail["error"] == "SEEDS_EXCEED_NODE_CAP"
    nb = graph.neighborhood(ST, ["N", "nope"])
    assert nb["unknown_seeds"] == ["nope"]


def test_g08_two_hop_fanout_bounded():
    nb = graph.neighborhood(ST, ["N"], hops=2, node_cap=200, edge_cap=400)
    per_hop = {}
    for n in nb["nodes"]:
        per_hop[n["hop"]] = per_hop.get(n["hop"], 0) + 1
    assert per_hop[2] <= limits.HOP_FANOUT * per_hop[1]  # H has 120 neighbours, at most 24 are drawn through it


# ------------------------------------------------------------------ real archive: HTTP contract
@pytest.fixture(autouse=True)
def isolated_sessions(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "SESSIONS_DIR", tmp_path / "sessions")
    monkeypatch.setattr(sessions, "_CACHE", OrderedDict())
    yield


@pytest.fixture(scope="module")
def c():
    appmod.reset_archive_for_tests()
    appmod.RATE_PER_MIN = 10 ** 9
    return TestClient(appmod.app)


def test_g01_real_defaults_and_hard_caps(c):
    nb = c.post(P + "/datasets/CoDEx-M/neighborhood", json={"seeds": ["Q1860"]}).json()
    # default first view: 40 nodes (limits.DEFAULT_NODE_CAP, mirrored in frontend/src/icde/graphConfig.ts)
    assert nb["counts"]["node_cap"] == 40 and nb["counts"]["edge_cap"] == 120
    assert nb["counts"]["displayed_nodes"] == 40  # one hop is not capped at 24
    for body in ({"seeds": ["Q1860"], "node_cap": 201}, {"seeds": ["Q1860"], "edge_cap": 401}, {"seeds": ["Q1860"], "hops": 4}, {"seeds": ["Q1860"] * 21}, {"seeds": ["Q1860"], "relations": ["NOPE"]}):
        assert c.post(P + "/datasets/CoDEx-M/neighborhood", json=body).status_code == 422, body
    big = c.post(P + "/datasets/CoDEx-L/neighborhood", json={"seeds": ["Q30"], "hops": 2, "node_cap": 200, "edge_cap": 400}).json()
    assert big["counts"]["displayed_nodes"] <= 200 and big["counts"]["displayed_edges"] <= 400


def test_g02_search_is_full_graph_and_ids_verbatim(c):
    w = c.get(P + "/datasets/WN18RR/entities", params={"q": "08524735"}).json()
    assert w["items"][0]["id"] == "08524735"  # leading zero kept as string
    for ds in ("WD-singer", "NELL23K", "FB15K-237-10", "FB15K-237-20", "FB15K-237-50", "FB15K-237", "CoDEx-S", "CoDEx-M", "WN18RR", "CoDEx-L"):
        r = c.get(P + f"/datasets/{ds}/entities", params={"q": ""}).json()
        det = c.get(P + "/datasets").json()
        n = next(d for d in det["datasets"] if d["id"] == ds)["n_entities"]
        assert r["total"] == n  # browse covers every observed entity
        assert c.get(P + f"/datasets/{ds}/entities", params={"q": "zzzz-no-such-entity-zzzz"}).json()["total"] == 0


def test_g05_real_hub_three_pages_stable(c):
    pv = c.post(P + "/datasets/CoDEx-M/expansion-preview", json={"node": "Q1860"}).json()
    assert pv["incident_triples"] == pv["all_relations_incident_triples"] and pv["counts_exact"]
    g = [{"relation": x["relation"], "direction": x["direction"]} for x in pv["groups"]]
    seen, cur, pages = [], None, 0
    while pages < 3:
        r = c.post(P + "/datasets/CoDEx-M/expansion", json={"node": "Q1860", "groups": g, "limit": 48, "cursor": cur}).json()
        seen += [(e["source"], e["relation"], e["target"]) for e in r["edges"]]
        cur, pages = r["next_cursor"], pages + 1
    assert len(seen) == len(set(seen)) == 144
    again = c.post(P + "/datasets/CoDEx-M/expansion", json={"node": "Q1860", "groups": g, "limit": 48}).json()
    assert [(e["source"], e["relation"], e["target"]) for e in again["edges"]] == seen[:48]
    obs = c.post(P + "/datasets/CoDEx-M/triples/verify", json={"triples": [list(x) for x in seen]}).json()["observed"]
    assert all(obs)  # every browsed triple is a training-graph triple
    assert c.post(P + "/datasets/CoDEx-M/expansion", json={"node": "Q30", "groups": g, "cursor": cur}).status_code == 409
    assert c.post(P + "/datasets/CoDEx-M/expansion", json={"node": "Q1860", "groups": g, "relations": ["P31"]}).status_code == 422
    assert c.post(P + "/datasets/CoDEx-M/expansion", json={"node": "Q1860", "groups": g, "dataset_version": "old"}).status_code == 409


def test_g05_real_self_loops_once(c):
    st = appmod.archive().store("WD-singer")
    i = int(np.flatnonzero(st.h == st.t)[0])
    node, rel = st.entities[int(st.h[i])], st.relations[int(st.r[i])]
    r = c.post(P + "/datasets/WD-singer/expansion", json={"node": node, "groups": [{"relation": rel, "direction": "out"}, {"relation": rel, "direction": "in"}], "limit": 48}).json()
    assert sum(1 for e in r["edges"] if e["source"] == e["target"] == node) == 1


def test_legacy_contract_still_answers_but_refuses_broadening(c):
    pv = c.post(P + "/datasets/WD-singer/expansion-preview", json={"node": "Q145"}).json()
    assert {"degree", "out_degree", "in_degree", "exact"} <= set(pv) and all("count" in g for g in pv["groups"])
    rel = pv["groups"][0]["relation"]
    r = c.post(P + "/datasets/WD-singer/expansion", json={"node": "Q145", "relations": [rel], "direction": "both", "limit": 5, "exclude": []}).json()
    assert {"edges", "nodes", "available", "shown", "omitted"} <= set(r)
    assert c.post(P + "/datasets/WD-singer/expansion", json={"node": "Q145", "relations": ["nope"]}).status_code == 422
    assert c.post(P + "/datasets/WD-singer/expansion", json={"node": "Q145", "relations": []}).status_code == 422


def test_g04_incidence_counts_reconcile_with_neighbourhood(c):
    nb = c.post(P + "/datasets/WD-singer/neighborhood", json={"seeds": ["Q145"]}).json()
    ids = [n["id"] for n in nb["nodes"]]
    vis = [[e["source"], e["relation"], e["target"]] for e in nb["edges"]]
    ic = c.post(P + "/datasets/WD-singer/incidence-counts", json={"nodes": ids, "visible_edges": vis}).json()
    for n in nb["nodes"]:
        x = ic["counts"][n["id"]]
        assert x["unshown_incident_triples"] == n["unshown_incident_triples"] == n["omitted_neighbors"]
        assert x["unshown_neighbor_entities"] == n["unshown_neighbor_entities"]
        drawn = sum(1 for e in nb["edges"] if n["id"] in (e["source"], e["target"]))
        assert x["visible_incident_triples"] == drawn


# ------------------------------------------------------------------ G10 overlay: top-K per arm, independent of the table page
def _scope(ds):
    df = pd.read_parquet(paths.IMPORT_DIR / "datasets" / ds / "candidates.parquet")
    cmp = df[df["arm"].isin(["A0_cluster", "V1_matched"])]
    heads = list(dict.fromkeys(cmp.loc[cmp["in_topB"], "head"]))[:8]
    return cmp, heads


@pytest.mark.parametrize("ds", ["WD-singer", "CoDEx-M", "NELL23K"])
def test_g10_overlay_is_first_k_archived_ranks_per_arm(c, ds):
    cmp, heads = _scope(ds)
    sc = cmp[cmp["head"].isin(set(heads))]
    for k in (0, 5, 10, 15):
        ov = c.post(P + f"/datasets/{ds}/candidate-overlay", json={"entities": heads, "policy": "head", "k": k}).json()
        want = set()
        for arm, short in (("A0_cluster", "A0"), ("V1_matched", "V1")):
            top = sc[(sc["arm"] == arm) & sc["in_topB"]].sort_values("topB_rank").head(k)
            assert ov["per_arm"][short]["ranks"] == [int(x) for x in top["topB_rank"]]
            want |= set(zip(top["head"], top["relation"], top["tail"]))
        assert {(r["head"], r["relation"], r["tail"]) for r in ov["rows"]} == want
        if k == 0:
            assert ov["rows"] == []
    # the table page does not change the overlay (it has no offset input at all)
    p0 = c.post(P + f"/datasets/{ds}/candidates", json={"entities": heads, "policy": "head", "limit": 5, "offset": 0}).json()
    p1 = c.post(P + f"/datasets/{ds}/candidates", json={"entities": heads, "policy": "head", "limit": 5, "offset": 5}).json()
    assert p0["rows"] != p1["rows"] or p0["total"] <= 5
    assert c.post(P + f"/datasets/{ds}/candidate-overlay", json={"entities": heads, "k": 7}).status_code == 422


def test_g10_single_arm_list_is_that_arms_topB_only(c):
    for ds in ("WD-singer", "CoDEx-M", "NELL23K", "CoDEx-S"):
        cmp, heads = _scope(ds)
        for order, arm in (("V1", "V1"), ("A0", "A0")):
            r = c.post(P + f"/datasets/{ds}/candidates", json={"entities": heads, "policy": "either", "order": order, "limit": 200}).json()
            assert all(x["arms"][arm] and x["arms"][arm]["in_topB"] for x in r["rows"]), (ds, order)
            assert arm in r["population_rule"]


def test_g09_scope_entity_limit_refused_not_truncated(c):
    st = appmod.archive().store("CoDEx-M")
    ents = st.entities[:201]
    assert c.post(P + "/datasets/CoDEx-M/candidates", json={"entities": ents}).status_code == 422
    assert c.post(P + "/datasets/CoDEx-M/candidates", json={"entities": ents[:200]}).status_code == 200


# ------------------------------------------------------------------ G16 / G18: sessions and request gate
def test_g16_session_ownership_token(c):
    a = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
    b = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
    assert len(a["id"]) == 32 and a["token"] and a["token"] != b["token"]
    assert c.get(P + f"/sessions/{a['id']}").status_code == 404  # no token
    assert c.get(P + f"/sessions/{a['id']}", headers={"X-Session-Token": b["token"]}).status_code == 404  # someone else's token
    assert c.get(P + f"/sessions/{a['id']}/export", headers={"X-Session-Token": b["token"]}).status_code == 404
    assert c.post(P + f"/sessions/{a['id']}/reset", json={"expected_revision": 0}, headers={"X-Session-Token": b["token"]}).status_code == 404
    assert c.get(P + f"/sessions/{a['id']}", headers={"X-Session-Token": a["token"]}).status_code == 200
    stolen = c.post(P + "/sessions", json={"dataset": "WD-singer", "resume": a["id"], "resume_token": b["token"]}).json()
    assert stolen["id"] != a["id"]
    raw = (paths.SESSIONS_DIR / f"{a['id']}.json").read_text(encoding="utf-8")
    assert a["token"] not in raw  # only the token hash is stored


def test_g16_session_quota(c, monkeypatch):
    monkeypatch.setattr(sessions, "MAX_DECISIONS", 1)
    df = pd.read_parquet(paths.IMPORT_DIR / "datasets" / "WD-singer" / "candidates.parquet")
    v1 = df[(df["arm"] == "V1_matched") & df["in_topB"]].sort_values("topB_rank")
    s = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
    h = {"X-Session-Token": s["token"]}
    t = [list(v1.iloc[i][["head", "relation", "tail"]]) for i in range(2)]
    r = c.post(P + f"/sessions/{s['id']}/decisions", json={"triple": t[0], "decision": "accept", "expected_revision": 0}, headers=h).json()
    assert c.post(P + f"/sessions/{s['id']}/decisions", json={"triple": t[1], "decision": "accept", "expected_revision": r["revision"]}, headers=h).status_code == 422


def test_g18_request_gate(c):
    url = P + "/datasets/WD-singer/neighborhood"
    assert c.post(url, content=json.dumps({"seeds": ["Q145"]}), headers={"Content-Type": "text/plain"}).status_code == 415
    assert c.post(url, content=b"x" * (limits.MAX_BODY_BYTES + 1), headers={"Content-Type": "application/json"}).status_code == 413
    r = c.get(P + "/health")
    assert r.headers["cache-control"] == "no-store" and r.headers["x-content-type-options"] == "nosniff"
    for p in ("/docs", "/openapi.json", "/redoc"):
        assert c.get(p).status_code == 404


def test_g18_rate_limit(c, monkeypatch):
    monkeypatch.setattr(appmod, "RATE_PER_MIN", 3)
    hdr = {"X-Forwarded-For": f"203.0.113.{int(time.time()) % 250}"}
    codes = [c.get(P + "/datasets", headers=hdr).status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200] and codes[3:] == [429, 429]
    assert c.get(P + "/health", headers=hdr).status_code == 200  # health is never rate limited


def test_g18_origin_allowlist(c, monkeypatch):
    monkeypatch.setattr(appmod, "_ORIGINS", {"https://omnia-plus-demo-lac.vercel.app"})
    ok = c.post(P + "/sessions", json={"dataset": "WD-singer"}, headers={"Origin": "https://omnia-plus-demo-lac.vercel.app"})
    bad = c.post(P + "/sessions", json={"dataset": "WD-singer"}, headers={"Origin": "https://evil.example"})
    assert ok.status_code == 200 and bad.status_code == 403
