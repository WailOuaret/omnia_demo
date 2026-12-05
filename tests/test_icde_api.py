"""Tests for the opt-in OMNIA+ICDE local layer (/api/icde/v1).

Run:  python -m pytest tests/test_icde_api.py -q
Needs the local import (scripts/import_icde_artifacts.py) and the read-only research repository.
"""
from __future__ import annotations

import hashlib
import inspect
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))

from backend.app.icde import config  # noqa: E402

pytestmark = pytest.mark.skipif(not (config.import_dir() / "index.json").exists(), reason="ICDE import not present")

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend.app.icde import adaptation, generation, semantic, sessions  # noqa: E402
from backend.app.icde.dataset_store import DatasetStore, get_store  # noqa: E402
from backend.app.icde.router import router  # noqa: E402

app = FastAPI()
app.include_router(router)
client = TestClient(app)
API = "/api/icde/v1"


def wait_job(jid: str, timeout: float = 600.0) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = client.get(f"{API}/jobs/{jid}").json()
        if j["state"] not in ("queued", "running"):
            return j
        time.sleep(0.3)
    raise AssertionError(f"job {jid} did not finish")


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


# ---------------------------------------------------------------- feature flag (A01)
@pytest.mark.parametrize("flag,expected", [("", 0), ("1", 32)])
def test_flag_controls_mount(flag, expected):
    env = dict(os.environ)
    env.pop("OMNIA_ICDE_ENABLE", None)
    if flag:
        env["OMNIA_ICDE_ENABLE"] = flag
    code = (
        "import sys; from backend.app.main import app; "
        "print(sum('/api/icde/' in getattr(r,'path','') for r in app.routes), any('icde' in m for m in sys.modules))"
    )
    out = subprocess.run([sys.executable, "-c", code], cwd=REPO, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=300)
    assert out.returncode == 0, out.stderr[-2000:]
    n, imported = out.stdout.strip().split()
    assert int(n) == expected
    assert (imported == "True") == bool(flag)


# ---------------------------------------------------------------- import integrity (A02)
def test_import_integrity_all_datasets():
    idx = json.loads((config.import_dir() / "index.json").read_text(encoding="utf-8"))
    assert len(idx["datasets"]) == 10
    for d in idx["datasets"]:
        root = config.dataset_dir(d["id"])
        m = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
        assert m["dataset_version"] == d["dataset_version"]
        for name, meta in m["output_files"].items():
            assert sha256(root / name) == meta["sha256"], f"{d['id']}/{name} changed since import"
        assert m["checks_summary"].get("FAIL", 0) == 0


def test_matched_budget_every_arm_every_dataset():
    # A06: OMNIA (A0), OMNIA+ (V1), RULE_only and S7 are compared at the same budget B = 200
    import pandas as pd

    for ds in ALL_DATASETS:
        df = pd.read_parquet(config.dataset_dir(ds) / "candidates.parquet", columns=["arm", "in_topB"])
        sizes = df[df["in_topB"]].groupby("arm").size().to_dict()
        assert sizes and set(sizes.values()) == {200}, (ds, sizes)


def test_datasets_endpoint_reports_missing_honestly():
    r = client.get(f"{API}/datasets").json()
    by = {x["id"]: x for x in r["datasets"]}
    assert len(by) == 10
    cl = by["CoDEx-L"]["capabilities"]
    assert cl["structural_outputs_recorded"] is False and cl["semantic_outputs_recorded"] is False
    assert "S7_adaptive/candidates.csv" in cl["missing_artifacts"]
    assert by["CoDEx-M"]["adaptation_live"] in (True, False)
    assert all(not v["adaptation_live"] for k, v in by.items() if k != "CoDEx-M")


# ---------------------------------------------------------------- search + neighbourhood (A03, A04)
def test_entity_search_exact_first_and_pagination():
    st = get_store("WD-singer")
    eid = st.entities[int(st.degree.argmax())]
    r = client.get(f"{API}/datasets/WD-singer/entities", params={"q": eid, "limit": 5}).json()
    assert r["items"][0]["id"] == eid and r["items"][0]["match"] == "exact"
    p1 = client.get(f"{API}/datasets/WD-singer/entities", params={"q": "q1", "limit": 5, "offset": 0}).json()
    p2 = client.get(f"{API}/datasets/WD-singer/entities", params={"q": "q1", "limit": 5, "offset": 5}).json()
    assert not {x["id"] for x in p1["items"]} & {x["id"] for x in p2["items"]}


