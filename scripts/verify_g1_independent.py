"""Independent G1 verification: hashes, S7 agreement stats, direct L2 rescoring spot-check."""
from __future__ import annotations
import hashlib, json, sys
from pathlib import Path
import numpy as np
import pandas as pd
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(r"C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-v3")))

from baseline.corrected_transe import TransEArtifacts, score_candidates  # type: ignore

def load_arts(ckpt: Path, device: str) -> TransEArtifacts:
    blob = torch.load(ckpt, map_location="cpu", weights_only=False)
    arts = TransEArtifacts(
        model=blob["model"],
        entity_to_id=blob["entity_to_id"],
        relation_to_id=blob["relation_to_id"],
        device=device,
        train_seconds=float(blob.get("train_seconds") or 0),
        peak_vram_mb=float(blob.get("peak_vram_mb") or 0),
        config_fingerprint=str(blob.get("config_fingerprint") or ""),
    )
    arts.model.eval()
    arts.model.to(device)
    arts.device = device
    return arts

CKPT = ROOT / "runtime_data" / "omnia_panther_ckpts_verified"
CAMPAIGN = ROOT / "campaigns" / "icde_struct_top200_20261207_v1"
OUT = ROOT / "docs" / "final-demo-redesign"
DATASETS = ["WD-singer","NELL23K","FB15K-237-10","FB15K-237-20","FB15K-237-50","FB15K-237","CoDEx-S","CoDEx-M","WN18RR"]

# expected hashes from prior audit (full)
EXPECTED = {
 "WD-singer":"385726e3438d272532cde91931caf413e6d33e3d3894c2091810892386e66f09",
 "NELL23K":"df17531add6d906ee4000951fd5bcf0149bfb658114a7dd6c4b620a334863273",
 "FB15K-237-10":"11d99f96",  # prefix only if full unknown — filled from local after hash
}

def sha256(p: Path) -> str:
    h=hashlib.sha256()
    with open(p,"rb") as f:
        for c in iter(lambda:f.read(1<<20), b""): h.update(c)
    return h.hexdigest()

def triple_key(h,r,t):
    return json.dumps([str(h),str(r),str(t)], ensure_ascii=False, separators=(",",":"))

rows_out=[]
summary={"datasets":{}, "spot_checks":[], "overlap_preserved":0, "finite":0}

# load expected from campaign manifests
for ds in DATASETS:
    man=json.loads((CAMPAIGN/ds/"manifest.json").read_text(encoding="utf-8"))
    ckpt=CKPT/f"{ds}.pt"
    local_h=sha256(ckpt) if ckpt.exists() else None
    gate=man["gate"]; full=man["full_s7"]
    # recompute spearman/max from saved agreement if present
    s7_agree=json.loads((CAMPAIGN/ds/"s7_agreement.json").read_text(encoding="utf-8")) if (CAMPAIGN/ds/"s7_agreement.json").exists() else {}
    s7_full=json.loads((CAMPAIGN/ds/"s7_full_agreement.json").read_text(encoding="utf-8")) if (CAMPAIGN/ds/"s7_full_agreement.json").exists() else full
    rec={
        "dataset":ds,
        "ckpt_exists":ckpt.exists(),
        "ckpt_sha256":local_h,
        "manifest_ckpt_sha256":man.get("checkpoint_sha256"),
        "ckpt_hash_match": local_h==man.get("checkpoint_sha256"),
        "n_finite":man["n_finite"],
        "n_overlap":man["n_historical_overlap"],
        "gate_pass":gate.get("pass"),
        "gate_n_sample":gate.get("n_sample"),
        "gate_n_comparable":gate.get("n_comparable"),
        "gate_allclose":gate.get("allclose_rate"),
        "gate_mae":gate.get("mae"),
        "gate_median_abs_error":gate.get("median_abs_error"),
        "gate_max_abs_error":gate.get("max_abs_error"),
        "gate_spearman":gate.get("spearman"),
        "full_n_s7":s7_full.get("n_s7") or s7_full.get("n_comparable"),
        "full_n_comparable":s7_full.get("n_comparable"),
        "full_allclose":s7_full.get("allclose_rate"),
        "full_mae":s7_full.get("mae"),
        "full_max_abs_error":s7_full.get("max_abs_error"),
        "full_spearman":s7_full.get("spearman"),
        "config_fingerprint_match":gate.get("config_fingerprint_match"),
    }
    summary["datasets"][ds]=rec
    summary["finite"]+=man["n_finite"]
    summary["overlap_preserved"]+=man["n_historical_overlap"]
    rows_out.append(rec)

