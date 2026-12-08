"""V3 archive-only presentation service: execution gate, scientific joins, review sessions, integrity.

Run: python -m pytest tests/test_icde_archive.py -q
"""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
from collections import OrderedDict
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.icde_archive import app as appmod, paths, sessions  # noqa: E402
from backend.app.icde_archive.store import triple_key  # noqa: E402

P = "/api/icde/archive/v1"
ALL = ["WD-singer", "NELL23K", "FB15K-237-10", "FB15K-237-20", "FB15K-237-50", "FB15K-237", "CoDEx-S", "CoDEx-M", "WN18RR", "CoDEx-L"]


@pytest.fixture(autouse=True)
def isolated_sessions(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "SESSIONS_DIR", tmp_path / "sessions")
    monkeypatch.setattr(sessions, "_CACHE", OrderedDict())
    yield


@pytest.fixture(scope="module")
def c():
    appmod.reset_archive_for_tests()
    appmod.RATE_PER_MIN = 10 ** 9  # the rate limiter has its own test
    return TestClient(appmod.app)


def H(s):
    """Owner header for a review session (the token is returned once, at creation)."""
    return {"X-Session-Token": s["token"]}


def cand_df(ds: str) -> pd.DataFrame:
    return pd.read_parquet(paths.IMPORT_DIR / "datasets" / ds / "candidates.parquet")


# ------------------------------------------------------------------ 19.1 execution gate
def test_archive_service_never_loads_research_or_model_code():
    """Clean process: exercise every read and review route, then check sys.modules."""
    code = r"""
import sys, json
sys.path.insert(0, %r)
from fastapi.testclient import TestClient
from backend.app.icde_archive.app import app, RESEARCH_MODULES
c = TestClient(app); P = "/api/icde/archive/v1"
assert c.get(P + "/health").json()["mode"] == "archive"
for ds in ("WD-singer", "CoDEx-M", "CoDEx-L"):
    s = c.get(P + f"/datasets/{ds}/suggestions").json()["items"][0]["id"]
    c.post(P + f"/datasets/{ds}/neighborhood", json={"seeds": [s]})
    c.post(P + f"/datasets/{ds}/expansion-preview", json={"node": s})
    pv = c.post(P + f"/datasets/{ds}/expansion-preview", json={"node": s}).json()
    g = pv["groups"][0]
    c.post(P + f"/datasets/{ds}/expansion", json={"node": s, "groups": [{"relation": g["relation"], "direction": g["direction"]}]})
    c.post(P + f"/datasets/{ds}/incidence-counts", json={"nodes": [s]})
    c.post(P + f"/datasets/{ds}/candidate-overlay", json={"entities": [s], "policy": "either"})
    r = c.post(P + f"/datasets/{ds}/candidates", json={"entities": [s], "policy": "either"}).json()
    if r["rows"]:
        x = r["rows"][0]; c.get(P + f"/datasets/{ds}/candidate", params={"h": x["head"], "r": x["relation"], "t": x["tail"]})
    c.get(P + f"/datasets/{ds}/recorded-validation", params={"track": "structural"})
    c.get(P + f"/datasets/{ds}/recorded-validation", params={"track": "semantic"})
se = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
rec = c.get(P + "/adaptation/records").json()["default"]
c.get(P + f"/adaptation/records/{rec}"); c.get(P + f"/adaptation/records/{rec}/probes")
c.get(P + "/evaluation/summary")
bad = sorted(m for m in sys.modules if m.split(".")[0] in ("torch", "pykeen", "ollama", "transformers", "sentence_transformers") or m in RESEARCH_MODULES
             or m.startswith(("backend.app.icde.router", "backend.app.icde.generation", "backend.app.icde.semantic", "backend.app.icde.adaptation", "backend.app.icde.structural", "backend.app.services")))
print(json.dumps(bad))
""" % str(ROOT)
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=600, cwd=str(ROOT))
    assert out.returncode == 0, out.stderr[-3000:]
    assert json.loads(out.stdout.strip().splitlines()[-1]) == []


