import { useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { OmniaCoverPage } from "../components/omnia-presentation/OmniaCoverPage";
import { GetStartedScreen } from "../components/omnia-presentation/GetStartedScreen";

/** Archive-mode Get Started copy — visuals unchanged; wording honest about recorded HPC results. */
const ARCHIVE_STEPS = [
  {
    n: 1,
    title: "Select a knowledge graph dataset",
    detail: "Choose a benchmark graph and explore a neighborhood of interest.",
  },
  {
    n: 2,
    title: "Explore candidate relations",
    detail: "Inspect missing triples previously proposed by OMNIA and OMNIA+.",
  },
  {
    n: 3,
    title: "Inspect validation results",
    detail: "View recorded structural scores and semantic assessments when available.",
  },
  {
    n: 4,
    title: "Refine the knowledge graph",
    detail:
      "Review proposed relations and update your session's graph; inspect recorded model-adaptation experiments separately.",
  },
];

/**
 * Public entry: original OMNIA+ cover → Get Started → V3 archive workspace.
 * Does not load the legacy live presentation pipeline.
 */
export function IcdePresentationEntry() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const view = params.get("view");

  const onStart = useCallback(() => {
    navigate("/paper-demo?view=get-started");
  }, [navigate]);

  const onContinue = useCallback(() => {
    // Prefer Scenario 1 guided entry; include icde=1 so local builds without VITE_ICDE_INTERACTIVE still open.
    navigate("/icde?icde=1&scenario=1");
  }, [navigate]);

  const disclosure = useMemo(
    () => (
      <p className="mt-6 text-center text-xs text-slate-500">
        Interactive exploration of recorded HPC results. Models are not executed in this demonstration.
      </p>
    ),
    [],
  );

  if (view === "get-started") {
    return (
      <>
        <GetStartedScreen onContinue={onContinue} steps={ARCHIVE_STEPS} />
        <div className="omnia-presentation bg-slate-50 px-6 pb-10">{disclosure}</div>
      </>
    );
  }

  return <OmniaCoverPage onStart={onStart} />;
}
