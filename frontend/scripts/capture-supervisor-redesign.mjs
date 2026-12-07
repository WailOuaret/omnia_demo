/**
 * Capture real browser screenshots for the supervisor redesign evidence pack.
 * Requires archive server serving frontend/dist (default http://127.0.0.1:8012).
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.FRONTEND_BASE ?? "http://127.0.0.1:8012";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "supervisor-redesign", "screenshots");
mkdirSync(OUT, { recursive: true });

const sizes = [
  { name: "1440", w: 1440, h: 900 },
  { name: "1280", w: 1280, h: 720 },
  { name: "390", w: 390, h: 844 },
];

async function shot(page, name, fn) {
  if (fn) await fn();
  const path = join(OUT, `${name}.png`);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await shot(page, "01_cover_1440", async () => {
  await page.goto(`${BASE}/paper-demo`);
  await page.waitForTimeout(500);
});
await shot(page, "02_get_started_1440", async () => {
  await page.getByRole("button", { name: /Start Knowledge Completion/i }).click();
  await page.getByText("Inspect missing triples.").waitFor();
});
await shot(page, "03_empty_workspace_1440", async () => {
  await page.getByRole("button", { name: /Start demo/i }).click();
  await page.getByTestId("empty-start").waitFor({ timeout: 45_000 });
});
await shot(page, "04_dataset_dropdown_1440", async () => {
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-WD-singer").waitFor();
});
await shot(page, "05_dataset_chosen_1440", async () => {
  await page.getByTestId("dataset-option-WD-singer").click();
  await page.getByTestId("entity-search").waitFor({ timeout: 30_000 });
});
await shot(page, "06_entity_neighborhood_1440", async () => {
  await page.getByTestId("entity-search").click();
  await page.locator('[role="option"]').first().click();
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(600);
});
await shot(page, "07_candidates_before_selection_1440", async () => {
  await page.getByTestId("load-archived").click();
  await page.getByTestId("candidate-row").first().waitFor({ timeout: 45_000 });
});
await shot(page, "08_generation_evidence_1440", async () => {
  await page.getByTestId("candidate-row").first().click();
  await page.getByTestId("provenance").waitFor({ timeout: 30_000 });
});
await shot(page, "09_workflow_stepper_1440", async () => {
  await page.getByTestId("workflow-stepper").scrollIntoViewIfNeeded();
});
await shot(page, "10_graph_explorer_1440", async () => {
  await page.getByTestId("fullscreen-toggle").click();
  await page.waitForTimeout(400);
});
await shot(page, "11_back_to_workflow_1440", async () => {
  await page.getByTestId("fullscreen-toggle").click();
});
await shot(page, "12_structural_inspect_1440", async () => {
  await page.getByTestId("step-structural").click();
  await page.getByTestId("inspect-structural").waitFor();
});
await shot(page, "13_structural_result_1440", async () => {
  await page.getByTestId("inspect-structural").click();
  await page.waitForTimeout(400);
});
await shot(page, "14_semantic_simplified_1440", async () => {
  await page.getByTestId("step-semantic").click();
  await page.getByTestId("inspect-semantic").click();
  await page.waitForTimeout(400);
});
await shot(page, "15_interactive_validation_1440", async () => {
  await page.getByTestId("step-refinement").click();
  await page.waitForTimeout(400);
});
await shot(page, "16_graph_changes_1440", async () => {
  const accept = page.getByTestId("decide-accept");
  if (await accept.count()) await accept.click();
  await page.getByTestId("open-summary").click();
  await page.getByTestId("summary-view").waitFor({ timeout: 30_000 });
});
await shot(page, "17_evaluation_1440", async () => {
  await page.getByTestId("summary-back-review").click().catch(() => undefined);
  await page.getByTestId("nav-evaluation").click();
  await page.getByTestId("eval-outcome").waitFor({ timeout: 30_000 });
});
await shot(page, "18_scenario1_guided_1440", async () => {
  await page.goto(`${BASE}/icde?icde=1&scenario=1`);
  await page.getByTestId("guide-bar").waitFor({ timeout: 45_000 });
});
await shot(page, "19_scenario2_guided_1440", async () => {
  await page.goto(`${BASE}/icde?icde=1&scenario=2`);
  await page.getByTestId("guide-bar").waitFor({ timeout: 45_000 });
});

for (const s of sizes.filter((x) => x.name !== "1440")) {
  await page.setViewportSize({ width: s.w, height: s.h });
  await page.goto(`${BASE}/icde?icde=1`);
  await page.getByTestId("empty-start").waitFor({ timeout: 45_000 });
  await shot(page, `20_empty_${s.name}`);
  await page.goto(`${BASE}/icde?icde=1&scenario=1`);
  await page.getByTestId("guide-bar").waitFor({ timeout: 45_000 });
  await shot(page, `21_scenario1_${s.name}`);
}

await browser.close();
console.log("capture complete →", OUT);
