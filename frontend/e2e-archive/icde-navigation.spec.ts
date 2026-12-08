/**
 * Navigation regression (2026-12-08): Back to a previous stage, browser Back/Forward, revisiting an earlier
 * stage and selecting a row there, Home and Start over. Runs against the local archive service + frontend.
 */
import { expect, test, type Page } from "@playwright/test";

const stageOf = (page: Page) => page.locator(".icde-workspace").getAttribute("data-stage");
const stepStatus = (page: Page, st: string) => page.getByTestId(`step-${st}`).getAttribute("data-status");

async function toCandidates(page: Page) {
  await page.goto("/icde?icde=1");
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-WD-singer").click();
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("entity-search").fill("Q414");
  await page.getByTestId("entity-result-Q414").click();
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
}

async function next(page: Page, expected: string) {
  await page.getByTestId("next-stage").first().click();
  await expect.poll(() => stageOf(page)).toBe(expected);
}

test("Back button, stepper and browser history move between stages without losing progress", async ({ page }) => {
  await toCandidates(page);
  await expect(page.getByTestId("prev-stage")).toHaveCount(0); // first stage: no Back
  await next(page, "structural");
  await next(page, "semantic");
  await next(page, "refinement");
  expect(new URL(page.url()).searchParams.get("stage")).toBe("refinement");

  // in-app Back: refinement -> semantic -> structural
  await page.getByTestId("prev-stage").first().click();
  await expect.poll(() => stageOf(page)).toBe("semantic");
  await page.getByTestId("prev-stage").first().click();
  await expect.poll(() => stageOf(page)).toBe("structural");
  // later stages stay reachable after going back
  await expect(page.getByTestId("step-refinement")).toBeEnabled();
  expect(await stepStatus(page, "semantic")).toBe("completed");

  // back to generation, select a row there: later stages must remain open
  await page.getByTestId("step-generation").click();
  await expect.poll(() => stageOf(page)).toBe("generation");
  await page.getByTestId("candidate-row").first().click();
  await expect(page.getByTestId("view-generation")).toBeVisible();
  await expect(page.getByTestId("step-semantic")).toBeEnabled();
  await expect(page.getByTestId("step-refinement")).toBeEnabled();
  await page.getByTestId("step-refinement").click();
  await expect.poll(() => stageOf(page)).toBe("refinement");

  // browser Back / Forward walk the stage history and stay inside the demo
  await page.goBack();
  await expect.poll(() => stageOf(page)).toBe("generation");
  await page.goBack();
  await expect.poll(() => stageOf(page)).toBe("structural");
  await page.goForward();
  await expect.poll(() => stageOf(page)).toBe("generation");
  await expect(page.getByTestId("candidate-row").first()).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/icde");
});

test("Reload on a later stage restores that stage for the linked entities", async ({ page }) => {
  await toCandidates(page);
  await next(page, "structural");
  await next(page, "semantic");
  await page.reload();
  await expect.poll(() => stageOf(page), { timeout: 60_000 }).toBe("semantic");
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
});

test("Start over returns to an empty workspace and Home returns to the landing page", async ({ page }) => {
  await toCandidates(page);
  await next(page, "structural");
  await page.getByTestId("start-over").click();
  const yes = page.getByTestId("start-over-yes");
  if (await yes.count()) await yes.click();
  await expect(page.getByTestId("dataset-picker")).toBeVisible();
  await expect(page.getByTestId("entity-search")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("dataset")).toBeNull();
  // a new exploration works after starting over
  await toCandidates(page);
  await page.getByTestId("home").click();
  await expect(page.getByTestId("icde-landing")).toBeVisible({ timeout: 30_000 });
  // the landing Start leads back to a working workspace
  await page.goBack();
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
});

test("Moscow (incoming-only candidates) is not empty with the default selected-entity scope", async ({ page }) => {
  await page.goto("/icde?icde=1");
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-WD-singer").click();
  await page.getByTestId("entity-search").fill("Q649");
  await page.getByTestId("entity-result-Q649").click();
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("candidates-empty")).toHaveCount(0);
});