def test_search_same_label_unknown_and_relations():
    # same label, different ids: both entities are listed, each with its own id
    st = get_store("WD-singer")
    by_label = {}
    for e in st.entities:
        lab = (st.entity_label(e) or "").strip().lower()
        if lab and lab != e.lower():
            by_label.setdefault(lab, []).append(e)
    dup_label, dup_ids = next((k, v) for k, v in sorted(by_label.items()) if len(v) > 1)
    r = client.get(f"{API}/datasets/WD-singer/entities", params={"q": dup_label, "limit": 50}).json()
    got = [x["id"] for x in r["items"] if (x.get("label") or "").strip().lower() == dup_label]
    assert set(dup_ids) <= set(got) and len(set(got)) == len(got)
    # unknown text: empty result, not an error
    r = client.get(f"{API}/datasets/WD-singer/entities", params={"q": "zzzz-no-such-entity-zzzz"})
    assert r.status_code == 200 and r.json()["items"] == []
    # relation search by id
    rel = st.relations[0]
    r = client.get(f"{API}/datasets/WD-singer/relations", params={"q": rel}).json()
    assert any(x["id"] == rel for x in r["items"])


def test_neighbourhood_direction_relation_expand_collapse_and_seeds():
    st = get_store("CoDEx-S")
    order = st.degree.argsort()[::-1]
    s1, s2 = st.entities[int(order[0])], st.entities[int(order[5])]
    nb = lambda **kw: client.post(f"{API}/datasets/CoDEx-S/neighborhood", json={"seeds": [s1], **kw}).json()
    # direction: with "out", every 1-hop node is the tail of an observed edge leaving the seed
    out = nb(hops=1, direction="out")
    hop1 = {n["id"] for n in out["nodes"] if n["hop"] == 1}
    assert hop1 and all(st.has(st.e2i[s1], st.r2i[e["relation"]], st.e2i[e["target"]]) for e in out["edges"] if e["source"] == s1)
    assert hop1 <= {e["target"] for e in out["edges"] if e["source"] == s1}
    # relation filter: only edges of that relation are drawn
    rel = next(e["relation"] for e in out["edges"])
    only = nb(hops=1, relations=[rel])
    assert only["edges"] and all(e["relation"] == rel for e in only["edges"])
    # expand shows more neighbours of the seed (it has more than one page)
    base = nb(hops=1)
    more = nb(hops=1, expand={s1: 1})
    assert len(more["nodes"]) >= len(base["nodes"])
    seed_om = lambda r: next(n["omitted_neighbors"] for n in r["nodes"] if n["id"] == s1)
    assert seed_om(more) <= seed_om(base)
    # collapse a 1-hop node: it stays, but is not expanded further
    two = nb(hops=2)
    c = next(n["id"] for n in two["nodes"] if n["hop"] == 1)
    col = nb(hops=2, collapsed=[c])
    assert c in {n["id"] for n in col["nodes"]} and len(col["nodes"]) <= len(two["nodes"])
    # several seeds are all marked as seeds
    multi = client.post(f"{API}/datasets/CoDEx-S/neighborhood", json={"seeds": [s1, s2], "hops": 1}).json()
    assert {n["id"] for n in multi["nodes"] if n["is_seed"]} == {s1, s2}


def test_neighbourhood_caps_and_truncation():
    st = get_store("FB15K-237")
    hub = st.entities[int(st.degree.argmax())]
    r = client.post(f"{API}/datasets/FB15K-237/neighborhood", json={"seeds": [hub, "does-not-exist"], "hops": 2}).json()
    assert r["counts"]["displayed_nodes"] <= config.DEFAULT_NODE_CAP
    assert r["counts"]["displayed_edges"] <= config.DEFAULT_EDGE_CAP
    assert r["counts"]["truncated"] is True
    assert r["unknown_seeds"] == ["does-not-exist"]
    big = client.post(f"{API}/datasets/FB15K-237/neighborhood", json={"seeds": [hub], "hops": 3, "node_cap": 99999, "edge_cap": 99999}).json()
    assert big["counts"]["displayed_nodes"] <= config.HARD_NODE_CAP
    assert big["counts"]["displayed_edges"] <= config.HARD_EDGE_CAP
    assert big["hops"] == 3
    ids = {n["id"] for n in big["nodes"]}
    assert all(e["source"] in ids and e["target"] in ids for e in big["edges"])
    assert all(st.has(st.e2i[e["source"]], st.r2i[e["relation"]], st.e2i[e["target"]]) for e in big["edges"])


