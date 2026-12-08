/**
 * Navigation that is always available: back to the previous stage (keeps the region, the candidate
 * population and review decisions), Home (the landing page) and Start over (empty workspace, choose a dataset).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Home, RotateCcw } from "lucide-react";
import { STAGE_LABEL, UI } from "../copy";
import { previousStage, useIcde } from "../store";
import { Btn } from "./ui";

/** "← Back: <previous stage>" — hidden on the first stage. */
export function StageBackBtn({ small }: { small?: boolean }) {
  const s = useIcde();
  const prev = previousStage(s.stage);
  if (!prev || s.page !== "workspace") return null;
  return (
    <Btn small={small} onClick={() => s.goToStage(prev)} testId="prev-stage" ariaLabel={`${UI.backTo} ${STAGE_LABEL[prev]}`}>
      <span className="inline-flex items-center gap-1">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        {UI.backTo} {STAGE_LABEL[prev]}
      </span>
    </Btn>
  );
}

/** Header controls: Home (landing) and Start over (with a one-step confirmation once work exists). */
export function HeaderNav() {
  const s = useIcde();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const hasWork = Boolean(s.dataset);
  const startOver = () => {
    setConfirm(false);
    s.resetWorkspace();
  };
  return (
    <div className="ml-auto flex items-center gap-2" data-testid="header-nav">
      {confirm ? (
        <span className="flex items-center gap-2 text-[13px] text-slate-700" role="group" aria-label={UI.startOver}>
          {UI.startOverConfirm}
          <Btn small variant="primary" onClick={startOver} testId="start-over-yes">
            {UI.startOver}
          </Btn>
          <Btn small onClick={() => setConfirm(false)} testId="start-over-no">
            {UI.cancel}
          </Btn>
        </span>
      ) : hasWork ? (
        <Btn small variant="ghost" onClick={() => ((s.session?.decisions.length ?? 0) > 0 ? setConfirm(true) : startOver())} testId="start-over">
          <span className="inline-flex items-center gap-1">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            {UI.startOver}
          </span>
        </Btn>
      ) : null}
      <Btn small variant="ghost" onClick={() => navigate("/paper-demo")} testId="home" ariaLabel={UI.home}>
        <span className="inline-flex items-center gap-1">
          <Home className="h-3.5 w-3.5" aria-hidden />
          {UI.home}
        </span>
      </Btn>
    </div>
  );
}
