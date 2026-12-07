import { expect, test, type Page } from "@playwright/test";

// Graph exploration release (G05–G08, G10, G14–G16 browser side). Real archive data (CoDEx-M, WD-singer).
const API = "/api/icde/archive/v1";

function gate(page: Page, baseURL: string) {
  const bad: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol === "data:" || u.protocol === "blob:") return;
    if (u.host !== new URL(baseURL).host) bad.push(`external ${u.href}`);
    if (u.pathname.startsWith("/api/") && !u.pathname.startsWith(API + "/")) bad.push(`forbidden ${u.pathname}`);
  });
  return bad;
}

async function observedNodes(page: Page): Promise<number> {
  const t = (await page.getByTestId("count-observed").textContent()) ?? "";
  return Number((t.match(/(\d+) observed nodes/) ?? [])[1] ?? NaN);
}

async function openEnglish(page: Page, mobile = false) {
  await page.goto("/icde?icde=1&dataset=CoDEx-M&explore=free");
  await expect(page.getByTestId("dataset-picker")).toBeVisible({ timeout: 60_000 });
  if (mobile) await page.getByTestId("mobile-explore").click(); // on small screens the explorer is a drawer
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("entity-search").fill("Q1860");
  await page.getByTestId("entity-result-Q1860").click();
  const node = page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]');
  await node.waitFor({ timeout: 60_000 });
  await expect.poll(() => observedNodes(page), { timeout: 30_000 }).toBe(60);
  return node;
}

test("G05/G06 exact-pair paged expansion of a hub merges pages; collapse and Back", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.url().includes(`${API}/datasets/CoDEx-M/expansion`) && !r.url().includes("preview")) bodies.push(r.postDataJSON());
  });
  const node = await openEnglish(page);
  await node.click({ button: "right" });
  await page.getByTestId("menu-preview").click();
  const dlg = page.getByTestId("expansion-preview");
  await expect(dlg).toBeVisible();
  await expect(page.getByTestId("expansion-summary")).toContainText("4,024 incident triple(s)", { timeout: 30_000 });
  await page.getByTestId("group-in-P1412").check();
  await expect(page.getByTestId("expansion-selected")).toContainText("3,928 triple(s)");
  await page.getByTestId("expansion-page-size").selectOption("48");
  await page.getByTestId("expansion-browse").click();
  await expect(page.getByTestId("expansion-page")).toContainText("Triples 1–48 of 3,928", { timeout: 30_000 });
  // browsing never changes the graph
  expect(await observedNodes(page)).toBe(60);
  await page.getByTestId("expansion-apply").click();
  await expect(page.getByTestId("expansion-message")).toContainText("Added", { timeout: 30_000 });
  await expect(page.getByTestId("expansion-page")).toContainText("Triples 49–96", { timeout: 30_000 });
  const afterOne = await observedNodes(page);
  expect(afterOne).toBeGreaterThan(60);
  await page.getByTestId("expansion-apply").click();
  await expect(page.getByTestId("expansion-page")).toContainText("Triples 97–144", { timeout: 30_000 });
  const afterTwo = await observedNodes(page);
  expect(afterTwo).toBeGreaterThan(afterOne); // pages accumulate, the owner's branch is not replaced
  expect(afterTwo).toBeLessThanOrEqual(192);
  // exact pair contract, never the legacy relations x direction product
  for (const b of bodies) {
    expect(b.groups).toEqual([{ relation: "P1412", direction: "in" }]);
    expect(b).not.toHaveProperty("exclude");
  }
  expect(bodies[0].cursor).toBeNull();
  expect(typeof bodies[1].cursor).toBe("string");
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
  // collapse removes only this owner's pages; Back restores them
  await node.click({ button: "right" });
  await page.getByTestId("menu-collapse").click();
  await expect.poll(() => observedNodes(page)).toBe(60);
  await page.getByTestId("view-back").click();
  await expect.poll(() => observedNodes(page)).toBe(afterTwo);
  expect(bad).toEqual([]);
});