# ---------------------------------------------------------------- replay + live (A05, A06, A07)
def _v1_top_heads(ds: str, n: int = 4):
    st = get_store(ds)
    df = st.candidates
    top = df[(df["arm"] == "V1_matched") & df["in_topB"]].sort_values("topB_rank")
    return list(dict.fromkeys(top["head"].tolist()))[:n]


def test_replay_returns_archived_global_ranks():
    heads = _v1_top_heads("WD-singer")
    r = client.post(f"{API}/datasets/WD-singer/candidates/replay", json={"entities": heads, "policy": "head", "only_topB": True}).json()
    assert r["mode"] == "PREPARED_REPLAY"
    assert r["summary"]["V1_matched"]["topB_in_scope"] >= 1
    for row in r["rows"]:
        assert row["head"] in heads
        assert any(a["in_topB"] for a in row["arms"].values())
        assert row["structural"]["status"] in ("RECORDED", "NOT_RECORDED")
    c = r["compare_topB"]
    assert c["omnia_only"] + c["omnia_plus_only"] + c["both"] >= 1


def test_live_scoped_run_matches_archived_topB_and_is_cancellable():
    heads = _v1_top_heads("WD-singer")
    j = client.post(f"{API}/datasets/WD-singer/candidates/live", json={"entities": heads, "policy": "head"}).json()
    done = wait_job(j["id"])
    assert done["state"] == "succeeded", done
    res = done["result"]
    assert res["mode"] == "LIVE_LOCAL_RUN" and done["n_rows"] > 0
    rows = client.get(f"{API}/jobs/{j['id']}/rows", params={"limit": 2000}).json()["rows"]
    st = get_store("WD-singer")
    df = st.candidates
    arch_top = df[(df["arm"] == "V1_matched") & df["in_topB"] & df["head"].isin(heads)]
    live_keys = {(x["head"], x["relation"], x["tail"]): x for x in client.get(f"{API}/jobs/{j['id']}/rows", params={"limit": 2000, "offset": 0}).json()["rows"]}
    all_rows = []
    off = 0
    while True:
        page = client.get(f"{API}/jobs/{j['id']}/rows", params={"limit": 2000, "offset": off}).json()
        all_rows += page["rows"]
        off += 2000
        if off >= page["total"]:
            break
    live_keys = {(x["head"], x["relation"], x["tail"]): x for x in all_rows}
    for rec in arch_top.itertuples(index=False):
        x = live_keys[(rec.head, rec.relation, rec.tail)]
        assert x["v1_in_pool"] is True
        assert abs(x["v1_rank_score"] - float(rec.rank_score)) < 1e-9
        assert x["archived"]["V1_matched"]["in_topB"] is True
    # dedupe: same params return the same job
    j2 = client.post(f"{API}/datasets/WD-singer/candidates/live", json={"entities": heads, "policy": "head"}).json()
    assert j2["id"] == j["id"]
    # cancellation of a large job
    st2 = get_store("CoDEx-S")
    many = [st2.entities[i] for i in st2.degree.argsort()[::-1][:150]]
    jb = client.post(f"{API}/datasets/CoDEx-S/candidates/live", json={"entities": many, "policy": "either"}).json()
    client.post(f"{API}/jobs/{jb['id']}/cancel")
    end = wait_job(jb["id"])
    assert end["state"] in ("canceled", "succeeded")


def test_candidate_provenance_witnesses_are_observed_edges():
    st = get_store("WD-singer")
    df = st.candidates
    row = df[(df["arm"] == "V1_matched") & df["in_topB"] & df["sources"].str.contains("L1")].sort_values("topB_rank").iloc[0]
    r = client.get(f"{API}/datasets/WD-singer/candidate", params={"h": row["head"], "r": row["relation"], "t": row["tail"]}).json()
    ev = r["evidence"]
    assert ev["observed_in_training_graph"] is False
    assert ev["rule"]["status"] == "verified" and ev["rule"]["total"] >= 1
    for p in ev["rule"]["paths"]:
        for h, rel, t in p["edges"]:
            assert st.has(st.e2i[h], st.r2i[rel], st.e2i[t])
    for w in ev["cluster"]["witnesses"]:
        for h, rel, t in w["edges"]:
            assert st.has(st.e2i[h], st.r2i[rel], st.e2i[t])
    assert "Triple: (" in r["llm_prompt_preview"]


