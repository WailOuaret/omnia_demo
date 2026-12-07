/**
 * Supervisor MIMOSA-inspired redesign acceptance (progressive disclosure + paper terms).
 * Uses the live archive service — no scientific mocks.
 */
import { expect, test, type Page } from "@playwright/test";

const API = "/api/icde/archive/v1";
const FORBIDDEN = /(candidates\/live|structural\/(score|reproduce)|semantic\/run|ollama|\/adapt(ation\/reset)?$|\/jobs|pipeline|\/api\/icde\/v1\/)/;

function gate(page: Page, baseURL: string) {
  const bad: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol === "data:" || u.protocol === "blob:") return;
    if (u.host !== new URL(baseURL).host) bad.push(`external ${u.href}`);
    if (u.pathname.startsWith("/api/") && (!u.pathname.startsWith(API + "/") || FORBIDDEN.test(u.pathname))) bad.push(`forbidden ${u.pathname}`);
  });
  return bad;
}

async function selectDataset(page: Page, id: string) {
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId(`dataset-option-${id}`).click();
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 30_000 });
}

async function selectFirstSuggestion(page: Page) {
  const search = page.getByTestId("entity-search");
  await search.click();
  const opt = page.locator('[role="option"]').first();
  await expect(opt).toBeVisible({ timeout: 30_000 });
  await opt.click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
}

test("T01/T02 fresh entry is empty until dataset selection", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: /start/i }).click();
  await expect(page.getByText("Inspect missing triples.")).toBeVisible();
  await expect(page.getByText("Review proposed candidates and inspect the refinement experiments separately.")).toBeVisible();
  await page.getByRole("button", { name: /start demo/i }).click();
  await expect(page.getByTestId("empty-start")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("empty-start")).toContainText("Select a dataset to begin.");
  await expect(page.getByText("Why was this triple proposed?")).toHaveCount(0);
  await expect(page.getByTestId("candidate-list")).toHaveCount(0);
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  expect(bad).toEqual([]);
});

test("T03–T08 progressive disclosure to generation evidence", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await page.goto("/icde?icde=1");
  await expect(page.getByTestId("empty-start")).toBeVisible({ timeout: 45_000 });
  await selectDataset(page, "WD-singer");
  await expect(page.getByTestId("entity-search")).toBeVisible();
  await expect(page.getByText("Why was this triple proposed?")).toHaveCount(0);
  await selectFirstSuggestion(page);
  await expect(page.getByTestId("load-archived")).toBeVisible();
  await expect(page.getByTestId("candidate-row")).toHaveCount(0);
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("provenance")).toHaveCount(0);
  await page.getByTestId("candidate-row").first().click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("provenance")).toContainText("Why was this triple proposed?");
  expect(bad).toEqual([]);
});

test("T10/T11/T26 stepper terms and Graph Explorer", async ({ page }) => {
  await page.goto("/icde?icde=1&scenario=1");
  await expect(page.getByTestId("workflow-stepper")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("workflow-stepper")).toContainText("Structural Filtering");
  await expect(page.getByTestId("workflow-stepper")).toContainText("Interactive Validation");
  await expect(page.getByTestId("workflow-stepper")).toContainText("Step 1 of 4");
  await expect(page.getByTestId("fullscreen-toggle")).toContainText("Graph Explorer");
  await page.getByTestId("fullscreen-toggle").click();
  await expect(page.locator(".icde-workspace")).toHaveAttribute("data-expanded", "true");
  await page.getByTestId("fullscreen-toggle").click();
  await expect(page.locator(".icde-workspace")).toHaveAttribute("data-expanded", "false");
  await expect(page.getByText(/session'?s graph/i)).toHaveCount(0);
});

test("T14/T15 structural reveal and concise semantic panel", async ({ page }) => {
  await page.goto("/icde?icde=1&scenario=1");
  await expect(page.getByTestId("guide-text")).toBeVisible({ timeout: 45_000 });
  await page.getByTestId("guide-next").click();
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 45_000 });
  await page.getByTestId("step-structural").click();
  await expect(page.getByTestId("inspect-structural")).toBeVisible();
  await page.getByTestId("inspect-structural").click();
  await expect(page.getByTestId("structural-not-recorded").or(page.getByTestId("structural-record"))).toBeVisible();
  await page.getByTestId("step-semantic").click();
  await expect(page.getByTestId("inspect-semantic")).toBeVisible();
  await page.getByTestId("inspect-semantic").click();
  await expect(page.getByTestId("semantic-record").or(page.getByTestId("semantic-not-recorded"))).toBeVisible();
  await expect(page.getByText("What did the LLM assess?")).toHaveCount(0);
  await expect(page.getByText("Exact prompt and model")).toHaveCount(0);
  await expect(page.getByText("View recorded semantic examples")).toHaveCount(0);
  await expect(page.getByText("Raw response")).toHaveCount(0);
});

test("T21/T22 scenario titles match paper", async ({ page }) => {
  await page.goto("/icde?icde=1");
  await expect(page.getByTestId("dataset-picker")).toBeVisible({ timeout: 45_000 });
  await page.getByTestId("scenarios-menu").click();
  await expect(page.getByTestId("scenario-1")).toContainText("Exploring and Validating Missing Candidates");
  await expect(page.getByTestId("scenario-2")).toContainText("KG Refinement through User Feedback");
  await page.getByTestId("scenario-1").click();
  await expect(page.getByTestId("guide-bar")).toBeVisible({ timeout: 45_000 });
});
