import { useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GET_STARTED_STEPS, UI } from "../icde/copy";

/**
 * Public entry of the ICDE demonstration: landing → Get Started → an empty workspace.
 *
 * These two screens are specific to the ICDE route. The legacy cover and Get Started components used by
 * /paper-demo-legacy are not changed (they keep their own wording and figure).
 */
function IcdeLanding({ onStart }: { onStart: () => void }) {
  return (
    <main className="omnia-presentation icde-entry grid min-h-[100dvh] place-items-center bg-white px-6 py-10 text-slate-900" data-testid="icde-landing">
      <div className="flex max-w-3xl flex-col items-center text-center">
        <h1 className="font-bold tracking-tight text-slate-900" style={{ fontSize: "clamp(3rem, 9vw, 5.5rem)", lineHeight: 1.05 }}>
          {UI.landingTitle}
        </h1>
        <p className="mt-5 font-medium text-slate-700" style={{ fontSize: "clamp(1.05rem, 2.4vw, 1.5rem)", lineHeight: 1.35 }}>
          {UI.landingSubtitle}
        </p>
        <button
          type="button"
          onClick={onStart}
          className="mt-10 min-h-[48px] rounded-lg bg-slate-900 px-12 text-base font-semibold text-white transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
        >
          {UI.start}
        </button>
      </div>
    </main>
  );
}

function IcdeGetStarted({ onStart }: { onStart: () => void }) {
  return (
    <main className="omnia-presentation icde-entry flex min-h-[100dvh] flex-col bg-white px-6 text-slate-900" data-testid="icde-get-started">
      <div className="mx-auto my-auto w-full max-w-2xl py-12">
        <h1 className="text-3xl font-bold leading-tight tracking-tight text-slate-900 sm:text-4xl">{UI.getStartedTitle}</h1>
        <p className="mt-3 text-base text-slate-600">{UI.getStartedIntro}</p>
        <ol className="mt-8 space-y-5" aria-label="Steps">
          {GET_STARTED_STEPS.map((title, i) => (
            <li key={title} className="flex items-center gap-4">
              <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700">
                {i + 1}
              </span>
              <span className="text-base font-medium text-slate-800">{title}</span>
            </li>
          ))}
        </ol>
        <div className="mt-10 flex justify-end">
          <button
            type="button"
            onClick={onStart}
            className="min-h-[48px] rounded-lg bg-slate-900 px-8 text-base font-semibold text-white transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
          >
            {UI.startDemo}
          </button>
        </div>
      </div>
    </main>
  );
}

export function IcdePresentationEntry() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const view = params.get("view");
  const onStart = useCallback(() => navigate("/paper-demo?view=get-started"), [navigate]);
  // A normal entry opens a genuinely empty workspace: no dataset, scenario or entity is pre-selected.
  const onStartDemo = useCallback(() => navigate("/icde?icde=1"), [navigate]);
  return view === "get-started" ? <IcdeGetStarted onStart={onStartDemo} /> : <IcdeLanding onStart={onStart} />;
}
