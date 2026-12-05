import { activeRows, useIcde, type Step } from "../store";
import { Status } from "./ui";

type StageView = { key: string; title: string; step: Step; status: string; detail: string; tip: string };

export function useStages(): StageView[] {
  const st = useIcde();
  const rows = activeRows(st);
  const ds = st.datasets.find((d) => d.id === st.dataset);
  const live = st.runMode === "live" ? st.liveJob : null;
  const res = live?.result;
  const stage = (k: string) => (live?.stages?.[k] as { status?: string; count?: number } | undefined) ?? undefined;

  const gen = (key: "l0" | "l1" | "fusion"): { status: string; detail: string } => {
    if (st.runMode === "replay") {
      if (!st.replay) return { status: "NOT_RUN", detail: "choose a scope" };
      const s = st.replay.summary;
      const arm = key === "l0" ? "A0_cluster" : key === "l1" ? "RULE_only" : "V1_matched";
      return { status: "RECORDED", detail: `${s[arm]?.topB_in_scope ?? 0} in global top-200 · ${s[arm]?.pool_in_scope ?? 0} in pool` };
    }
    if (!live) return { status: "NOT_RUN", detail: "run live" };
    if (key === "fusion") {
      const ok = live.state === "succeeded";
      return { status: ok ? "LIVE" : live.state, detail: ok ? `${(live.n_rows ?? 0).toLocaleString()} ranked in scope` : "" };
    }
    const sg = stage(key);
    if (!sg) return { status: live.state === "queued" ? "queued" : "NOT_RUN", detail: "" };
    const status = sg.status === "succeeded" ? "LIVE" : String(sg.status ?? "running");
    return { status, detail: sg.count !== undefined ? `${Number(sg.count).toLocaleString()} candidates` : "" };
  };

  const recStruct = rows.filter((r) => r.structural?.status === "RECORDED").length;
  const localStruct = rows.filter((r) => st.localStructural[r.cid]?.status === "LOCAL_REPRODUCTION").length;
  const recSem = rows.filter((r) => r.semantic?.status === "RECORDED").length;
  const liveSem = rows.filter((r) => st.semanticLive[r.cid]).length;
  const c = st.session?.counts;
  const nDec = c ? c.accept + c.reject + c.uncertain + c.correct : 0;
  const adapt = st.session?.adaptation;
  const canAdapt = Boolean(ds?.adaptation_live);

  return [
    { key: "l0", title: "L0 · OMNIA clustering", step: "candidateGeneration", ...gen("l0"), tip: "Relation-tail clusters: heads sharing a (relation, tail) pattern inherit each other's patterns." },
    { key: "l1", title: "L1 · Path rules", step: "candidateGeneration", ...gen("l1"), tip: "Two-hop rules r1(x,z) ∧ r2(z,y) ⇒ r3(x,y) learned on the observed graph." },
    { key: "fusion", title: "Fusion & ranking", step: "candidateGeneration", ...gen("fusion"), tip: "OMNIA+ matched-budget fusion: 1.0·[L0∧L1] + 0.4·L0 + 0.3·conf + 0.3·rt_norm." },
    {
      key: "structural",
      title: "Structural · TransE",
      step: "structuralValidation",
      status: localStruct ? "LOCAL_REPRODUCTION" : recStruct ? "RECORDED" : "NOT_RECORDED",
      detail: localStruct ? `${localStruct} scored locally` : `${recStruct} of ${rows.length} recorded`,
      tip: "Recorded TransE scores exist for the S7 scoring pool only; local scoring uses a reproduced checkpoint with measured agreement.",
    },
    {
      key: "semantic",
      title: "Semantic · LLM",
      step: "semanticValidation",
      status: liveSem ? "LIVE" : recSem ? "RECORDED" : "NOT_RECORDED",
      detail: liveSem ? `${liveSem} judged live` : `${recSem} of ${rows.length} recorded`,
      tip: "mistral:latest via Ollama; recorded traces cover the top-40 OMNIA+ candidates.",
    },
    {
      key: "review",
      title: "Expert review",
      step: "graphRefinement",
      status: nDec ? "LIVE" : "NOT_RUN",
      detail: c ? `${c.accept} accepted · ${c.reject} rejected · ${c.correct} corrected · ${c.uncertain} uncertain` : "",
      tip: "Decisions change this session only, never the dataset.",
    },
    {
      key: "learn",
      title: "Learn from feedback",
      step: "graphRefinement",
      status: !canAdapt ? "UNAVAILABLE" : adapt ? (adapt.stale ? "NOT_RUN" : "LIVE_LOCAL_UPDATE") : "NOT_RUN",
      detail: !canAdapt ? "CoDEx-M only (local KGE checkpoint)" : adapt ? (adapt.stale ? "stale: decisions changed" : `ΔAP ${adapt.dev_evaluation.delta_ap_pp?.toFixed(2) ?? "—"} pp on D_dev`) : "not run",
      tip: "Signed normalized KGE update (validated calibrated_signed objective).",
    },
  ];
}

export function StageStrip() {
  const stages = useStages();
  const step = useIcde((s) => s.step);
  const setStep = useIcde((s) => s.setStep);
  return (
    <nav aria-label="Pipeline stages" className="overflow-x-auto" data-testid="stage-strip">
      <ol className="flex min-w-max items-stretch gap-1.5">
        {stages.map((s, i) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <button
              type="button"
              title={s.tip}
              onClick={() => setStep(s.step)}
              aria-current={step === s.step ? "step" : undefined}
              data-testid={`stage-${s.key}`}
              className={`flex w-[164px] flex-col items-start gap-1 rounded-lg border px-2.5 py-1.5 text-left transition ${
                step === s.step ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <span className="text-[11px] font-semibold text-slate-800">{s.title}</span>
              <Status s={s.status} />
              <span className="line-clamp-2 text-[10px] leading-tight text-slate-500">{s.detail || " "}</span>
            </button>
            {i < stages.length - 1 ? <span aria-hidden className="text-slate-300">›</span> : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}