@pytest.mark.parametrize("path,method", [
    ("/api/icde/archive/v1/datasets/WD-singer/candidates/live", "post"),
    ("/api/icde/archive/v1/datasets/WD-singer/structural/score", "post"),
    ("/api/icde/archive/v1/datasets/WD-singer/structural/reproduce", "post"),
    ("/api/icde/archive/v1/datasets/WD-singer/semantic/run", "post"),
    ("/api/icde/archive/v1/ollama/status", "get"),
    ("/api/icde/archive/v1/sessions/0123456789abcdef/adapt", "post"),
    ("/api/icde/archive/v1/sessions/0123456789abcdef/adaptation/reset", "post"),
    ("/api/icde/archive/v1/jobs/x", "get"),
    ("/api/icde/v1/datasets/WD-singer/candidates/live", "post"),
    ("/api/icde/v1/health", "get"),
    ("/api/pipeline/run", "post"),
    ("/api/health", "get"),
])
def test_compute_and_legacy_routes_are_refused(c, path, method):
    r = getattr(c, method)(path, **({"json": {}} if method == "post" else {}))
    assert r.status_code == 410
    assert r.json()["error"] == "NOT_AVAILABLE_IN_ARCHIVE_MODE"


def test_write_methods_refused(c):
    assert c.put(P + "/datasets").status_code == 405
    assert c.delete(P + "/sessions/0123456789abcdef").status_code == 405


def test_health_reports_archive_mode_and_integrity(c):
    h = c.get(P + "/health").json()
    assert h["mode"] == "archive" and h["compute"] == "disabled" and h["status"] == "OK" and not h["problems"]
    assert h["datasets"] == 10 and h["source_kind"] == "HPC_ARCHIVE"


# ------------------------------------------------------------------ A02 catalog
def test_catalog_lists_ten_datasets_with_honest_availability(c):
    d = {x["id"]: x for x in c.get(P + "/datasets").json()["datasets"]}
    assert sorted(d) == sorted(ALL)
    assert all(x["availability"]["integrity"]["status"] == "VERIFIED" for x in d.values())
    cl = d["CoDEx-L"]
    assert cl["availability"]["structural"]["state"] == "missing" and cl["availability"]["semantic"]["state"] == "missing"
    assert len(cl["missing_artifacts"]) == 8
    assert d["CoDEx-M"]["adaptation_records"] > 0 and d["WD-singer"]["adaptation_records"] == 0


# ------------------------------------------------------------------ A05/A06 scope retrieval == independent filter
@pytest.mark.parametrize("ds,policy,population", [("WD-singer", "head", "global_topB"), ("WD-singer", "either", "global_topB"), ("CoDEx-S", "both", "stored_pool"), ("NELL23K", "either", "stored_pool")])
def test_scope_query_equals_independent_filter(c, ds, policy, population):
    df = cand_df(ds)
    cmp = df[df["arm"].isin(["A0_cluster", "V1_matched"])]
    ents = sorted(set(cmp.loc[cmp["in_topB"], "head"].head(6)) | set(cmp.loc[cmp["in_topB"], "tail"].head(3)))
    es = set(ents)
    hm, tm = cmp["head"].isin(es), cmp["tail"].isin(es)
    m = hm if policy == "head" else (hm & tm) if policy == "both" else (hm | tm)
    sel = cmp[m]
    keys = set(zip(sel["head"], sel["relation"], sel["tail"]))
    if population == "global_topB":
        keys = set(zip(*[sel.loc[sel["in_topB"], k] for k in ("head", "relation", "tail")]))
    got, off = [], 0
    while True:
        r = c.post(P + f"/datasets/{ds}/candidates", json={"entities": ents, "policy": policy, "population": population, "offset": off, "limit": 200}).json()
        got += r["rows"]
        if r["next_offset"] is None:
            break
        off = r["next_offset"]
    gk = [(x["head"], x["relation"], x["tail"]) for x in got]
    assert len(gk) == len(set(gk)) == r["total"]
    assert set(gk) == keys
    # membership from the full archived top-B lists, global ranks preserved
    top = {a: {(h, rr, t): int(k) for h, rr, t, k in zip(*[cmp.loc[(cmp["arm"] == a) & cmp["in_topB"], col] for col in ("head", "relation", "tail", "topB_rank")])} for a in ("A0_cluster", "V1_matched")}
    for x in got:
        k = (x["head"], x["relation"], x["tail"])
        a, v = k in top["A0_cluster"], k in top["V1_matched"]
        assert x["membership"] == ("both" if a and v else "omnia" if a else "omniaPlus" if v else "outside_topB")
        if v:
            assert x["arms"]["V1"]["topB_rank"] == top["V1_matched"][k]
        if a:
            assert x["arms"]["A0"]["topB_rank"] == top["A0_cluster"][k]
    assert sum(r["counts"].values()) == r["total"]


