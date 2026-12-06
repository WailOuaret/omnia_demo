"""Completion summary accounting (U13, U14, U16, U12 archive immutability).

Exact OMNIA / OMNIA+ / session sets for one frozen region and population, read from the complete imported
archive (never a page or the drawn overlay). Run: python -m pytest tests/test_icde_comparison_summary.py -q
"""
from __future__ import annotations

import copy
import hashlib
import json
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
DS = "WD-singer"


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


def H(s):
    return {"X-Session-Token": s["token"]}


def case_head() -> str:
    cases = json.loads((paths.ARCHIVE_DIR / "GUIDED_CASES.json").read_text(encoding="utf-8"))["cases"][DS]
    return next(x for x in cases if x["kind"] == "generation+rule+llm")["triple"][0]


def region(c, n: int = 25):
    """A real multi-entity region: the case head plus its drawn observed neighbourhood."""
    nb = c.post(P + f"/datasets/{DS}/neighborhood", json={"seeds": [case_head()], "hops": 1, "node_cap": n}).json()
    return sorted({x["id"] for x in nb["nodes"]})


def rich_region(c):
    """The archive's suggested starting points: a region holding many top-ranked rows (for paging)."""
    return sorted({x["id"] for x in c.get(P + f"/datasets/{DS}/suggestions", params={"limit": 30}).json()["items"]})


def summary(c, ents, **kw):
    body = {"entities": ents, "policy": kw.pop("policy", "either"), "population": kw.pop("population", "global_topB"), **kw}
    headers = body.pop("headers", None)
    r = c.post(P + f"/datasets/{DS}/comparison-summary", json=body, headers=headers or {})
    return r


def direct_sets(ents, policy, population):
    """Independent recomputation from the imported parquet (no service code)."""
    df = pd.read_parquet(paths.IMPORT_DIR / "datasets" / DS / "candidates.parquet")
    es = set(ents)
    hm, tm = df["head"].isin(es), df["tail"].isin(es)
    m = hm if policy == "head" else (hm & tm) if policy == "both" else (hm | tm)
    df = df[m]
    out = {}
    for arm in ("A0_cluster", "V1_matched"):
        x = df[df["arm"] == arm]
        if population == "global_topB":
            x = x[x["in_topB"]]
        out[arm] = {triple_key(h, r, t) for h, r, t in zip(x["head"], x["relation"], x["tail"])}
    return out["A0_cluster"], out["V1_matched"]


@pytest.mark.parametrize("policy,population", [("either", "global_topB"), ("head", "global_topB"), ("either", "stored_pool")])
def test_sets_are_exact_and_reconcile(c, policy, population):
    ents = region(c)
    s = summary(c, ents, policy=policy, population=population).json()
    A, B = direct_sets(ents, policy, population)
    assert s["counts_exact"] is True and s["population_available"] == {"A0": True, "V1": True}
    assert s["methods"]["A0"]["total"] == len(A) and s["methods"]["V1"]["total"] == len(B)
    assert s["sets"] == {"both": len(A & B), "omnia_only": len(A - B), "omnia_plus_only": len(B - A), "union": len(A | B)}
    st = s["sets"]
    assert s["methods"]["A0"]["total"] == st["both"] + st["omnia_only"]
    assert s["methods"]["V1"]["total"] == st["both"] + st["omnia_plus_only"]
    assert st["union"] == st["both"] + st["omnia_only"] + st["omnia_plus_only"]
    if population == "global_topB":
        # the candidate list endpoint reports the same scope membership (one source of truth)
        cl = c.post(P + f"/datasets/{DS}/candidates", json={"entities": ents, "policy": policy, "population": population, "limit": 1}).json()
        assert cl["counts"]["both"] == st["both"] and cl["counts"]["omnia_only"] == st["omnia_only"] and cl["counts"]["omnia_plus_only"] == st["omnia_plus_only"]
    assert len(s["fingerprint"]) == 24


def test_population_switch_changes_fingerprint_and_counts(c):
    ents = region(c)
    top = summary(c, ents).json()
    pool = summary(c, ents, population="stored_pool").json()
    assert top["fingerprint"] != pool["fingerprint"]
    assert pool["methods"]["V1"]["total"] >= top["methods"]["V1"]["total"]
    assert "restricted to this region" in top["population_text"]


