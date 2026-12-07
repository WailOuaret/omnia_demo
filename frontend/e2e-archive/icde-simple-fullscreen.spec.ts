import { expect, test, type Page } from "@playwright/test";

// Simple demo release (U03/U04 full screen, U07 stale region, U13–U16 completion summary, U18 mobile, U20 network).
// Real archive data only (WD-singer guided case, CoDEx-M review). Nothing is generated or scored.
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
const ws = (page: Page) => page.locator(".icde-workspace");
const graphNodes = (page: Page) => page.locator('[data-testid="icde-graph"] .react-flow__node');
const positions = (page: Page) =>
  page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].map((n) => [n.getAttribute("data-id"), (n as HTMLElement).style.transform])));
const zoomOf = (page: Page) =>
  page.evaluate(() => {
    const t = (document.querySelector('[data-testid="icde-graph"] .react-flow__viewport') as HTMLElement | null)?.style.transform ?? "";
    return Number((t.match(/scale\(([\d.]+)\)/) ?? [])[1] ?? NaN);
  });
const viewportOf = (page: Page) => page.evaluate(() => (document.querySelector('[data-testid="icde-graph"] .react-flow__viewport') as HTMLElement | null)?.style.transform ?? "");

/** Scenario 1 up to the selected recorded case (original graph first, then Explore candidates). */
async function scenarioOneCase(page: Page) {
  await page.goto("/icde?icde=1&scenario=1");
  await expect(page.getByTestId("guide-text")).toContainText("Choose an entity or explore its neighbours", { timeout: 60_000 });
  await page.getByTestId("guide-next").click();
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 45_000 });
  await graphNodes(page).first().waitFor();
  await page.waitForTimeout(600);
}