# ---------------------------------------------------------------- no leakage (A08)
def test_no_reference_access_in_generation_evidence_semantic_adaptation(monkeypatch):
    for mod in (generation, semantic, sessions, adaptation):
        src = inspect.getsource(mod)
        assert "reference_keys_for_evaluation" not in src
        assert "reference.npz" not in src

    def boom(self):  # pragma: no cover - must never run
        raise AssertionError("evaluation reference accessed outside evaluation")

    monkeypatch.setattr(DatasetStore, "reference_keys_for_evaluation", boom)
    heads = _v1_top_heads("NELL23K", 3)
    st = get_store("NELL23K")
    res = generation.live_generate(st, heads, policy="either")
    assert res["rows"]
    x = res["rows"][0]
    generation.candidate_evidence(st, x["head"], x["relation"], x["tail"], x["rule_id"] or None)
    client.post(f"{API}/datasets/NELL23K/candidates/replay", json={"entities": heads})


# ---------------------------------------------------------------- sessions (A09, A10)
def test_session_decisions_validation_undo_reset_export():
    s = client.post(f"{API}/sessions", json={"dataset": "WD-singer"}).json()
    sid = s["id"]
    st = get_store("WD-singer")
    df = st.candidates
    a, b = df[(df["arm"] == "V1_matched") & df["in_topB"]].iloc[:2].itertuples(index=False)
    r = client.post(f"{API}/sessions/{sid}/decisions", json={"triple": [a.head, a.relation, a.tail], "decision": "accept"})
    assert r.status_code == 200 and r.json()["counts"]["accept"] == 1
    bad = client.post(f"{API}/sessions/{sid}/decisions", json={"triple": ["nope", a.relation, a.tail], "decision": "accept"})
    assert bad.status_code == 422
    same = client.post(f"{API}/sessions/{sid}/decisions", json={"triple": [b.head, b.relation, b.tail], "decision": "correct", "corrected": [b.head, b.relation, b.tail]})
    assert same.status_code == 422
    obs = st.entities[st.h[0]], st.relations[st.r[0]], st.entities[st.t[0]]
    w = client.post(f"{API}/sessions/{sid}/decisions", json={"triple": list(obs), "decision": "reject"}).json()
    assert any("already observed" in x for x in w["warnings"])
    c = client.post(f"{API}/sessions/{sid}/decisions", json={"triple": [b.head, b.relation, b.tail], "decision": "correct", "corrected": [b.head, a.relation, a.tail]})
    assert c.status_code == 200
    ov = c.json()["overlay"]
    assert any(x["via"] == "correction" for x in ov["added"])
    u = client.post(f"{API}/sessions/{sid}/undo").json()
    assert u["counts"]["correct"] == 0 and u["counts"]["reject"] == 1
    csv_txt = client.get(f"{API}/sessions/{sid}/export", params={"format": "csv"}).text
    assert csv_txt.splitlines()[0].startswith("dataset_version,head,relation,tail,decision")
    js = client.get(f"{API}/sessions/{sid}/export").json()
    assert js["history"] and js["dataset_version"] == st.version
    z = client.post(f"{API}/sessions/{sid}/reset").json()
    assert sum(z["counts"].values()) == 0
    # dataset untouched
    assert get_store("WD-singer").manifest["output_files"]["graph.npz"]["sha256"] == sha256(config.dataset_dir("WD-singer") / "graph.npz")


# ---------------------------------------------------------------- adaptation (A11, A12)
def test_adaptation_unavailable_outside_codex_m():
    s = client.post(f"{API}/sessions", json={"dataset": "WD-singer"}).json()
    r = client.post(f"{API}/sessions/{s['id']}/adapt", json={"probes": []}).json()
    assert r["state"] == "unavailable"