def test_scope_echo_and_relation_filter(c):
    df = cand_df("WD-singer")
    v1 = df[(df["arm"] == "V1_matched") & df["in_topB"]]
    h = v1.iloc[0]["head"]
    rel = v1.iloc[0]["relation"]
    r = c.post(P + "/datasets/WD-singer/candidates", json={"entities": [h], "policy": "head", "relations": [rel]}).json()
    assert r["scope"] == {"entities": [h], "policy": "head", "relations": [rel], "population": "global_topB"}
    assert r["rows"] and all(x["relation"] == rel for x in r["rows"])
    assert c.post(P + "/datasets/WD-singer/candidates", json={"entities": [], "policy": "head"}).status_code == 422


# ------------------------------------------------------------------ A08 structural / A09 semantic joins
def test_structural_join_is_exact_and_never_claims_a_keep_decision(c):
    """Historical S7 never invents a keep flag; diverse_regions records keep when d < τ.

    The archive may serve the diverse_regions structural layer for keys that also appear in S7.
    Exactness is checked against the layer that is actually returned (`source`).
    """
    archive = appmod.archive()
    df = cand_df("NELL23K")
    s7 = df[(df["arm"] == "S7_adaptive") & df["transe_l2"].notna()]
    diverse = archive._diverse.get("NELL23K") or {}
    sequential = archive._sequential.get("NELL23K") or {}

    # Historical S7-only key: distance exact, keep decision never claimed.
    hist = next(
        (
            (h, r, t, float(d))
            for h, r, t, d in zip(s7["head"], s7["relation"], s7["tail"], s7["transe_l2"])
            if triple_key(h, r, t) not in diverse and triple_key(h, r, t) not in sequential
        ),
        None,
    )
    assert hist, "expected at least one NELL23K S7 distance outside the diverse/sequential layers"
    h, r, t, dist = hist
    d = c.get(P + "/datasets/NELL23K/candidate", params={"h": h, "r": r, "t": t}).json()
    assert d["structural"]["state"] == "recorded"
    assert d["structural"]["source"] == "historical_s7"
    assert abs(d["structural"]["transe_l2"] - dist) < 1e-12
    assert d["structural"]["keep_decision"] is None and d["structural"]["keep_decision_recorded"] is False

    # Diverse-regions key: keep decision is recorded and matches the paper rule d < τ.
    div_key, div_row = next(iter(diverse.items()))
    dh, dr, dt = json.loads(div_key)
    dd = c.get(P + "/datasets/NELL23K/candidate", params={"h": dh, "r": dr, "t": dt}).json()
    assert dd["structural"]["state"] == "recorded"
    assert dd["structural"]["source"] == "diverse_regions"
    assert abs(dd["structural"]["transe_l2"] - float(div_row["transe_l2"])) < 1e-12
    assert abs(dd["structural"]["threshold"] - float(div_row["tau"])) < 1e-12
    assert dd["structural"]["keep_decision_recorded"] is True
    assert dd["structural"]["filtering_decision"] == div_row["decision"]
    expected_keep = "keep" if div_row["decision"] == "retained" else "remove" if div_row["decision"] == "filtered_out" else None
    assert dd["structural"]["keep_decision"] == expected_keep
    assert dd["structural"]["distance_below_threshold"] == (float(div_row["transe_l2"]) < float(div_row["tau"]))

    # A0 key with no S7 / diverse / sequential / supplementary distance stays not_recorded
    # (V1 top-200 is often filled by the supplementary layer).
    other = df[df["arm"] == "A0_cluster"]
    s7_keys = {triple_key(h, r, t) for h, r, t in zip(s7["head"], s7["relation"], s7["tail"])}
    supp = archive._supp_structural.get("NELL23K") or {}
    k2 = next(
        k
        for k in (triple_key(h, r, t) for h, r, t in zip(other["head"], other["relation"], other["tail"]))
        if k not in s7_keys and k not in diverse and k not in sequential and k not in supp
    )
    h2, r2, t2 = json.loads(k2)
    d2 = c.get(P + "/datasets/NELL23K/candidate", params={"h": h2, "r": r2, "t": t2}).json()
    assert d2["structural"]["state"] == "not_recorded"
    x = c.post(P + "/datasets/CoDEx-L/candidates", json={"entities": [cand_df("CoDEx-L").iloc[0]["head"]], "policy": "head"}).json()["rows"][0]
    assert x["structural"]["state"] == "missing" and x["semantic"]["state"] == "missing"


