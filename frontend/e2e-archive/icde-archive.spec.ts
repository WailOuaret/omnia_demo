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
/** Open a deep-linked dataset, then pick the first suggested entity (no auto-seed). */
async function openDatasetWithEntity(page: Page, dataset = "WD-singer") {
  await page.goto(`/icde?icde=1&dataset=${encodeURIComponent(dataset)}`);
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("entity-search").click();
  const opt = page.locator('[role="option"]').first();
  await expect(opt).toBeVisible({ timeout: 30_000 });
  await opt.click();
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60_000 });
}
/** Guided scenarios live in the header menu. Scenario 1 opens on the original graph first; “Explore candidates” then selects the case. */
async function scenario(page: Page, n: 1 | 2) {
  await page.getByTestId("scenarios-menu").click();
  await page.getByTestId(`scenario-${n}`).click();
  if (n === 1) {
    await expect(page.getByTestId("guide-text")).toContainText("Choose an entity or explore its neighbours", { timeout: 45_000 });
    await page.getByTestId("guide-next").click();
  }
}

test("both scenarios run on recorded results only (no compute, legacy or external request)", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await page.goto("/icde?icde=1");
  await scenario(page, 1);
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("step-structural").click();
  await expect(page.getByTestId("view-structural")).toBeVisible();
  await page.getByTestId("inspect-structural").click();
  await page.getByTestId("step-semantic").click();
  await page.getByTestId("inspect-semantic").click();
  await expect(page.getByTestId("semantic-record")).toBeVisible({ timeout: 20_000 });
  await scenario(page, 2);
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
  await openDatasetWithEntity(page, "WD-singer");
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
  await page.goto("/icde?icde=1");
  await scenario(page, 1);
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  const pos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].map((n) => [n.getAttribute("data-id"), (n as HTMLElement).style.transform])));
  const before = await pos();
  for (const st of ["structural", "semantic", "refinement", "generation"]) await page.getByTestId(`step-${st}`).click();
  await page.waitForTimeout(500);
  const after = await pos();
  for (const k of Object.keys(before)) if (after[k]) expect(after[k], k).toBe(before[k]);
});

test("scenario query auto-starts guided flow on the original graph first", async ({ page }) => {
  await page.goto("/icde?icde=1&scenario=1");
  await expect(page.getByTestId("guide-text")).toContainText("Choose an entity or explore its neighbours", { timeout: 45_000 });
  expect(await attr(page, "data-dataset")).toBe("WD-singer");
  await expect(page.locator('[data-testid="icde-graph"] .react-flow__edge').first()).toBeVisible();
  expect(await page.getByTestId("candidate-row").count()).toBe(0); // no proposal before Explore candidates
  await page.getByTestId("guide-next").click();
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 45_000 });
});

test("free explore, overview, layer toggles and candidate server filters", async ({ page, request }) => {
  await openDatasetWithEntity(page, "WD-singer");
  await page.getByTestId("free-explore").click();
  await page.getByTestId("graph-more").click();
  await page.getByTestId("graph-explore").getByRole("radio", { name: "Hub overview" }).click();
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60_000 });
  await expect(page.getByTestId("graph-legend")).toBeVisible();
  const legendBtn = page.getByTestId("graph-legend").getByRole("button").first();
  await legendBtn.click();
  await expect(legendBtn).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("graph-more").click();
  await page.getByTestId("graph-explore").getByRole("radio", { name: "Selected entities" }).click();
  await scenario(page, 1);
  await expect(page.getByTestId("candidate-filters")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Membership filter").selectOption("both");
  await expect(page.getByTestId("candidate-counts")).toContainText(/top-ranked candidates?/, { timeout: 20_000 });
  const ov = await (await request.post(`${API}/datasets/CoDEx-M/overview`, { data: { hub_count: 10, node_cap: 30, edge_cap: 60 } })).json();
  expect(ov.mode).toBe("overview");
  expect(ov.counts.displayed_nodes).toBeLessThanOrEqual(30);
});

test("all ten datasets are VERIFIED and open without mixing", async ({ page, request }) => {
  const cat = await (await request.get(`${API}/datasets`)).json();
  expect(cat.datasets).toHaveLength(10);
  for (const d of cat.datasets) {
    expect(d.availability.integrity.status, d.id).toBe("VERIFIED");
  }
  await page.goto("/icde?icde=1&dataset=WD-singer");
  await expect(page.getByTestId("dataset-picker")).toBeVisible({ timeout: 60_000 });
  for (const ds of ["NELL23K", "CoDEx-M", "CoDEx-L"]) {
    await page.getByTestId("dataset-picker").click();
    await page.getByTestId(`dataset-option-${ds}`).click();
    await expect.poll(() => attr(page, "data-dataset"), { timeout: 60_000 }).toBe(ds);
    await expect.poll(() => attr(page, "data-session-dataset"), { timeout: 60_000 }).toBe(ds);
  }
  await scenario(page, 2);
  await page.getByTestId("tray-adaptation").click();
  await expect(page.getByTestId("record-ap").or(page.getByTestId("adaptation-empty"))).toBeVisible({ timeout: 30_000 });
});

test("cover routes into icde without research hosts", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: /Start Knowledge Completion/i }).click();
  await page.getByRole("button", { name: /Start demo/i }).click();
  await expect(page).toHaveURL(/\/icde/, { timeout: 15_000 });
  expect(bad.filter((x) => x.startsWith("external") || x.startsWith("forbidden"))).toEqual([]);
});