@pytest.mark.skipif(not adaptation.availability()["available"], reason="CoDEx-M checkpoint not available")
def test_adaptation_codex_m_signed_update_moves_scores_and_marks_stale():
    st = get_store("CoDEx-M")
    df = st.candidates
    top = df[(df["arm"] == "V1_matched") & df["in_topB"]].sort_values("topB_rank")
    trip = [list(x) for x in zip(top["head"], top["relation"], top["tail"])]
    s = client.post(f"{API}/sessions", json={"dataset": "CoDEx-M"}).json()
    sid = s["id"]
    for t in trip[:3]:
        client.post(f"{API}/sessions/{sid}/decisions", json={"triple": t, "decision": "accept"})
    for t in trip[3:6]:
        client.post(f"{API}/sessions/{sid}/decisions", json={"triple": t, "decision": "reject"})
    probes = trip[6:60]
    j = client.post(f"{API}/sessions/{sid}/adapt", json={"probes": probes}).json()
    done = wait_job(j["id"])
    assert done["state"] == "succeeded", done
    res = done["result"]
    assert res["label"] == "LIVE_LOCAL_UPDATE" and res["update"]["status"] == "UPDATED"
    assert res["config"]["signed_mode"] == "signed_norm" and res["config"]["steps"] == 50
    acc = [x["delta"] for x in res["reviewed"] if x["label"] == "accept"]
    rej = [x["delta"] for x in res["reviewed"] if x["label"] == "reject"]
    assert sum(acc) / len(acc) > 0 > sum(rej) / len(rej)
    assert res["probes"]["n"] == len(probes) and res["probes"]["frozen"] is True
    assert res["dev_evaluation"]["ap_before"] is not None and res["dev_evaluation"]["ap_after"] is not None
    # parameters really changed, and an independent numpy scorer agrees with the model's scorer
    assert res["parameters_sha256"]["changed"] is True
    assert res["independent_rescoring"]["agrees"] is True and res["independent_rescoring"]["n"] == 6
    # reviewed triples are never probes
    assert not ({tuple(x["triple"]) for x in res["probes"]["rows"]} & {tuple(t) for t in trip[:6]})
    assert client.get(f"{API}/sessions/{sid}").json()["adaptation"]["stale"] is False
    client.post(f"{API}/sessions/{sid}/decisions", json={"triple": trip[7], "decision": "accept"})
    assert client.get(f"{API}/sessions/{sid}").json()["adaptation"]["stale"] is True


# ---------------------------------------------------------------- evaluation (A13)
def test_evaluation_summary_recomputed_and_missing_not_zero():
    r = client.get(f"{API}/evaluation/summary").json()
    rows = r["rows"]
    assert len(rows) == 40
    for x in rows:
        if x["status"] == "PRESENT":
            assert x["hits_at_B_recorded"] == x["hits_at_B_recomputed"], x
    cl = [x for x in rows if x["dataset"] == "CoDEx-L" and x["arm"] == "S7_adaptive"][0]
    assert cl["status"] != "PRESENT" and cl["hits_at_B_recorded"] is None
    csv_txt = client.get(f"{API}/evaluation/summary.csv").text
    assert "MISSING" in csv_txt
    fb = {x["dataset"]: x for x in r["feedback_track"]}
    assert fb["CoDEx-L"]["status"] == "MISSING"


def test_semantic_live_reports_unavailable_without_fallback(monkeypatch):
    monkeypatch.setattr(semantic, "ollama_status", lambda timeout=2.0: {"available": False, "model_present": False, "reason": "test"})
    j = client.post(f"{API}/datasets/WD-singer/semantic/run", json={"triples": [["a", "b", "c"]], "gate": "none"}).json()
    done = wait_job(j["id"])
    assert done["state"] == "unavailable"
    assert done["result"]["results"] == []


def test_semantic_live_labels_a_non_recorded_model(monkeypatch):
    """A model other than the recorded mistral:latest is allowed only explicitly and is labelled on every verdict
    (unit test of the labelling with a stubbed generator; no verdict from this stub reaches the UI)."""
    from backend.app.icde import config as icde_config

    monkeypatch.setattr(icde_config, "OLLAMA_MODEL", "other-model:test")
    monkeypatch.setattr(semantic, "ollama_status", lambda timeout=2.0: {"available": True, "model_present": True, "model": "other-model:test"})

    class _Stub:
        @staticmethod
        def plain_triple_prompt(h, r, t):
            return f"{h} {r} {t}"

        @staticmethod
        def generate(prompt, model, host):
            return {"status": "ok", "parsed": 1, "raw": "1", "latency_s": 0.0}

    monkeypatch.setattr(semantic, "research_import", lambda name: _Stub)
    out = semantic.run_live([{"head": "a", "relation": "b", "tail": "c"}], budget=1)
    res = out["results"][0]
    assert res["model"] == "other-model:test" and res["matches_recorded_model"] is False and res["source"] == "LIVE"


