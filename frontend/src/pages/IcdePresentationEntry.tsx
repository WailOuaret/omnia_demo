import { useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { OmniaCoverPage } from "../components/omnia-presentation/OmniaCoverPage";
import { GetStartedScreen } from "../components/omnia-presentation/GetStartedScreen";
import { GET_STARTED_STEPS, UI } from "../icde/copy";

/**
 * Public entry: original OMNIA+ cover → Get Started → empty guided workspace.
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
    // Empty workspace: no default dataset or scenario auto-fill (supervisor progressive disclosure).
    navigate("/icde?icde=1");
  }, [navigate]);

  const disclosure = useMemo(
    () => (
      <p className="mt-6 text-center text-xs text-slate-500">{UI.disclosure}</p>
    ),
    [],
  );

  if (view === "get-started") {
    return (
      <>
        <GetStartedScreen onContinue={onContinue} steps={[...GET_STARTED_STEPS]} />
        <div className="omnia-presentation bg-slate-50 px-6 pb-10">{disclosure}</div>
      </>
    );
  }

  return <OmniaCoverPage onStart={onStart} />;
}
