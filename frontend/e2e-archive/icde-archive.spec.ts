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
const attr = (page: Page, a: string) => page.evaluate((n) => document.querySelector(".icde-workspace")?.getAttribute(n) ?? "", a);

test("both scenarios run on recorded results only (no compute, legacy or external request)", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await page.goto("/icde?icde=1&dataset=WD-singer");
  await page.getByTestId("scenario-1").click();
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("step-structural").click();
  await expect(page.getByTestId("view-structural")).toBeVisible();
  await page.getByTestId("step-semantic").click();
  await expect(page.getByTestId("semantic-record")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("scenario-2").click();
  await expect(page.getByTestId("session-panel")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tray-adaptation").click();
  await expect(page.getByTestId("record-ap")).toContainText("→", { timeout: 30_000 });
  await page.getByTestId("nav-evaluation").click();
  await expect(page.getByTestId("eval-outcome")).toContainText("10 matched");
  expect(bad).toEqual([]);
});

test("direct compute requests to the service are refused", async ({ request }) => {
  for (const p of [`${API}/datasets/WD-singer/candidates/live`, `${API}/datasets/WD-singer/semantic/run`, `${API}/sessions/0123456789abcdef/adapt`, "/api/icde/v1/health"]) {
    const r = await request.post(p, { data: {} });
    expect(r.status(), p).toBe(410);
  }
  const h = await (await request.get(`${API}/health`)).json();
  expect(h.mode).toBe("archive");
  expect(h.loaded_research_or_model_modules).toEqual([]);
});

test("delayed answers for an earlier dataset never overwrite the last choice", async ({ page }) => {
  await page.goto("/icde?icde=1&dataset=WD-singer");
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60_000 });
  await page.route(`**${API}/datasets/NELL23K/**`, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => undefined);
  });
  for (const ds of ["NELL23K", "CoDEx-S"]) {
    await page.getByTestId("dataset-picker").click();
    await page.getByTestId(`dataset-option-${ds}`).click();
  }
  await page.waitForTimeout(2500);
  expect(await attr(page, "data-dataset")).toBe("CoDEx-S");
  await expect.poll(() => attr(page, "data-session-dataset")).toBe("CoDEx-S");
});

test("graph positions are stable across stages", async ({ page }) => {
  await page.goto("/icde?icde=1&dataset=WD-singer");
  await page.getByTestId("scenario-1").click();
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  const pos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].map((n) => [n.getAttribute("data-id"), (n as HTMLElement).style.transform])));
  const before = await pos();
  for (const st of ["structural", "semantic", "refinement", "generation"]) await page.getByTestId(`step-${st}`).click();
  await page.waitForTimeout(500);
  const after = await pos();
  for (const k of Object.keys(before)) if (after[k]) expect(after[k], k).toBe(before[k]);
});