test("G04 the +n badge and inspector show exact unshown counts that follow the drawn graph", async ({ page }) => {
  const node = await openEnglish(page);
  await node.click();
  const insp = page.getByTestId("node-inspector");
  await expect(insp).toContainText("relationships not drawn", { timeout: 30_000 });
  await expect(insp).toContainText(/drawn of 4,024/, { timeout: 30_000 });
  const before = await insp.textContent();
  const n = Number((before?.match(/(\d+) drawn of 4,024/) ?? [])[1]);
  expect(n).toBeGreaterThan(0);
  await expect(node.locator("button")).toHaveText(`+${4024 - n}`);
});

test("G14 dataset switch while the expansion dialog is open closes it; nothing stale is applied", async ({ page }) => {
  const node = await openEnglish(page);
  await page.route(`**${API}/datasets/CoDEx-M/expansion`, async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue().catch(() => undefined);
  });
  await node.click({ button: "right" });
  await page.getByTestId("menu-preview").click();
  await page.getByTestId("group-in-P1412").check({ timeout: 30_000 });
  await page.getByTestId("expansion-browse").click();
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-WD-singer").click();
  await expect(page.getByTestId("expansion-preview")).toBeHidden();
  await page.waitForTimeout(3000);
  await expect.poll(() => page.evaluate(() => document.querySelector(".icde-workspace")?.getAttribute("data-dataset"))).toBe("WD-singer");
  expect(await page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]').count()).toBe(0);
});

test("G15 keyboard: node menu by Shift+F10, Escape returns focus; dialog traps Tab and closes on Escape", async ({ page }) => {
  const node = await openEnglish(page);
  await node.focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByTestId("node-menu");
  await expect(menu).toBeVisible();
  await expect(page.getByTestId("menu-inspect")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("menu-preview")).toBeFocused();
  await page.keyboard.press("Enter");
  const dlg = page.getByTestId("expansion-preview");
  await expect(dlg).toBeVisible();
  for (let i = 0; i < 25; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="expansion-preview"]'))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
});

test("G15 mobile 390: expansion opens as a bottom sheet inside the viewport, no horizontal page scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const node = await openEnglish(page, true);
  await node.click({ button: "right" });
  await page.getByTestId("menu-preview").click();
  const box = await page.getByTestId("expansion-preview").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  expect(box!.y + box!.height).toBeLessThanOrEqual(845);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
});

test("G10 overlay comes from the archive per method and K; K=0 draws no optional candidate", async ({ page }) => {
  const overlays: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/candidate-overlay")) overlays.push(r.postDataJSON());
  });
  await page.goto("/icde?icde=1&scenario=1");
  await page.getByTestId("guide-next").click({ timeout: 45_000 });
  await expect(page.getByTestId("rule-evidence")).toBeVisible({ timeout: 45_000 });
  await expect.poll(() => overlays.length, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(overlays[overlays.length - 1].k).toBe(10);
  await page.getByTestId("graph-more").click();
  await page.getByTestId("overlay-k").selectOption("0");
  await expect.poll(() => overlays[overlays.length - 1]?.k).toBe(0);
  await expect(page.getByTestId("graph-counts")).toContainText("first 0 ranks", { timeout: 20_000 });
});

test("G16 session export is owner-only: the token travels in a header, never in a URL", async ({ page }) => {
  const exportReqs: { url: string; token: string | undefined }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/export")) exportReqs.push({ url: r.url(), token: r.headers()["x-session-token"] });
  });
  await page.goto("/icde?icde=1&scenario=2");
  await expect(page.getByTestId("session-panel")).toBeVisible({ timeout: 45_000 });
  const dl = page.waitForEvent("download");
  await page.getByTestId("session-more").locator("summary").click();
  await page.getByTestId("export-json").click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^omnia_icde_review_CoDEx-M_[0-9a-f]{8}\.json$/);
  expect(exportReqs).toHaveLength(1);
  expect(exportReqs[0].token).toBeTruthy();
  expect(exportReqs[0].url).not.toContain(exportReqs[0].token!);
  const sid = new URL(exportReqs[0].url).pathname.split("/")[5];
  const r = await page.request.get(`${API}/sessions/${sid}`);
  expect(r.status()).toBe(404); // another client without the token cannot read it
});
