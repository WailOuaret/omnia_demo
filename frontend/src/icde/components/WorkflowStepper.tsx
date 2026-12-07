import { STAGE_LABEL, STAGE_ORDER } from "../copy";
import type { Stage } from "../store";

export type StageProgress = "pending" | "complete" | "unavailable";

export function WorkflowStepper({
  stage,
  progress,
  canVisit,
  onVisit,
}: {
  stage: Stage;
  progress: Partial<Record<Stage, StageProgress>>;
  canVisit: (stage: Stage) => boolean;
  onVisit: (stage: Stage) => void;
}) {
  const index = STAGE_ORDER.indexOf(stage);
  return (
    <nav className="workflow-nav" aria-label="Completion workflow" data-testid="workflow-stepper">
      <p className="workflow-progress">
        Step {index + 1} of {STAGE_ORDER.length}
      </p>
      <ol className="workflow-steps">
        {STAGE_ORDER.map((item, i) => {
          const active = stage === item;
          const done = progress[item] === "complete";
          const unavailable = progress[item] === "unavailable";
          const state = active ? "current" : done ? "complete" : unavailable ? "unavailable" : "pending";
          return (
            <li key={item} data-state={state}>
              <button
                type="button"
                disabled={!canVisit(item)}
                aria-current={active ? "step" : undefined}
                aria-label={`${STAGE_LABEL[item]}${done ? ", completed" : unavailable ? ", assessment unavailable" : ""}`}
                onClick={() => onVisit(item)}
                data-testid={`step-${item}`}
                data-stage-btn={item}
              >
                <span className="step-circle" aria-hidden="true">
                  {done && !active ? "✓" : unavailable && !active ? "–" : i + 1}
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
