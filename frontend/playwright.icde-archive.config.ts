import { defineConfig } from "@playwright/test";

// Archive-only ICDE presentation checks (final demo redesign). Requires the archive service already running:
//   python scripts/run_archive_server.py --port 8011   (serves the built frontend too)
// It never starts the legacy backend, a model daemon or a GPU job.
export default defineConfig({
  testDir: "./e2e-archive",
  // final-demo / final-regression are skipped (superseded by e2e-audit); navigation stays active.
  testMatch: /icde-(final-(demo|regression)|navigation)\.spec\.ts/,
  timeout: 120_000,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: process.env.FRONTEND_BASE ?? "http://127.0.0.1:8012", viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
});