test("U03/U04 full screen keeps the same mounted graph: positions, drag, pan, zoom, stage switches and Escape", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await scenarioOneCase(page);
  // mark the DOM nodes: a remount would drop the marks
  await page.evaluate(() => document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node').forEach((n) => ((n as HTMLElement).dataset.mark = "kept")));
  const before = await positions(page);
  const zoom0 = await zoomOf(page);
  const toggle = page.getByTestId("fullscreen-toggle");
  await toggle.click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  const box = await ws(page).boundingBox();
  expect(box!.x).toBeLessThanOrEqual(1);
  expect(box!.y).toBeLessThanOrEqual(1);
  expect(box!.width).toBeGreaterThanOrEqual(1438);
  expect(box!.height).toBeGreaterThanOrEqual(898);
  expect(await page.locator('[data-testid="icde-graph"] .react-flow__node[data-mark="kept"]').count()).toBe(Object.keys(before).length);
  expect(await positions(page)).toEqual(before); // never re-laid out on entering
  expect(await zoomOf(page)).toBeCloseTo(zoom0, 5); // zoom kept, translation adjusted for the larger canvas

  // drag one node and pan the canvas while full screen
  const moved = graphNodes(page).first();
  const id = await moved.getAttribute("data-id");
  const mb = await moved.boundingBox();
  await page.mouse.move(mb!.x + mb!.width / 2, mb!.y + mb!.height / 2);
  await page.mouse.down();
  await page.mouse.move(mb!.x + mb!.width / 2 + 90, mb!.y + mb!.height / 2 + 50, { steps: 8 });
  await page.mouse.up();
  const dragged = (await positions(page))[id!];
  expect(dragged).not.toBe(before[id!]);
  const pane = await page.locator('[data-testid="icde-graph"] .react-flow__pane').boundingBox();
  const vp0 = await viewportOf(page);
  await page.mouse.move(pane!.x + pane!.width - 30, pane!.y + pane!.height - 30);
  await page.mouse.down();
  await page.mouse.move(pane!.x + pane!.width - 130, pane!.y + pane!.height - 80, { steps: 8 });
  await page.mouse.up();
  expect(await viewportOf(page)).not.toBe(vp0);

  // every stage works inside full screen, without remounting the graph
  for (const st of ["structural", "semantic", "refinement", "generation"]) {
    await page.getByTestId(`step-${st}`).click();
    await expect(ws(page)).toHaveAttribute("data-stage", st);
    await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  }
  expect(await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${id}"][data-mark="kept"]`).count()).toBe(1);

  // Escape exits (CSS fallback is always available) and focus returns to the trigger
  await page.keyboard.press("Escape");
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
  await expect(toggle).toBeFocused();
  expect((await positions(page))[id!]).toBe(dragged);
  expect(await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${id}"][data-mark="kept"]`).count()).toBe(1);
  // re-enter: same positions again
  await toggle.click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  expect((await positions(page))[id!]).toBe(dragged);
  await page.getByTestId("fullscreen-toggle").click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden"); // scroll lock released
  expect(bad).toEqual([]);
});

async function openDatasetWithEntity(page: Page, dataset: string) {
  await page.goto(`/icde?icde=1&dataset=${encodeURIComponent(dataset)}&explore=free`);
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("entity-search").click();
  const opt = page.locator('[role="option"]').first();
  await expect(opt).toBeVisible({ timeout: 30_000 });
  await opt.click();
  await graphNodes(page).first().waitFor({ timeout: 60_000 });
}

test("U03 Escape closes an open dialog first, then leaves full screen; drawers open on demand", async ({ page }) => {
  await openDatasetWithEntity(page, "CoDEx-M");
  await page.getByTestId("fullscreen-toggle").click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  await expect(page.getByTestId("explorer")).toBeHidden(); // drawers start closed
  await page.getByTestId("x-explorer").click();
  await expect(page.getByTestId("explorer")).toBeVisible();
  await page.getByTestId("x-explorer").click();
  await graphNodes(page).first().click({ button: "right" });
  await page.getByTestId("menu-preview").click();
  await expect(page.getByTestId("expansion-preview")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("expansion-preview")).toBeHidden();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
});

test("U07 a changed region is marked stale and never counted until Update candidates", async ({ page }) => {
  await openDatasetWithEntity(page, "WD-singer");
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-counts")).toBeVisible({ timeout: 30_000 });
  const first = await page.getByTestId("candidate-counts").innerText();
  await expect(page.getByTestId("stale-region")).toHaveCount(0);
  // Use selected nodes: Ctrl-click two nodes, then use them as the region
  await page.getByTestId("fit").click();
  await page.waitForTimeout(400);
  await graphNodes(page).nth(1).click({ modifiers: ["Control"] });
  await graphNodes(page).nth(2).click({ modifiers: ["Control"] });
  await expect(page.getByTestId("selection-badge")).toContainText("2 nodes selected");
  await page.getByTestId("use-selected").click();
  await expect(page.getByTestId("stale-region")).toBeVisible();
  await expect(page.getByTestId("candidate-counts")).toHaveText(first); // old counts are labelled stale, not replaced silently
  const req = page.waitForRequest((r) => r.url().includes("/candidates") && r.method() === "POST");
  await page.getByTestId("stale-update").click();
  const body = (await req).postDataJSON();
  expect(body.entities.length).toBe(2);
  await expect(page.getByTestId("stale-region")).toHaveCount(0);
});

test("U13–U16 completion summary: exact server counts, side by side, differences, tabs, reveal and export", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await scenarioOneCase(page);
  await page.getByTestId("step-refinement").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("session-counts")).toContainText("1 relationship(s) added", { timeout: 20_000 });
  const resp = page.waitForResponse((r) => r.url().includes("/comparison-summary") && r.status() === 200);
  await page.getByTestId("open-summary").click();
  const sum = await (await resp).json();
  await expect(page.getByTestId("summary-view")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your graph completion" })).toBeVisible();
  await expect(page.getByTestId("summary-meta")).toContainText(sum.population_text);
  // cards reconcile with the exact server sets (never with what is drawn)
  const num = (x: number | null) => (x === null ? "not available" : x.toLocaleString("en-US"));
  await expect(page.getByTestId("summary-card-omnia-value")).toHaveText(num(sum.methods.A0.total));
  await expect(page.getByTestId("summary-card-plus-value")).toHaveText(num(sum.methods.V1.total));
  await expect(page.getByTestId("summary-card-added-value")).toHaveText("1");
  expect(sum.session.unique_added).toBe(1);
  expect(sum.methods.A0.total).toBe(sum.sets.both + sum.sets.omnia_only);
  expect(sum.methods.V1.total).toBe(sum.sets.both + sum.sets.omnia_plus_only);
  await expect(page.getByTestId("summary-card-observed")).toContainText("Observed triples in this view");
  // default: original vs refined, side by side; only the refined pane has the accepted edge
  await expect(page.getByTestId("summary-graph")).toHaveAttribute("data-compare", "original-vs-refined");
  await expect(page.getByTestId("summary-left")).toBeVisible();
  await expect(page.getByTestId("summary-right")).toBeVisible();
  // the two panes share one camera: panning the left pane moves the right pane identically
  const vpOf = (pane: string) => page.evaluate((p) => (document.querySelector(`[data-testid="${p}"] .react-flow__viewport`) as HTMLElement | null)?.style.transform ?? "", pane);
  const lp = await page.locator('[data-testid="summary-left"] .react-flow__pane').boundingBox();
  await page.mouse.move(lp!.x + lp!.width - 20, lp!.y + lp!.height - 20);
  await page.mouse.down();
  await page.mouse.move(lp!.x + lp!.width - 120, lp!.y + lp!.height - 70, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await vpOf("summary-right")) === (await vpOf("summary-left"))).toBe(true);
  // differences only changes the drawing, never the counts
  const counts = await page.getByTestId("summary-cards").innerText();
  await page.getByTestId("summary-diff").check();
  expect(await page.getByTestId("summary-cards").innerText()).toBe(counts);
  // new relationships tab lists exactly the session addition; reveal it
  await expect(page.getByTestId("summary-tab-added")).toContainText("(1)");
  await expect(page.getByTestId("summary-row")).toHaveCount(1);
  await page.getByTestId("summary-row").first().click();
  await expect(page.getByTestId("summary-row-detail")).toContainText("Your decision: accept");
  // method comparison and its chart / table alternative
  await page.getByTestId("summary-compare").getByRole("radio", { name: /Compare OMNIA/ }).click();
  await expect(page.getByTestId("summary-graph")).toHaveAttribute("data-compare", "omnia-vs-plus");
  await expect(page.getByTestId("summary-chart")).toBeVisible();
  await page.getByTestId("summary-chart-toggle").click();
  await expect(page.getByTestId("summary-chart-table")).toContainText("OMNIA+");
  // the chart is never labelled as accuracy / recall / facts recovered (the section only says it is NOT accuracy)
  await expect(page.locator("#summary-chart-title")).not.toContainText(/accuracy|recall|facts recovered/i);
  await expect(page.getByTestId("summary-chart-table")).not.toContainText(/accuracy|recall|facts recovered/i);
  await page.getByTestId("summary-tab-omnia_plus_only").click();
  await expect(page.getByTestId("summary-tab-omnia_plus_only")).toContainText(`(${num(sum.sets.omnia_plus_only)})`);
  // full screen works on the summary too
  await page.getByTestId("summary-fullscreen").click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
  // owner-only regional diff export (token in a header, never in the URL)
  const exp = page.waitForRequest((r) => r.url().includes("/comparison-export"));
  const dl = page.waitForEvent("download");
  await page.getByTestId("summary-export-json").click();
  const r = await exp;
  expect(r.headers()["x-session-token"]).toBeTruthy();
  expect(r.url()).not.toContain(r.headers()["x-session-token"]);
  expect((await dl).suggestedFilename()).toMatch(/^omnia_icde_regional_diff_WD-singer_[0-9a-f]{8}\.json$/);
  // back to review keeps the session
  await page.getByTestId("summary-back-review").click();
  await expect(ws(page)).toHaveAttribute("data-page", "workspace");
  await expect(page.getByTestId("decision-bar")).toContainText("current: accept");
  expect(bad).toEqual([]);
});

