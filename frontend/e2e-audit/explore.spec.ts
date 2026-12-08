import { test, expect } from "@playwright/test";
const OUT = process.env.SHOT_DIR ?? "../docs/final-demo-redesign/final_audit_20261208/explore";
test("explore Moscow", async ({ page }) => {
  await page.goto("/icde?icde=1");
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-WD-singer").click();
  await page.screenshot({ path: `${OUT}/01_get_started.png` });
  await page.getByTestId("entity-search").fill("Q649");
  await page.getByTestId("entity-result-Q649").click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/02_observed.png` });
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/03_generation.png` });
  await page.getByTestId("candidate-row").nth(1).click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/04_generation_selected.png` });
  for (const [i, st] of [[5, "structural"], [6, "semantic"], [7, "refinement"]] as const) {
    await page.getByTestId("next-stage").first().click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${OUT}/0${i}_${st}.png` });
  }
});
