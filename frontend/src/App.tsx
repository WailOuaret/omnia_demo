import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import { PageSkeleton } from "./components/common/PageSkeleton";
import { icdeEnabled, persistIcdeFlag } from "./icde/flag";

const DemoWorkbenchPage = lazy(() =>
  import("./pages/DemoWorkbenchPage").then((m) => ({ default: m.DemoWorkbenchPage })),
);

const PaperDemoPage = lazy(() => import("./pages/PaperDemoPage").then((m) => ({ default: m.PaperDemoPage })));

const OmniaPresentationDemo = lazy(() =>
  import("./pages/OmniaPresentationDemo").then((m) => ({ default: m.OmniaPresentationDemo })),
);

const IcdePresentationEntry = lazy(() =>
  import("./pages/IcdePresentationEntry").then((m) => ({ default: m.IcdePresentationEntry })),
);

// Opt-in ICDE local interactive workspace (feature flag; see src/icde/flag.ts). Lazy so that the
// legacy bundle is unchanged when the flag is off.
const IcdeWorkspace = lazy(() => import("./icde/IcdeWorkspace").then((m) => ({ default: m.IcdeWorkspace })));

function IcdeEntry() {
  const [searchParams] = useSearchParams();
  useEffect(() => persistIcdeFlag(searchParams), [searchParams]);
  if (!icdeEnabled(searchParams)) {
    return <Navigate to="/paper-demo" replace />;
  }
  return (
    <Suspense fallback={<RouteFallback />}>
      <IcdeWorkspace />
    </Suspense>
  );
}

function RouteFallback() {
  return <PageSkeleton rows={3} />;
}

/**
 * Legacy share link `?paper=1` must keep landing on the static paper-demo page.
 * Otherwise `/demo` serves the backend-connected workbench pipeline.
 */
function DemoEntry() {
  const [searchParams] = useSearchParams();
  if (searchParams.get("paper") === "1") {
    return <Navigate to="/paper-demo" replace />;
  }
  return (
    <Suspense fallback={<RouteFallback />}>
      <DemoWorkbenchPage />
    </Suspense>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/paper-demo" replace />} />
      <Route
        path="/paper-demo"
        element={
          <Suspense fallback={<RouteFallback />}>
            <IcdePresentationEntry />
          </Suspense>
        }
      />
      <Route
        path="/paper-demo-legacy"
        element={
          <Suspense fallback={<RouteFallback />}>
            <OmniaPresentationDemo />
          </Suspense>
        }
      />
      <Route
        path="/paper-demo-static"
        element={
          <Suspense fallback={<RouteFallback />}>
            <PaperDemoPage />
          </Suspense>
        }
      />
      <Route path="/demo" element={<DemoEntry />} />
      <Route path="/icde" element={<IcdeEntry />} />
      <Route
        path="/workbench"
        element={
          <Suspense fallback={<RouteFallback />}>
            <DemoWorkbenchPage />
          </Suspense>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