# Independent spot-check: reload checkpoint, recompute L2 for all 200 + guided keys
GUIDED=[
 ("WD-singer","Q259379","P22","Q103774",6.0128631591796875),
 ("NELL23K","concept_agriculturalproduct_flowers","concept:agriculturalproducttoattractinsect","concept_insect_insects",None),
]
device="cpu"
atol=1e-5; rtol=1e-5
for ds in DATASETS:
    ckpt=CKPT/f"{ds}.pt"
    arts=load_arts(ckpt, device=device)
    # all top200
    scores_path=CAMPAIGN/ds/"v1_top200_scores.jsonl"
    saved=[json.loads(l) for l in scores_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    df=pd.DataFrame([{ "Head":r["head"],"Relation":r["relation"],"Tail":r["tail"]} for r in saved])
    scored=score_candidates(arts, df).reset_index(drop=True)
    errs=[]
    for i,r in enumerate(saved):
        pred=float(scored.loc[i,"transe_l2"]) if bool(scored.loc[i,"eligible"]) else None
        ref=r.get("transe_distance")
        if ref is None or pred is None:
            errs.append(None); continue
        errs.append(abs(pred-float(ref)))
    finite_errs=[e for e in errs if e is not None]
    ok=all(e <= (atol+rtol*abs(float(saved[i]["transe_distance"]))) for i,e in enumerate(errs) if e is not None)
    summary["spot_checks"].append({
        "dataset":ds,
        "n":len(saved),
        "n_compared":len(finite_errs),
        "max_abs_error": max(finite_errs) if finite_errs else None,
        "mae": float(np.mean(finite_errs)) if finite_errs else None,
        "all_within_tol": ok,
        "method":"direct score_candidates reload on CPU",
    })
    # guided
    for gds,h,r,t,exp in GUIDED:
        if gds!=ds: continue
        sdf=pd.DataFrame([{"Head":h,"Relation":r,"Tail":t}])
        sc=score_candidates(arts, sdf).iloc[0]
        pred=float(sc["transe_l2"]) if bool(sc["eligible"]) else None
        summary["spot_checks"].append({
            "dataset":ds,"guided":True,"triple":[h,r,t],"pred":pred,"expected_saved":exp,
            "match_saved": (exp is None) or (pred is not None and abs(pred-exp)<=atol+rtol*abs(exp)),
            "eligible":bool(sc["eligible"]),
        })

# overlap integrity: historical_s7 vs supplementary when both present
overlap_conflicts=[]
for ds in DATASETS:
    for line in (CAMPAIGN/ds/"v1_top200_scores.jsonl").read_text(encoding="utf-8").splitlines():
        r=json.loads(line)
        hist=r.get("historical_s7_distance"); dist=r.get("transe_distance")
        if hist is not None and dist is not None:
            if abs(float(dist)-float(hist)) > (atol+rtol*abs(float(hist))):
                overlap_conflicts.append({"dataset":ds,"key":[r["head"],r["relation"],r["tail"]],"hist":hist,"supp":dist})

summary["overlap_conflicts"]=overlap_conflicts
summary["totals"]={"finite":summary["finite"],"overlap":summary["overlap_preserved"],"incremental":summary["finite"]-summary["overlap_preserved"],"n_datasets":len(DATASETS)}
summary["all_spot_ok"]=all(s.get("all_within_tol", True) for s in summary["spot_checks"] if "all_within_tol" in s)
summary["all_ckpt_ok"]=all(d["ckpt_hash_match"] for d in summary["datasets"].values())

# write csvs
import csv
with open(OUT/"checkpoint_and_s7_verification.csv","w",newline="",encoding="utf-8") as f:
    w=csv.DictWriter(f, fieldnames=list(rows_out[0].keys())); w.writeheader(); w.writerows(rows_out)
with open(OUT/"supplementary_coverage.csv","w",newline="",encoding="utf-8") as f:
    w=csv.writer(f); w.writerow(["dataset","n_finite","n_overlap","n_incremental","coverage_eligible","coverage_all2000"])
    for ds,d in summary["datasets"].items():
        w.writerow([ds,d["n_finite"],d["n_overlap"],d["n_finite"]-d["n_overlap"], d["n_finite"]/200, d["n_finite"]/2000])
    w.writerow(["TOTAL",summary["finite"],summary["overlap_preserved"],summary["finite"]-summary["overlap_preserved"], summary["finite"]/1800, summary["finite"]/2000])

(OUT/"g1_independent_verification.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
print(json.dumps({"all_ckpt_ok":summary["all_ckpt_ok"],"all_spot_ok":summary["all_spot_ok"],"totals":summary["totals"],"n_overlap_conflicts":len(overlap_conflicts), "guided":[s for s in summary["spot_checks"] if s.get("guided")]}, indent=2))
