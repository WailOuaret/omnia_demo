import { defineConfig } from "@playwright/test";
// Final audit browser runs (screenshots + JSON results). Not part of CI.
export default defineConfig({
  testDir: "./e2e-audit",
  timeout: 600_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: process.env.FRONTEND_BASE ?? "http://127.0.0.1:8012", viewport: { width: 1600, height: 1000 }, trace: "off" },
});
