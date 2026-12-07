import { STAGE_LABEL, STAGE_ORDER } from "../copy";
import type { Stage } from "../store";
import type { StepStatus } from "../visibility";

const STATUS_TEXT: Record<StepStatus, string> = {
  current: "current step",
  completed: "completed",
  skipped: "skipped: no recorded assessment",
  unavailable: "no recorded assessment",
  upcoming: "not yet available",
};

/**
 * Compact four-stage navigation. A stage is reachable only when its prerequisites hold (see deriveUI);
 * otherwise its button is disabled and says why in its accessible name. It never advances by itself.
 */
export function WorkflowStepper({
  stage,
  status,
  reachable,
  onVisit,
}: {
  stage: Stage;
  status: Record<Stage, StepStatus>;
  reachable: Record<Stage, boolean>;
  onVisit: (stage: Stage) => void;
}) {
  return (
    <nav className="workflow-nav" aria-label="Workflow stages" data-testid="workflow-stepper">
      <ol className="workflow-steps">
        {STAGE_ORDER.map((item, i) => {
          const st: StepStatus = item === stage ? "current" : status[item];
          const can = item !== stage && reachable[item];
          return (
            <li key={item} data-state={st}>
              <button
                type="button"
                disabled={item !== stage && !can}
                aria-current={item === stage ? "step" : undefined}
                aria-label={`Step ${i + 1}: ${STAGE_LABEL[item]} (${STATUS_TEXT[st]})`}
                onClick={() => can && onVisit(item)}
                data-testid={`step-${item}`}
                data-stage-btn={item}
                data-status={st}
              >
                <span className="step-circle" aria-hidden="true">
                  {st === "completed" ? "✓" : st === "skipped" || st === "unavailable" ? "–" : i + 1}
                </span>
                <span className="step-label">{STAGE_LABEL[item]}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