def test_replay_sources_are_the_union_over_arms():
    """RULE_only records only L1_rule; the V1_matched row of the same triple records L0_omnia|L1_rule.
    The triple-level source shown to the user must be the union (regression: it showed L1 only)."""
    r = client.post(f"{API}/datasets/WD-singer/candidates/replay", json={"entities": ["Q230499"], "policy": "head"}).json()
    row = next(x for x in r["rows"] if (x["head"], x["relation"], x["tail"]) == ("Q230499", "P53", "Q5404836"))
    assert row["sources"] == "L0_omnia|L1_rule"
    assert row["arms"]["RULE_only"]["sources"] == "L1_rule"
    assert row["arms"]["V1_matched"]["sources"] == "L0_omnia|L1_rule"



# ---------------------------------------------------------------- A10 session isolation, persistence, unique triples
def test_sessions_are_isolated_persistent_and_keep_one_decision_per_triple(monkeypatch):
    st = get_store("WD-singer")
    df = st.candidates
    a = next(df[(df["arm"] == "V1_matched") & df["in_topB"]].itertuples(index=False))
    tri = [a.head, a.relation, a.tail]
    s1 = client.post(f"{API}/sessions", json={"dataset": "WD-singer"}).json()["id"]
    s2 = client.post(f"{API}/sessions", json={"dataset": "WD-singer"}).json()["id"]
    client.post(f"{API}/sessions/{s1}/decisions", json={"triple": tri, "decision": "accept"})
    r = client.post(f"{API}/sessions/{s1}/decisions", json={"triple": tri, "decision": "reject"}).json()
    assert len(r["decisions"]) == 1 and r["counts"]["reject"] == 1 and r["counts"]["accept"] == 0
    assert sum(client.get(f"{API}/sessions/{s2}").json()["counts"].values()) == 0
    # "refresh": drop the in-memory cache, the session is read back from disk unchanged
    monkeypatch.setattr(sessions, "_CACHE", {})
    again = client.get(f"{API}/sessions/{s1}").json()
    assert [d["triple"] for d in again["decisions"]] == [tri] and again["counts"]["reject"] == 1
    assert client.get(f"{API}/sessions/does-not-exist").status_code == 404
    # a page reload reattaches: the browser sends the stored id and gets the same session back
    back = client.post(f"{API}/sessions", json={"dataset": "WD-singer", "resume": s1}).json()
    assert back["id"] == s1 and back["counts"]["reject"] == 1
    # never across datasets, never for an unknown or malformed id (it becomes a new, empty session)
    other = client.post(f"{API}/sessions", json={"dataset": "CoDEx-S", "resume": s1}).json()
    assert other["id"] != s1 and other["dataset"] == "CoDEx-S" and not other["decisions"]
    for bad in ("0123456789ab", "..\\..\\x", "../x"):
        fresh = client.post(f"{API}/sessions", json={"dataset": "WD-singer", "resume": bad}).json()
        assert fresh["id"] not in (s1, bad) and not fresh["decisions"]
    assert client.get(f"{API}/sessions/..%5C..%5Cx").status_code == 404


# ---------------------------------------------------------------- A11 empty / uncertain-only batches are blocked
def test_learning_is_blocked_without_accept_or_reject():
    st = get_store("CoDEx-M")
    df = st.candidates
    a = next(df[(df["arm"] == "V1_matched") & df["in_topB"]].itertuples(index=False))
    sid = client.post(f"{API}/sessions", json={"dataset": "CoDEx-M"}).json()["id"]
    assert client.post(f"{API}/sessions/{sid}/adapt", json={"probes": []}).status_code == 422
    client.post(f"{API}/sessions/{sid}/decisions", json={"triple": [a.head, a.relation, a.tail], "decision": "uncertain"})
    r = client.post(f"{API}/sessions/{sid}/adapt", json={"probes": []})
    assert r.status_code == 422 and "uncertain" in r.json()["detail"]