def test_semantic_join_exact_and_wn18rr_identifiers_kept_verbatim(c):
    """WD-singer serves the embedding-RAG layer exactly; WN18RR keeps historical opaque-id records."""
    rag_path = paths.ARCHIVE_DIR / "embedding_rag_demo" / "WD-singer" / "semantic_by_key.json"
    rag = json.loads(rag_path.read_text(encoding="utf-8"))
    key, rec = next(iter(rag.items()))
    h, r, t = json.loads(key)
    d = c.get(P + "/datasets/WD-singer/candidate", params={"h": h, "r": r, "t": t}).json()
    assert d["semantic"]["source"] == "embedding_rag"
    assert d["semantic"]["state"] == "recorded"
    assert d["semantic"]["verdict"] == rec["verdict"]
    assert d["semantic"]["raw"] == rec.get("answer")
    assert d["semantic"]["prompt"] == (rec.get("prompt") or "")
    assert d["semantic"]["retrieved_context_recorded"] is True
    assert d["semantic"]["retrieved_triples"] == (rec.get("retrieved_triples") or [])

    # Historical llm_records.json is superseded for datasets covered by embedding-RAG: a historical-only
    # key must not silently fall back to the opaque-id layer.
    hist = json.loads((paths.IMPORT_DIR / "datasets" / "WD-singer" / "llm_records.json").read_text(encoding="utf-8"))
    hist_only = next(x for x in hist if triple_key(x["head"], x["relation"], x["tail"]) not in rag)
    d_hist = c.get(
        P + "/datasets/WD-singer/candidate",
        params={"h": hist_only["head"], "r": hist_only["relation"], "t": hist_only["tail"]},
    ).json()
    assert d_hist["semantic"]["state"] == "not_recorded"

    w = json.loads((paths.IMPORT_DIR / "datasets" / "WN18RR" / "llm_records.json").read_text(encoding="utf-8"))[0]
    dw = c.get(P + "/datasets/WN18RR/candidate", params={"h": w["head"], "r": w["relation"], "t": w["tail"]}).json()
    assert dw["semantic"]["identifier_mismatch"] is True and dw["head"] == w["head"] and dw["semantic"]["prompt"] == w["prompt"]
    assert dw["semantic"]["prompt_triple"] != [w["head"], w["relation"], w["tail"]]


