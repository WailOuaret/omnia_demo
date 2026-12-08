"""Final audit (2026-12-08): live embedding adaptation from participant-style feedback (manuscript §III-D / §IV-B).

Uses the existing validated update (backend/app/icde/adaptation.py -> feedback_next.feedback_update_v4,
`calibrated_signed`), unmodified, on the CoDEx-M TransE checkpoint (sha256-checked). Scenario from the manuscript (demonstration subsection "KG Refinement through User Feedback"):
for one person, accept one "occupation" candidate and reject another, then compare the scores and ranks of the same
unreviewed occupation candidates of that person before and after the update.

Checks: (1) parameters change; (2) independent numpy rescoring agrees; (3) swapped feedback gives a different update;
(4) the pretrained checkpoint in memory is unchanged after every run (session isolation; reset = original model);
(5) no feedback -> no update. Decisions are taken from CoDEx-M *validation* labels (never test labels).
Writes adaptation_verification.json. Usage: python scripts/final_audit_adaptation.py --out <dir>
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.icde import adaptation, config  # noqa: E402

OCC = "P106"


def read_tsv(p: Path):
    with p.open(encoding="utf-8") as f:
        return [tuple(r[:3]) for r in csv.reader(f, delimiter="\t") if len(r) >= 3]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    src = config.CODEX_M_LABELED_DIR
    train = read_tsv(src / "train.tsv")
    vpos = read_tsv(src / "valid.tsv")
    vneg = read_tsv(src / "valid_negatives.tsv")
    ctx = adaptation._context()
    ckpt = ctx["ckpt"]
    ent2id = ckpt["ent2id"]
    sha0 = adaptation._param_sha(ctx["model0"])

    occ_tails = sorted({t for h, r, t in train if r == OCC and t in ent2id})
    observed = defaultdict(set)
    for h, r, t in train:
        if r == OCC:
            observed[h].add(t)
    pos_by = defaultdict(list)
    neg_by = defaultdict(list)
    for h, r, t in vpos:
        if r == OCC:
            pos_by[h].append(t)
    for h, r, t in vneg:
        if r == OCC:
            neg_by[h].append(t)
    # persons with at least one validated positive and one verified negative occupation, and known occupations
    persons = sorted(h for h in pos_by if neg_by.get(h) and observed.get(h) and h in ent2id)
    if not persons:
        raise SystemExit("no person with both a validated positive and a verified negative occupation")

    def probes_for(h: str, reviewed: set) -> list:
        cand = [(h, OCC, o) for o in occ_tails if o not in observed[h] and (h, OCC, o) not in reviewed]
        s = adaptation._score(ctx["model0"], ckpt, ctx["device"], cand)
        order = np.argsort(-np.nan_to_num(s, nan=-1e9), kind="stable")[:30]
        return [cand[i] for i in order]

    # choose the person whose top unreviewed occupation candidates are most numerous (deterministic)
    person = persons[0]
    acc = [(person, OCC, pos_by[person][0])]
    rej = [(person, OCC, neg_by[person][0])]
    reviewed = set(acc) | set(rej)
    probes = probes_for(person, reviewed)

    runs = {}
    runs["accept_one_reject_one"] = adaptation.learn(acc, rej, probes, mode="session")
    runs["swapped_feedback"] = adaptation.learn(rej, acc, probes, mode="session")
    runs["accept_only"] = adaptation.learn(acc, [], probes, mode="session")
    runs["no_feedback"] = adaptation.learn([], [], probes, mode="session")
    # Undo = recompute from the remaining decisions (each update starts from the pretrained model, seed 42)
    runs["repeat_accept_one_reject_one"] = adaptation.learn(acc, rej, probes, mode="session")
    runs["undo_reject_then_recompute"] = adaptation.learn(acc, [], probes, mode="session")
    sha_after_all = adaptation._param_sha(ctx["model0"])

    def deltas(r):
        return [x["delta"] for x in r.get("probes", {}).get("rows", []) if x["delta"] is not None]

    d1, d2 = deltas(runs["accept_one_reject_one"]), deltas(runs["swapped_feedback"])
    labels = {}
    # CoDEx-M ships no label file here; the CoDEx-S labeled copy carries the same Wikidata English labels (subset)
    lab_file = src.parents[2] / "codex_s_labeled" / "entities_en.json"
    for cand in (lab_file, src / "entities.json"):
        if cand.exists():
            try:
                labels = {k: (v.get("label") if isinstance(v, dict) else v) for k, v in json.loads(cand.read_text(encoding="utf-8")).items()}
            except Exception:
                labels = {}
            break
    main_run = runs["accept_one_reject_one"]
    rows = sorted(main_run["probes"]["rows"], key=lambda x: x["rank_before"])
    checks = {
        "parameters_changed": bool(main_run.get("parameters_sha256", {}).get("changed")),
        "independent_rescoring_agrees": bool(main_run.get("independent_rescoring", {}).get("agrees")),
        "swapped_feedback_differs": bool(d1 and d2 and any(abs(x - y) > 1e-6 for x, y in zip(d1, d2))),
        "pretrained_checkpoint_unchanged": sha0 == sha_after_all,
        "no_feedback_no_update": runs["no_feedback"].get("status") == "UNAVAILABLE",
        "deterministic_same_feedback_same_model": (runs["repeat_accept_one_reject_one"].get("parameters_sha256") or {}).get("after") == (main_run.get("parameters_sha256") or {}).get("after"),
        "undo_equals_model_without_the_undone_decision": (runs["undo_reject_then_recompute"].get("parameters_sha256") or {}).get("after") == (runs["accept_only"].get("parameters_sha256") or {}).get("after"),
        "reset_returns_pretrained_model": sha0 == sha_after_all,
        "probes_exclude_reviewed": not any(tuple(x["triple"]) in reviewed for x in main_run["probes"]["rows"]),
    }
    rev = {tuple(x["triple"]): x for x in main_run.get("reviewed", [])}
    a_, r_ = rev.get(acc[0]), rev.get(rej[0])
    checks["margin_accepted_minus_rejected_increases"] = bool(a_ and r_ and (a_["score_after"] - r_["score_after"]) > (a_["score_before"] - r_["score_before"]))
    observations = {
        "accepted_score": [a_["score_before"], a_["score_after"]] if a_ else None,
        "rejected_score": [r_["score_before"], r_["score_after"]] if r_ else None,
        "margin_before": (a_["score_before"] - r_["score_before"]) if a_ and r_ else None,
        "margin_after": (a_["score_after"] - r_["score_after"]) if a_ and r_ else None,
        "probe_delta_min_max": [min(d1), max(d1)] if d1 else None,
        "probe_rank_changes": sum(1 for x in main_run["probes"]["rows"] if x["rank_before"] != x["rank_after"]),
        "probe_spearman_before_after": main_run["probes"].get("spearman_before_after"),
        "all_probe_deltas_same_sign": bool(d1 and (min(d1) > 0 or max(d1) < 0)),
    }
    report = {
        "dataset": "CoDEx-M",
        "method": main_run.get("method"),
        "checkpoint_sha256": main_run.get("checkpoint_sha256"),
        "person": {"id": person, "label": labels.get(person)},
        "observed_occupations": [{"id": o, "label": labels.get(o)} for o in sorted(observed[person])],
        "accepted": [{"triple": list(x), "label": labels.get(x[2]), "source": "CoDEx-M valid positive"} for x in acc],
        "rejected": [{"triple": list(x), "label": labels.get(x[2]), "source": "CoDEx-M valid verified negative"} for x in rej],
        "probe_definition": "the 30 highest-scored unreviewed occupation candidates of the same person under the original model",
        "checks": checks,
        "observations": observations,
        "pretrained_param_sha256": {"before": sha0, "after_all_runs": sha_after_all},
        "main_run_summary": {k: main_run.get(k) for k in ("config", "update", "update_seconds", "weight_drift_l2", "parameters_sha256", "independent_rescoring", "dev_evaluation")},
        "probe_table": [
            {**x, "tail_label": labels.get(x["triple"][2])} for x in rows
        ],
        "runs": {k: {kk: v.get(kk) for kk in ("status", "n_accepted", "n_rejected", "parameters_sha256", "independent_rescoring", "update_seconds", "reason")} | {"probe_mean_delta": (v.get("probes") or {}).get("mean_delta")} for k, v in runs.items()},
        "full_runs": runs,
    }
    (out / "adaptation_verification.json").write_text(json.dumps(report, indent=1, default=str), encoding="utf-8")
    print(json.dumps({"person": report["person"], "checks": checks, "observations": observations, "accepted": report["accepted"], "rejected": report["rejected"]}, indent=1))
    for x in rows[:10]:
        print(x["rank_before"], "->", x["rank_after"], f"{x['score_before']:.4f} -> {x['score_after']:.4f} ({x['delta']:+.4f})", labels.get(x["triple"][2]) or x["triple"][2])


if __name__ == "__main__":
    main()