# ---------------------------------------------------------------- A13 corrupted artifact / malformed manifest
def test_corrupted_or_malformed_import_is_refused_explicitly(monkeypatch, tmp_path):
    import shutil

    from backend.app.icde import dataset_store

    src = config.import_dir()
    dst = tmp_path / config.IMPORT_VERSION
    (dst / "datasets").mkdir(parents=True)
    shutil.copy2(src / "index.json", dst / "index.json")
    shutil.copytree(src / "datasets" / "WD-singer", dst / "datasets" / "WD-singer")
    monkeypatch.setattr(config, "DATA_ROOT", tmp_path)
    monkeypatch.setattr(dataset_store, "_STORES", {})

    # sanity: the intact copy verifies
    assert client.get(f"{API}/datasets/WD-singer").status_code == 200

    # corrupted artifact
    monkeypatch.setattr(dataset_store, "_STORES", {})
    with open(dst / "datasets" / "WD-singer" / "graph.npz", "ab") as f:
        f.write(b"corrupt")
    r = client.get(f"{API}/datasets/WD-singer")
    assert r.status_code == 409
    d = r.json()["detail"]
    assert d["error"] == "DATASET_INTEGRITY_FAILED" and any("graph.npz" in p for p in d["problems"])
    items = {x["id"]: x for x in client.get(f"{API}/datasets").json()["datasets"]}
    assert items["WD-singer"]["integrity"]["status"] == "FAILED"
    assert items["CoDEx-M"]["integrity"]["status"] == "NOT_IMPORTED"
    ev = [x for x in client.get(f"{API}/evaluation/summary").json()["rows"] if x["dataset"] == "WD-singer"]
    assert len(ev) == 4 and all(x["status"] == "INTEGRITY_FAILED" and x["hits_at_B_recomputed"] is None for x in ev)
    assert client.post(f"{API}/sessions", json={"dataset": "WD-singer"}).status_code == 409

    # malformed manifest
    monkeypatch.setattr(dataset_store, "_STORES", {})
    (dst / "datasets" / "WD-singer" / "manifest.json").write_text("{not json", encoding="utf-8")
    r = client.get(f"{API}/datasets/WD-singer")
    assert r.status_code == 409 and "malformed" in r.json()["detail"]["problems"][0]


# ---------------------------------------------------------------- A16 every dataset, every per-dataset read endpoint
ALL_DATASETS = ["WD-singer", "NELL23K", "FB15K-237-10", "FB15K-237-20", "FB15K-237-50", "FB15K-237", "CoDEx-S", "CoDEx-M", "WN18RR", "CoDEx-L"]


@pytest.mark.parametrize("ds", ALL_DATASETS)
def test_every_dataset_flow_at_capability_level(ds):
    """The flows the UI offers for each of the ten datasets answer without server errors, and stages that cannot run
    say so (regression: CoDEx-L has no TransE model, its dataset page returned 500)."""
    m = client.get(f"{API}/datasets/{ds}")
    assert m.status_code == 200, m.text
    m = m.json()
    assert "structural_status" in m and "semantic_status" in m
    assert client.get(f"{API}/datasets/{ds}/checks").status_code == 200
    sug = client.get(f"{API}/datasets/{ds}/suggestions", params={"limit": 3}).json()["items"]
    assert sug, "no starting entity"
    seed = sug[0]["id"]
    assert client.get(f"{API}/datasets/{ds}/entities", params={"q": seed, "limit": 5}).json()["items"][0]["id"] == seed
    assert client.get(f"{API}/datasets/{ds}/relations").status_code == 200
    assert client.get(f"{API}/datasets/{ds}/rules", params={"limit": 5}).status_code == 200
    nb = client.post(f"{API}/datasets/{ds}/neighborhood", json={"seeds": [seed], "hops": 2}).json()
    assert 1 <= nb["counts"]["displayed_nodes"] <= config.DEFAULT_NODE_CAP
    rep = client.post(f"{API}/datasets/{ds}/candidates/replay", json={"entities": [seed], "policy": "head"}).json()
    assert rep["mode"] == "PREPARED_REPLAY" and rep["rows"], "the suggested seed heads an archived top-B candidate"
    row = rep["rows"][0]
    det = client.get(f"{API}/datasets/{ds}/candidate", params={"h": row["head"], "r": row["relation"], "t": row["tail"]})
    assert det.status_code == 200 and det.json()["evidence"]["observed_in_training_graph"] is False
    sc = client.post(f"{API}/datasets/{ds}/structural/score", json={"triples": [[row["head"], row["relation"], row["tail"]]]}).json()
    assert sc["status"] in ("LOCAL_REPRODUCTION", "UNAVAILABLE")
    if sc["status"] == "UNAVAILABLE":
        assert all(x["status"] == "UNAVAILABLE" for x in sc["scores"])
    ev = client.get(f"{API}/evaluation/{ds}")
    assert ev.status_code == 200