def test_evidence_paths_are_observed_and_rule_is_recorded(c):
    df = cand_df("WD-singer")
    row = df[(df["arm"] == "V1_matched") & df["in_topB"] & df["rule_id"].fillna("").str.len().gt(0)].sort_values("topB_rank").iloc[0]
    d = c.get(P + "/datasets/WD-singer/candidate", params={"h": row["head"], "r": row["relation"], "t": row["tail"]}).json()
    assert d["observed_in_training_graph"] is False
    assert d["rule"]["id"] == row["rule_id"] and abs(d["rule"]["confidence"] - float(row["rule_confidence"])) < 1e-12
    paths_ = d["rule_evidence"]["observed_paths"]["paths"]
    assert paths_
    flat = [e for p in paths_ for e in p["edges"]] + [e for w in d["cluster_evidence"]["witnesses"] for e in w["edges"]]
    obs = c.post(P + "/datasets/WD-singer/triples/verify", json={"triples": flat}).json()["observed"]
    assert all(obs)


# ------------------------------------------------------------------ A10 review sessions
def _row(c, ds="WD-singer", i=0):
    df = cand_df(ds)
    v1 = df[(df["arm"] == "V1_matched") & df["in_topB"]].sort_values("topB_rank")
    x = v1.iloc[i]
    return [x["head"], x["relation"], x["tail"]]


def test_session_rules(c):
    s = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
    sid, rev, h = s["id"], s["revision"], H(s)
    t1, t2, t3 = _row(c, i=0), _row(c, i=1), _row(c, i=2)
    r = c.post(P + f"/sessions/{sid}/decisions", json={"triple": t1, "decision": "accept", "expected_revision": rev}, headers=h).json()
    r = c.post(P + f"/sessions/{sid}/decisions", json={"triple": t1, "decision": "accept", "expected_revision": r["revision"]}, headers=h).json()
    assert r["overlay"]["counts"]["unique_added"] == 1 and r["counts"]["accept"] == 1  # one decision per triple
    assert c.post(P + f"/sessions/{sid}/decisions", json={"triple": t2, "decision": "reject", "expected_revision": 0}, headers=h).status_code == 409  # stale revision
    r = c.post(P + f"/sessions/{sid}/decisions", json={"triple": t2, "decision": "reject", "expected_revision": r["revision"]}, headers=h).json()
    assert [x["triple"] for x in r["overlay"]["rejected"]] == [t2] and t2 not in [x["triple"] for x in r["overlay"]["added"]]
    # correction to an accepted triple is counted once
    r = c.post(P + f"/sessions/{sid}/decisions", json={"triple": t3, "decision": "correct", "corrected": t1, "expected_revision": r["revision"]}, headers=h).json()
    assert r["overlay"]["counts"]["unique_added"] == 1 and any("counted once" in w for w in r["warnings"])
    # invalid: unknown ids, identity correction, observed training triple
    st = appmod.archive().store("WD-singer")
    obs = [st.entities[int(st.h[0])], st.relations[int(st.r[0])], st.entities[int(st.t[0])]]
    for body in ({"triple": ["nope", t1[1], t1[2]], "decision": "accept"}, {"triple": t1, "decision": "correct", "corrected": t1}, {"triple": obs, "decision": "reject"}, {"triple": t1, "decision": "learn"}):
        assert c.post(P + f"/sessions/{sid}/decisions", json={**body, "expected_revision": r["revision"]}, headers=h).status_code == 422
    # undo restores the previous state; reset clears; export escapes formulas
    u = c.post(P + f"/sessions/{sid}/undo", json={"expected_revision": r["revision"]}, headers=h).json()
    assert u["counts"]["correct"] == 0 and len(u["decisions"]) == 2
    n = c.post(P + f"/sessions/{sid}/decisions", json={"triple": t3, "decision": "uncertain", "note": "=HYPERLINK(\"x\")", "expected_revision": u["revision"]}, headers=h).json()
    csv_txt = c.get(P + f"/sessions/{sid}/export", params={"format": "csv"}, headers=h).text
    assert "'=HYPERLINK" in csv_txt and n["dataset_version"] in csv_txt
    z = c.post(P + f"/sessions/{sid}/reset", json={"expected_revision": n["revision"]}, headers=h).json()
    assert z["decisions"] == [] and z["can_undo"]


