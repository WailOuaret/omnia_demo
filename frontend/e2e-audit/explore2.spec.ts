import { test, expect } from "@playwright/test";
const OUT = process.env.SHOT_DIR ?? "../docs/final-demo-redesign/final_audit_20261208/explore";
test("explore Moscow without selection", async ({ page }) => {
  await page.goto("/icde?icde=1");
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-WD-singer").click();
  await page.getByTestId("entity-search").fill("Q649");
  await page.getByTestId("entity-result-Q649").click();
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
  for (const st of ["structural", "semantic", "refinement"]) {
    await page.getByTestId("next-stage").first().click({ timeout: 20_000 });
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${OUT}/10_nosel_${st}.png` });
  }
  const btns = await page.locator("[data-testid]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")).filter((x) => x && /eval|summary|adapt|accept|reject|batch|review/i.test(x)));
  console.log("TESTIDS", JSON.stringify([...new Set(btns)]));
  await page.getByTestId("candidate-row").first().click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/11_refinement_selected.png` });
});