def test_rows_page_through_the_whole_set_without_duplicates(c):
    ents = rich_region(c)
    s = summary(c, ents).json()
    want = s["sets"]["omnia_plus_only"]
    assert want > 5, "region should have several OMNIA+-only rows"
    seen, off = [], 0
    while True:
        r = summary(c, ents, tab="omnia_plus_only", offset=off, limit=5).json()["rows"]
        assert r["total"] == want
        seen += [x["key"] for x in r["items"]]
        assert all(x["membership"] == "omniaPlus" and x["ranks"]["V1"] is not None for x in r["items"])
        if r["next_offset"] is None:
            break
        off = r["next_offset"]
    assert len(seen) == want == len(set(seen))
    again = [x["key"] for x in summary(c, ents, tab="omnia_plus_only", offset=0, limit=100).json()["rows"]["items"]]
    assert again[: len(seen)] == seen[: len(again)]  # stable order
    hit = summary(c, ents, tab="omnia_plus_only", q=seen[0].split('"')[1].lower(), limit=100).json()["rows"]
    assert hit["total"] >= 1 and all(seen[0].split('"')[1].lower() in json.dumps(x).lower() for x in hit["items"])


def test_genuine_zero_is_zero_not_null(c):
    # an observed entity with no archived candidate in its head/tail position
    df = pd.read_parquet(paths.IMPORT_DIR / "datasets" / DS / "candidates.parquet")
    used = set(df["head"]) | set(df["tail"])
    ents = c.get(P + f"/datasets/{DS}/entities", params={"q": "Q", "limit": 50}).json()["items"]
    lonely = next(e["id"] for e in ents if e["id"] not in used)
    s = summary(c, [lonely]).json()
    assert s["sets"] == {"both": 0, "omnia_only": 0, "omnia_plus_only": 0, "union": 0}
    assert s["methods"]["A0"]["total"] == 0 and s["population_available"]["A0"] is True


def test_missing_arm_population_is_null_with_reason(c):
    a = appmod.archive()
    saved = copy.deepcopy(a.sections[DS]["generation"])
    try:
        a.sections[DS]["generation"]["A0_cluster"]["status"] = "MISSING"
        s = summary(c, region(c)).json()
        assert s["population_available"] == {"A0": False, "V1": True}
        assert s["methods"]["A0"]["total"] is None and s["methods"]["V1"]["total"] is not None
        assert s["sets"] == {"both": None, "omnia_only": None, "omnia_plus_only": None, "union": None}
        assert s["population_missing_reason"]
        r = summary(c, region(c), tab="both").json()["rows"]
        assert r["items"] == [] and r["missing_reason"]
    finally:
        a.sections[DS]["generation"] = saved


def _verify(c, triples):
    return c.post(P + f"/datasets/{DS}/triples/verify", json={"triples": triples}).json()["observed"]


def test_session_additions_are_final_unique_and_scoped(c):
    ents = rich_region(c)
    rows = summary(c, ents, tab="omnia_plus_only", limit=100).json()["rows"]["items"]
    assert len(rows) >= 5
    t = [[x["head"], x["relation"], x["tail"]] for x in rows]
    se = c.post(P + "/sessions", json={"dataset": DS}).json()
    rev = se["revision"]

    def decide(triple, d, corrected=None):
        nonlocal rev
        r = c.post(P + f"/sessions/{se['id']}/decisions", json={"triple": triple, "decision": d, "corrected": corrected, "expected_revision": rev}, headers=H(se))
        assert r.status_code == 200, r.text
        rev = r.json()["revision"]

    # replacement: same head and relation, another candidate's tail, verified absent from the training graph
    repl = next([t[2][0], t[2][1], x[2]] for x in t if x[2] != t[2][2] and _verify(c, [[t[2][0], t[2][1], x[2]]])[0] is False)
    decide(t[0], "accept")
    decide(t[1], "accept")
    decide(t[2], "correct", repl)
    decide(t[3], "reject")
    decide(t[4], "uncertain")
    q = dict(session_id=se["id"], headers=H(se))
    s = summary(c, ents, **q).json()["session"]
    assert s["unique_added"] == 3 and s["accepted"] == 2 and s["corrected"] == 1 and s["rejected"] == 1 and s["uncertain"] == 1
    assert s["added_via_accept"] == 2 and s["added_via_correction"] == 1 and s["duplicates_merged"] == 0
    assert s["proposed_by_added"]["omnia_plus_only"] >= 2
    added = summary(c, ents, tab="added", **q).json()["rows"]
    assert added["total"] == 3
    corr = next(x for x in added["items"] if x["via"] == "correction")
    assert corr["replaces"] == t[2] and [corr["head"], corr["relation"], corr["tail"]] == repl

    # a correction duplicating an accepted triple adds nothing new
    decide(t[5] if len(t) > 5 else t[4], "correct", t[0])
    s = summary(c, ents, **q).json()["session"]
    assert s["unique_added"] == 3 and s["duplicates_merged"] == 1

    # changing a decision replaces it (no historical double counting)
    decide(t[1], "reject")
    s = summary(c, ents, **q).json()["session"]
    assert s["unique_added"] == 2 and s["accepted"] == 1

    # an addition outside the frozen region is counted separately, never dropped
    df = pd.read_parquet(paths.IMPORT_DIR / "datasets" / DS / "candidates.parquet")
    far = df[(df["arm"] == "V1_matched") & ~df["head"].isin(set(ents)) & ~df["tail"].isin(set(ents))].iloc[0]
    out_t = [far["head"], far["relation"], far["tail"]]
    decide(out_t, "accept")
    s = summary(c, ents, **q).json()["session"]
    assert s["added_outside_scope"] == 1 and s["added_in_scope"] == s["unique_added"] - 1