def test_sessions_isolated_resumable_and_scoped(c):
    a = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
    b = c.post(P + "/sessions", json={"dataset": "WD-singer"}).json()
    assert a["id"] != b["id"]
    c.post(P + f"/sessions/{a['id']}/decisions", json={"triple": _row(c), "decision": "accept", "expected_revision": 0}, headers=H(a))
    assert c.get(P + f"/sessions/{b['id']}", headers=H(b)).json()["decisions"] == []
    sessions._CACHE.clear()  # reload from disk
    back = c.post(P + "/sessions", json={"dataset": "WD-singer", "resume": a["id"], "resume_token": a["token"]}).json()
    assert back["id"] == a["id"] and len(back["decisions"]) == 1 and back["resumed"] is True and back["token"] is None
    other = c.post(P + "/sessions", json={"dataset": "CoDEx-S", "resume": a["id"], "resume_token": a["token"]}).json()
    assert other["id"] != a["id"] and other["decisions"] == []
    for bad in ("..\\..\\x", "../x", "0123"):
        assert c.post(P + "/sessions", json={"dataset": "WD-singer", "resume": bad, "resume_token": a["token"]}).json()["decisions"] == []
    assert c.get(P + "/sessions/..%5C..%5Cx", headers=H(a)).status_code == 404


# ------------------------------------------------------------------ A11 recorded adaptation
def test_recorded_adaptation_is_immutable_and_candidate_level(c):
    rec_path = paths.ARCHIVE_DIR / "adaptation" / "records.json"
    before = hashlib.sha256(rec_path.read_bytes()).hexdigest()
    lst = c.get(P + "/adaptation/records").json()
    ids = {r["id"]: r for r in lst["records"]}
    assert lst["default"] in ids and len(ids) >= 30
    r = c.get(P + f"/adaptation/records/{lst['default']}").json()
    assert r["level"] == "candidate" and r["eval"]["ap_check"] is True and r["review_probe_overlap"] == 0
    assert len(r["review_batch"]) == r["budget"]
    pr = c.get(P + f"/adaptation/records/{lst['default']}/probes", params={"sort": "abs_delta", "limit": 5}).json()
    assert pr["total"] == r["eval"]["n"] and len(pr["rows"]) == 5
    assert abs(pr["rows"][0]["delta"]) >= abs(pr["rows"][-1]["delta"])
    agg = next(x for x in lst["records"] if x["level"] == "aggregate")
    assert c.get(P + f"/adaptation/records/{agg['id']}/probes").status_code == 404
    neg = [x for x in lst["records"] if (x["delta_ap_pp"] or 0) < 0]
    assert neg, "declines must be present, not filtered out"
    s = c.post(P + "/sessions", json={"dataset": "CoDEx-M"}).json()
    c.post(P + f"/sessions/{s['id']}/decisions", json={"triple": _row(c, "CoDEx-M"), "decision": "accept", "expected_revision": 0}, headers=H(s))
    assert hashlib.sha256(rec_path.read_bytes()).hexdigest() == before
    assert c.get(P + f"/adaptation/records/{lst['default']}").json()["eval"] == r["eval"]


