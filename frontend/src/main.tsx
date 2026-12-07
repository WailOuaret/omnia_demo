import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@xyflow/react/dist/style.css";
import "./index.css";
import App from "./App";

// A tab opened before a new deployment may ask for lazy chunks that no longer exist: reload once to load the
// current build instead of showing a stale or broken screen (at most once a minute, so it cannot loop).
window.addEventListener("vite:preloadError", (event) => {
  const key = "omnia.preloadReloadAt";
  try {
    const last = Number(window.sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 60_000) return;
    window.sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