def test_session_summary_requires_the_owner(c):
    ents = region(c)
    se = c.post(P + "/sessions", json={"dataset": DS}).json()
    assert summary(c, ents, session_id=se["id"], headers={"X-Session-Token": "x" * 43}).status_code == 404
    assert summary(c, ents, session_id=se["id"]).status_code == 404
    other = c.post(P + "/sessions", json={"dataset": "CoDEx-S"}).json()
    assert summary(c, ents, session_id=other["id"], headers=H(other)).status_code == 409
    ok = summary(c, ents, session_id=se["id"], headers=H(se)).json()
    assert ok["session"]["decisions"] == 0 and ok["session"]["unique_added"] == 0


def test_validation_and_identity(c):
    ents = region(c)
    assert summary(c, ents, tab="all").status_code == 422
    assert summary(c, ents, limit=500).status_code == 422
    assert summary(c, []).status_code == 422
    assert summary(c, ents, dataset_version="stale").status_code == 409
    assert summary(c, ents, archive_id="other").status_code == 409


def test_regional_export_is_owner_only_and_reconciles(c):
    ents = rich_region(c)
    rows = summary(c, ents, tab="omnia_plus_only", limit=3).json()["rows"]["items"]
    se = c.post(P + "/sessions", json={"dataset": DS}).json()
    r = c.post(P + f"/sessions/{se['id']}/decisions", json={"triple": [rows[0]["head"], rows[0]["relation"], rows[0]["tail"]], "decision": "accept", "expected_revision": 0}, headers=H(se))
    assert r.status_code == 200
    body = {"entities": ents, "policy": "either", "population": "global_topB", "session_id": se["id"]}
    j = c.post(P + f"/datasets/{DS}/comparison-export", json=body, headers=H(se))
    assert j.status_code == 200 and "attachment" in j.headers["content-disposition"]
    data = j.json()
    assert data["schema"] == "omnia-icde-regional-diff/v1" and data["archive_id"] == appmod.archive().archive_id
    assert len(data["new_relationships"]) == data["session"]["unique_added"] == 1 and len(data["fingerprint"]) == 24
    assert "not a completed benchmark" in data["note"] and "token" not in json.dumps(data).lower()
    csvr = c.post(P + f"/datasets/{DS}/comparison-export?format=csv", json=body, headers=H(se))
    assert csvr.status_code == 200 and csvr.text.startswith("# Regional session export")
    assert sum(1 for line in csvr.text.splitlines() if line.startswith("new_relationship,")) == 1
    assert c.post(P + f"/datasets/{DS}/comparison-export", json=body).status_code == 404
    assert c.post(P + f"/datasets/{DS}/comparison-export", json={**body, "session_id": None}).status_code == 422


def test_summary_never_writes_the_archive(c):
    files = [paths.IMPORT_DIR / "datasets" / DS / "candidates.parquet", paths.ARCHIVE_DIR / "archive_manifest.json"]
    before = [hashlib.sha256(f.read_bytes()).hexdigest() for f in files]
    ents = region(c)
    se = c.post(P + "/sessions", json={"dataset": DS}).json()
    for tab in ("added", "both", "omnia_only", "omnia_plus_only", "decisions"):
        assert summary(c, ents, tab=tab, session_id=se["id"], headers=H(se)).status_code == 200
    assert [hashlib.sha256(f.read_bytes()).hexdigest() for f in files] == before
    assert c.get(P + "/health").json()["status"] == "OK"