# ------------------------------------------------------------------ A12 evaluation
def test_evaluation_strict_pairs_zero_and_missing(c):
    e = c.get(P + "/evaluation/summary").json()
    pairs = {p["dataset"]: p for p in e["pairs"]}
    assert len(pairs) == 10 and all(p["status"] == "matched" for p in pairs.values())
    assert pairs["FB15K-237"]["V1_hits"] == 0 and pairs["FB15K-237"]["delta_hits"] == -7  # a recorded zero
    assert pairs["WD-singer"]["A0_hits"] == 7 and pairs["WD-singer"]["V1_hits"] == 41
    declined = sorted(d for d, p in pairs.items() if p["delta_hits"] < 0)
    assert declined == ["FB15K-237", "FB15K-237-50", "NELL23K"]
    assert e["arms"]["CoDEx-L"].get("S7_adaptive", {"status": "MISSING"})["status"] != "PRESENT"
    assert e["s7_tracks"]["CoDEx-L"]["state"] == "missing"
    csv_txt = c.get(P + "/evaluation/summary.csv", params={"regime": "sparse"}).text
    assert csv_txt.count("\n") == 1 + sum(1 for p in pairs.values() if p["regime"] == "sparse")


# ------------------------------------------------------------------ A13 integrity
def test_changed_archive_file_is_reported(tmp_path, monkeypatch):
    dst = tmp_path / "archive"
    shutil.copytree(paths.ARCHIVE_DIR, dst)
    (dst / "GUIDED_CASES.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(paths, "ARCHIVE_DIR", dst)
    appmod.reset_archive_for_tests()
    try:
        h = TestClient(appmod.app).get(P + "/health").json()
        assert h["status"] == "INTEGRITY_FAILED" and any("GUIDED_CASES.json" in p for p in h["problems"])
    finally:
        appmod.reset_archive_for_tests()


def test_malformed_manifest_is_unavailable_not_served(tmp_path, monkeypatch):
    dst = tmp_path / "archive"
    dst.mkdir()
    (dst / "archive_manifest.json").write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(paths, "ARCHIVE_DIR", dst)
    appmod.reset_archive_for_tests()
    try:
        cl = TestClient(appmod.app)
        assert cl.get(P + "/health").json()["status"] == "ARCHIVE_UNAVAILABLE"
        assert cl.get(P + "/datasets").status_code == 503
    finally:
        appmod.reset_archive_for_tests()


def test_corrupted_import_file_gives_409(tmp_path, monkeypatch):
    imp = tmp_path / "import"
    shutil.copytree(paths.IMPORT_DIR / "datasets" / "WD-singer", imp / "datasets" / "WD-singer")
    f = imp / "datasets" / "WD-singer" / "candidates.parquet"
    b = bytearray(f.read_bytes())
    b[len(b) // 2] ^= 0xFF
    f.write_bytes(bytes(b))
    monkeypatch.setattr(paths, "IMPORT_DIR", imp)
    appmod.reset_archive_for_tests()
    try:
        r = TestClient(appmod.app).get(P + "/datasets/WD-singer")
        assert r.status_code == 409 and r.json()["detail"]["error"] == "DATASET_INTEGRITY_FAILED"
    finally:
        appmod.reset_archive_for_tests()


# ------------------------------------------------------------------ A16 every dataset at capability level
@pytest.mark.parametrize("ds", ALL)
def test_every_dataset_reads_at_capability_level(c, ds):
    s = c.get(P + f"/datasets/{ds}/suggestions").json()["items"]
    assert s
    nb = c.post(P + f"/datasets/{ds}/neighborhood", json={"seeds": [s[0]["id"]]}).json()
    assert nb["nodes"] and nb["counts"]["displayed_nodes"] <= 60 and nb["counts"]["displayed_edges"] <= 120
    r = c.post(P + f"/datasets/{ds}/candidates", json={"entities": [s[0]["id"]], "policy": "either"}).json()
    assert r["total"] >= 1
    x = r["rows"][0]
    d = c.get(P + f"/datasets/{ds}/candidate", params={"h": x["head"], "r": x["relation"], "t": x["tail"]}).json()
    assert d["key"] == triple_key(x["head"], x["relation"], x["tail"])
    det = c.get(P + f"/datasets/{ds}").json()
    for track in ("structural", "semantic"):
        t = c.get(P + f"/datasets/{ds}/recorded-validation", params={"track": track}).json()
        assert (t["state"] == "recorded") == (det["section"][track]["state"] == "recorded")


# ------------------------------------------------------------------ exploration: filters + overview
def test_candidate_server_filters_and_echo(c):
    s = c.get(P + "/datasets/WD-singer/suggestions").json()["items"][0]["id"]
    base = c.post(P + "/datasets/WD-singer/candidates", json={"entities": [s], "policy": "either", "limit": 200}).json()
    assert "filters" in base and base["scope_total_unfiltered"] == base["total"]
    both = c.post(
        P + "/datasets/WD-singer/candidates",
        json={"entities": [s], "policy": "either", "membership": "both", "limit": 200},
    ).json()
    assert both["filters"]["membership"] == "both"
    assert both["total"] <= base["total"]
    assert all(x["membership"] == "both" for x in both["rows"])
    # has_llm follows semantic_for (embedding-RAG for WD-singer): every returned row must carry a served verdict.
    llm = c.post(
        P + "/datasets/WD-singer/candidates",
        json={"entities": [s], "policy": "either", "has_llm": True, "limit": 200},
    ).json()
    assert llm["filters"]["has_llm"] is True
    assert llm["total"] <= base["total"]
    assert llm["rows"]
    assert all(x["semantic"]["state"] in ("recorded", "failed") for x in llm["rows"])
    assert all(x["semantic"].get("verdict") in ("plausible", "implausible", "insufficient", "uncertain") for x in llm["rows"] if x["semantic"]["state"] == "recorded")
    # Diverse cohort uses the same semantic partition for list filters and inspector payloads.
    diverse = c.post(
        P + "/datasets/WD-singer/candidates",
        json={"entities": [s], "policy": "either", "population": "diverse_regions_v1", "has_llm": True, "limit": 50},
    ).json()
    assert diverse["population"] == "diverse_regions_v1"
    assert diverse["filters"]["has_llm"] is True
    assert all(x["semantic"]["state"] in ("recorded", "failed") for x in diverse["rows"])
    qhit = c.post(
        P + "/datasets/WD-singer/candidates",
        json={"entities": [s], "policy": "either", "q": s[: min(6, len(s))], "limit": 50},
    ).json()
    assert qhit["filters"]["q"]
    assert qhit["total"] <= base["total"]
    assert c.post(
        P + "/datasets/WD-singer/candidates",
        json={"entities": [s], "membership": "nope"},
    ).status_code == 422


def test_overview_is_hub_sampled_and_capped(c):
    o = c.post(P + "/datasets/CoDEx-M/overview", json={"hub_count": 20, "node_cap": 40, "edge_cap": 80}).json()
    assert o["mode"] == "overview"
    assert 1 <= len(o["hubs"]) <= 20
    assert o["counts"]["displayed_nodes"] <= 40
    assert o["counts"]["displayed_edges"] <= 80
    assert o["n_entities"] > len(o["hubs"])
    assert "full training graph is not loaded" in o["note"]
    degs = [h["degree"] for h in o["hubs"]]
    assert degs == sorted(degs, reverse=True)


def test_adaptation_records_respect_dataset_query(c):
    m = c.get(P + "/adaptation/records", params={"dataset": "CoDEx-M"}).json()
    assert m["records"] and all(r["dataset"] == "CoDEx-M" for r in m["records"])
    w = c.get(P + "/adaptation/records", params={"dataset": "WD-singer"}).json()
    assert w["records"] == []