test("U18 mobile 390: graph first, full screen and the summary stay inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await scenarioOneCase(page);
  await page.getByTestId("fullscreen-toggle").click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
  await page.getByTestId("fullscreen-toggle").click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
  await page.getByTestId("step-refinement").click();
  await page.getByTestId("mobile-inspect").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("open-summary")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("open-summary").click();
  await expect(page.getByTestId("summary-cards")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("summary-card-added-value")).toHaveText("1", { timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
});

test("U01 deep link, reload and back/forward keep dataset and stage; no session token in the URL", async ({ page }) => {
  // deep link + reload restore dataset and stage
  await page.goto("/icde?icde=1&dataset=CoDEx-M&stage=structural");
  await expect(ws(page)).toHaveAttribute("data-dataset", "CoDEx-M", { timeout: 60_000 });
  await expect(ws(page)).toHaveAttribute("data-stage", "structural");
  await page.getByTestId("step-semantic").click();
  await expect(page).toHaveURL(/stage=semantic/);
  await page.reload();
  await expect(ws(page)).toHaveAttribute("data-stage", "semantic", { timeout: 60_000 });
  await expect(ws(page)).toHaveAttribute("data-dataset", "CoDEx-M");
  expect(page.url()).not.toMatch(/token|session/i);
  // cover → Get Started → Start demo, then browser back / forward
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: /Start Knowledge Completion/i }).click();
  await page.getByRole("button", { name: /Start demo/i }).click();
  await expect(page).toHaveURL(/\/icde/, { timeout: 15_000 });
  await expect(page.getByTestId("empty-start")).toBeVisible({ timeout: 60_000 });
  await expect(ws(page)).toHaveAttribute("data-dataset", "", { timeout: 60_000 });
  await page.goBack();
  await expect(page).toHaveURL(/\/paper-demo/, { timeout: 15_000 });
  await page.goForward();
  await expect(page).toHaveURL(/\/icde/, { timeout: 15_000 });
  await expect(page.getByTestId("empty-start")).toBeVisible({ timeout: 60_000 });
  // the summary page is never restored from a URL (it needs a confirmed region); no session identity in links
  expect(page.url()).not.toMatch(/token|session/i);
});
