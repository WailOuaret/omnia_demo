import { expect, test, type Page } from "@playwright/test";

/**
 * SUPERSEDED (2026-12-08 final audit): overlaps `e2e-audit` and still assumes pre-audit UI details.
 * Scientific / stage / accept-reject coverage lives in `frontend/e2e-audit/final-audit.spec.ts`.
 * Keep for history; do not extend. Navigation-only checks remain in `icde-navigation.spec.ts`.
 */
test.skip(true, "Superseded by frontend/e2e-audit (final audit 2026-12-08).");

const API = "/api/icde/archive/v1";
const NELL_CHAIN = ["concept_agriculturalproduct_flowers", "concept:agriculturalproducttoattractinsect", "concept_insect_insects"];
const attr = (page: Page, a: string) => page.evaluate((n) => document.querySelector(".icde-workspace")?.getAttribute(n) ?? "", a);
const positions = (page: Page) =>
  page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].map((n) => [n.getAttribute("data-id"), (n as HTMLElement).style.transform])));

async function openWorkspace(page: Page) {
  await page.goto("/icde?icde=1");
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
}
async function pickDataset(page: Page, ds: string) {
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId(`dataset-option-${ds}`).click();
}
async function openEnglish(page: Page) {
  await openWorkspace(page);
  await pickDataset(page, "CoDEx-M");
  await page.getByTestId("entity-search").fill("Q1860");
  await page.getByTestId("entity-result-Q1860").click();
  const node = page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]');
  await node.waitFor({ timeout: 60_000 });
  return node;
}

async function completeStructural(page: Page) {
  const inspect = page.getByTestId("inspect-structural");
  if (await inspect.count()) {
    try { if (await inspect.isVisible({ timeout: 500 })) await inspect.click(); } catch { /* already resolved */ }
  }
  await expect(page.getByTestId("structural-record").or(page.getByTestId("structural-skipped")).or(page.getByTestId("structural-not-recorded"))).toBeVisible({ timeout: 15_000 });
}
async function completeSemantic(page: Page) {
  const inspect = page.getByTestId("inspect-semantic");
  if (await inspect.count()) {
    try { if (await inspect.isVisible({ timeout: 500 })) await inspect.click(); } catch { /* already resolved */ }
  }
  await expect(page.getByTestId("semantic-record").or(page.getByTestId("semantic-skipped")).or(page.getByTestId("semantic-not-recorded"))).toBeVisible({ timeout: 15_000 });
}


test("R01 node positions are identical across the four stages", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("icde-graph")).toHaveAttribute("data-camera", "settled");
  const before = await positions(page);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toBeVisible({ timeout: 20_000 });
  for (const st of ["semantic", "structural", "generation"]) await page.getByTestId(`step-${st}`).click();
  await expect(page.locator(".icde-workspace")).toHaveAttribute("data-stage", "generation");
  const after = await positions(page);
  for (const k of Object.keys(before)) if (after[k]) expect(after[k], k).toBe(before[k]);
});

test("R11 a dragged node stays where it is dropped; a second entity joins the selection; no edge is drawn twice", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await expect(page.getByTestId("icde-graph")).toHaveAttribute("data-camera", "settled", { timeout: 60_000 });
  const nodes = page.locator('[data-testid="icde-graph"] .react-flow__node');
  const other = nodes.filter({ hasNot: page.locator(`[data-id="${NELL_CHAIN[0]}"]`) });
  const dragged = (await other.nth(2).getAttribute("data-id"))!;
  const before = await positions(page);
  // drag by the mouse: only that node moves, and it keeps its new place through the workflow
  const box = (await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${dragged}"]`).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  const moved = await positions(page);
  expect(moved[dragged]).not.toBe(before[dragged]);
  for (const k of Object.keys(before)) if (k !== dragged) expect(moved[k], k).toBe(before[k]);
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("next-stage").click();
  expect((await positions(page))[dragged]).toBe(moved[dragged]);
  // every edge is drawn once
  const ids = await page.locator('[data-testid="icde-graph"] .react-flow__edge').evaluateAll((es) => es.map((e) => e.getAttribute("data-id")));
  expect(new Set(ids).size).toBe(ids.length);
  // back in Candidate Generation, a second entity is added to the selection from its menu
  await page.getByTestId("step-generation").click();
  const second = (await other.nth(4).getAttribute("data-id"))!;
  await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${second}"]`).click({ button: "right" });
  await page.getByTestId("menu-seed").click();
  await expect(page.locator(".icde-workspace")).toHaveAttribute("data-seeds", `${NELL_CHAIN[0]},${second}`);
  await expect(page.getByTestId("instruction")).toHaveText("The graph selection has changed.");
});

test("R12 reviews stay with their dataset: switching away and back reopens the same session, with a clean workspace", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.", { timeout: 20_000 });
  const reviewed = await attr(page, "data-session-revision");
  expect(reviewed).toMatch(/^[0-9a-f]+:[1-9]\d*$/);
  await pickDataset(page, "WD-singer");
  await expect.poll(() => attr(page, "data-session-dataset")).toBe("WD-singer");
  expect(await attr(page, "data-session-revision")).not.toBe(reviewed);
  await pickDataset(page, "NELL23K");
  await expect.poll(() => attr(page, "data-session-dataset")).toBe("NELL23K");
  expect(await attr(page, "data-session-revision")).toBe(reviewed); // the same session, decision included
  // the dataset reopens clean: no entity, no candidate, generation stage
  expect(await attr(page, "data-seeds")).toBe("");
  expect(await attr(page, "data-selected")).toBe("");
  await expect(page.locator(".icde-workspace")).toHaveAttribute("data-stage", "generation");
});

/** Ids of the nodes whose box is not entirely on the given canvas. */
const cutOff = (page: Page, pane: string) =>
  page.evaluate((p) => {
    const c = document.querySelector(`[data-testid="${p}"]`)!.getBoundingClientRect();
    return [...document.querySelectorAll(`[data-testid="${p}"] .react-flow__node`)]
      .filter((n) => {
        const r = n.getBoundingClientRect();
        return r.left < c.left - 0.5 || r.top < c.top - 0.5 || r.right > c.right + 0.5 || r.bottom > c.bottom + 0.5;
      })
      .map((n) => n.getAttribute("data-id"));
  }, pane);
const cameraOf = (page: Page, pane: string) =>
  page.evaluate((p) => (document.querySelector(`[data-testid="${p}"] .react-flow__viewport`) as HTMLElement | null)?.style.transform ?? "", pane);
const zoomOf = async (page: Page, pane: string) => Number((await cameraOf(page, pane)).match(/scale\(([\d.]+)\)/)?.[1] ?? NaN);
/** The graph point at the centre of a canvas, and the zoom (a resize keeps both; a framing changes them). */
const centreOf = (page: Page, pane: string) =>
  page.evaluate((p) => {
    const el = document.querySelector(`[data-testid="${p}"]`) as HTMLElement;
    const m = ((el.querySelector(".react-flow__viewport") as HTMLElement).style.transform).match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/)!;
    const [x, y, zoom] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return { gx: Math.round((el.clientWidth / 2 - x) / zoom), gy: Math.round((el.clientHeight / 2 - y) / zoom), zoom };
  }, pane);

test("R13 the first framing of a region includes its candidate triples; a camera the user moved stays put", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);
  await pickDataset(page, "CoDEx-M");
  await page.getByTestId("entity-search").fill("James LaBrie");
  await page.getByTestId("entity-result-Q296039").click();
  const graph = page.getByTestId("icde-graph");
  await expect(graph).toHaveAttribute("data-camera", "settled", { timeout: 60_000 });
  await page.getByTestId("load-archived").click();
  // the endpoints of both candidate triples (United States of America, Atlantic Records) arrive after the observed
  // graph was framed; the region is framed again, so the entity and both triples are drawn whole without a camera
  // action by the user
  await expect(page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q30"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q202440"]')).toBeVisible();
  await expect
    .poll(async () => (await cutOff(page, "icde-graph")).filter((id) => ["Q296039", "Q30", "Q202440"].includes(id!)), { timeout: 10_000 })
    .toEqual([]);
  await expect(graph).toHaveAttribute("data-camera", "settled");
  // a camera the user moved is left where it is when the next region's candidate triples arrive
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await expect(page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${NELL_CHAIN[0]}"]`)).toBeVisible({ timeout: 60_000 });
  await expect(graph).toHaveAttribute("data-camera", "settled");
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400); // zoom in by the wheel
  await expect.poll(async () => zoomOf(page, "icde-graph")).toBeGreaterThan(1.2);
  await page.waitForTimeout(400);
  const placed = await centreOf(page, "icde-graph");
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).waitFor({ timeout: 60_000 });
  await expect(page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${NELL_CHAIN[2]}"]`)).toHaveCount(1);
  await page.waitForTimeout(1200);
  // the candidate list below the graph makes the canvas shorter: the same point stays at the centre, same zoom
  expect(await centreOf(page, "icde-graph")).toEqual(placed);
});

test("R14 the refinement comparison opens on the added triple at a readable zoom; Fit graph shows the whole region", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.", { timeout: 20_000 });
  await page.getByTestId("open-summary").click();
  await expect(page.getByTestId("summary-right").locator(".react-flow__edge.icde-edge-added")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByTestId("summary-left")).toHaveAttribute("data-camera", "settled");
  // both endpoints of the added triple are drawn whole in both panes, at a zoom where labels stay readable
  for (const pane of ["summary-left", "summary-right"]) {
    const cut = await cutOff(page, pane);
    for (const id of [NELL_CHAIN[0], NELL_CHAIN[2]]) expect(cut, `${id} in ${pane}`).not.toContain(id);
  }
  expect(await zoomOf(page, "summary-left")).toBeGreaterThanOrEqual(0.9);
  expect(await cameraOf(page, "summary-right")).toBe(await cameraOf(page, "summary-left"));
  // the rest of the region is one click away, and the notice says how much of it is outside the view
  const notice = page.getByTestId("summary-left").getByRole("button", { name: /^\d+ nodes? outside view · Fit graph$/ });
  await expect(notice).toBeVisible();
  await page.getByTestId("summary-fit").click();
  await expect.poll(() => cutOff(page, "summary-left"), { timeout: 10_000 }).toEqual([]);
  await expect(notice).toHaveCount(0);
});

test("R15 a new visit starts clean and offers the earlier review; resuming is explicit and a lost review is reported", async ({ page, context }) => {
  // first visit: one decision on NELL23K
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.", { timeout: 20_000 });
  const first = await attr(page, "data-session-revision");
  // a new tab of the same browser: a clean workspace and a new review; the earlier one is only offered
  const tab = await context.newPage();
  await openWorkspace(tab);
  await pickDataset(tab, "NELL23K");
  await expect(tab.getByTestId("resume-offer")).toHaveText("This browser kept your earlier review of NELL23K. Resume earlier review", { timeout: 30_000 });
  await expect.poll(() => attr(tab, "data-session-revision")).toMatch(/^[0-9a-f]+:0$/);
  expect((await attr(tab, "data-session-revision")).split(":")[0]).not.toBe(first.split(":")[0]);
  expect(await attr(tab, "data-seeds")).toBe("");
  await tab.getByTestId("resume-review").click();
  await expect.poll(() => attr(tab, "data-session-revision")).toBe(first);
  await expect(tab.getByTestId("resume-offer")).toHaveCount(0);
  expect(await attr(tab, "data-seeds")).toBe(""); // decisions come back, not the old graph or selection
  await tab.close();
  // a review the archive no longer accepts (here: a wrong credential) is never shown as resumed
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("omnia.icde.v31.last.")) localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), token: "not-the-owner" }));
  });
  const third = await context.newPage();
  await openWorkspace(third);
  await pickDataset(third, "NELL23K");
  await third.getByTestId("resume-review").click();
  await expect(third.getByTestId("notice")).toContainText("The earlier review could not be resumed. This is a new review.", { timeout: 30_000 });
  await expect(third.getByTestId("resume-offer")).toHaveCount(0);
  expect((await attr(third, "data-session-revision")).split(":")[0]).not.toBe(first.split(":")[0]);
});

test("R02 all ten datasets are VERIFIED and open without mixing; missing coverage is stated", async ({ page, request }) => {
  const cat = await (await request.get(`${API}/datasets`)).json();
  expect(cat.datasets.map((d: { id: string }) => d.id).sort()).toEqual(["CoDEx-L", "CoDEx-M", "CoDEx-S", "FB15K-237", "FB15K-237-10", "FB15K-237-20", "FB15K-237-50", "NELL23K", "WD-singer", "WN18RR"]);
  await openWorkspace(page);
  for (const d of cat.datasets as { id: string }[]) {
    await pickDataset(page, d.id);
    await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => attr(page, "data-dataset"), { timeout: 60_000 }).toBe(d.id);
    await expect.poll(() => attr(page, "data-session-dataset"), { timeout: 60_000 }).toBe(d.id);
    await expect(page.getByTestId("dataset-picker")).toContainText(d.id);
  }
  // missing coverage is stated, never hidden: CoDEx-L has no recorded structural or semantic track (S7 files absent)
  await pickDataset(page, "CoDEx-L");
  await expect.poll(() => attr(page, "data-dataset"), { timeout: 60_000 }).toBe("CoDEx-L");
  await page.getByTestId("about").click();
  await page.getByTestId("about-panel").getByText("Recorded data for CoDEx-L").click();
  const details = page.getByTestId("dataset-details");
  await expect(details.locator("li", { hasText: "Structural scores (TransE)" })).toContainText("not recorded");
  await expect(details.locator("li", { hasText: "Semantic checks (LLM)" })).toContainText("not recorded");
  await expect(details.locator("li", { hasText: "Recorded candidates (OMNIA and OMNIA+)" })).toContainText("recorded");
  await expect(details).toContainText("Missing recorded files: S7_adaptive/COMPLETE.json");
});

test("R03 a dataset switch closes the expansion dialog and discards its late answers", async ({ page }) => {
  const node = await openEnglish(page);
  await node.click({ button: "right" });
  await page.getByTestId("menu-preview").click();
  await page.getByTestId("group-in-P1412").check({ timeout: 30_000 });
  const late = { held: 0, answered: 0 };
  await page.route(`**${API}/datasets/CoDEx-M/expansion**`, async (route) => {
    late.held += 1;
    await new Promise((r) => setTimeout(r, 1500)); // the page answer arrives after the dataset switch
    await route.continue().catch(() => undefined);
    late.answered += 1;
  });
  await page.getByTestId("expansion-browse").click();
  await expect.poll(() => late.held).toBeGreaterThan(0);
  await pickDataset(page, "WD-singer");
  await expect(page.getByTestId("expansion-preview")).toBeHidden();
  await expect.poll(() => late.answered === late.held, { timeout: 30_000 }).toBe(true);
  await expect.poll(() => attr(page, "data-dataset")).toBe("WD-singer");
  expect(await page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]').count()).toBe(0);
  await expect(page.getByTestId("graph-canvas")).toHaveCount(0); // a new dataset starts without a graph
});

test("R04 keyboard: node menu by Shift+F10, dialog traps Tab, Escape closes and returns focus", async ({ page }) => {
  const node = await openEnglish(page);
  await node.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByTestId("node-menu")).toBeVisible();
  await expect(page.getByTestId("menu-preview")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("node-menu").getByRole("menuitem").nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  const dlg = page.getByTestId("expansion-preview");
  await expect(dlg).toBeVisible();
  for (let i = 0; i < 25; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="expansion-preview"]'))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
  await node.focus();
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("node-menu")).toHaveCount(0);
  await expect(node).toBeFocused();
});

test("R05 mobile 390: the expansion dialog is a bottom sheet inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const node = await openEnglish(page);
  await node.scrollIntoViewIfNeeded();
  await node.click({ button: "right" });
  await page.getByTestId("menu-preview").click();
  const box = await page.getByTestId("expansion-preview").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  expect(box!.y + box!.height).toBeLessThanOrEqual(845);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test("R06 the candidate overlay is read from the archive per K; K = 0 draws no candidate triple", async ({ page }) => {
  const overlays: { k: number }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/candidate-overlay")) overlays.push(r.postDataJSON());
  });
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("count-proposals")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => overlays.length, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.getByTestId("graph-more").click();
  await page.getByTestId("overlay-k").selectOption("0");
  await expect.poll(() => overlays[overlays.length - 1]?.k).toBe(0);
  await expect(page.getByTestId("count-proposals")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId("candidate-row").first()).toBeVisible(); // the list is the full retrieval, independent of K
});

test("R07 session export is owner-only: named file, token in a header, unreadable without it", async ({ page }) => {
  const reqs: { url: string; token: string | undefined; sid: string }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/comparison-export")) reqs.push({ url: r.url(), token: r.headers()["x-session-token"], sid: (r.postDataJSON() as { session_id: string }).session_id });
  });
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await page.getByTestId("decide-accept").click();
  await page.getByTestId("open-summary").click();
  const dl = page.waitForEvent("download");
  await page.getByTestId("summary-export-json").click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/NELL23K/);
  expect(reqs).toHaveLength(1);
  expect(reqs[0].token).toBeTruthy();
  expect(reqs[0].url).not.toContain(reqs[0].token!);
  expect(reqs[0].sid).toMatch(/^[0-9a-f]{8,}$/);
  const r = await page.request.get(`${API}/sessions/${reqs[0].sid}`);
  expect(r.status()).toBe(404); // another client without the token cannot read it
  const e = await page.request.post(`${API}/datasets/NELL23K/comparison-export?format=json`, { data: { session_id: reqs[0].sid, entities: [NELL_CHAIN[0]] } });
  expect(e.ok()).toBe(false);
});

test("R08 legacy routes stay mounted and isolated from the archive workspace", async ({ page }) => {
  // the archive service serves only /paper-demo and /icde; production serves every route through the SPA
  // rewrite of vercel.json, emulated here with the same built index.html
  const html = await (await page.request.get("/paper-demo")).text();
  await page.route(/\/(paper-demo-legacy|paper-demo-static|workbench)$/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  for (const route of ["/paper-demo-legacy", "/paper-demo-static", "/workbench"]) {
    await page.goto(route);
    await expect(page.locator("#root")).not.toBeEmpty({ timeout: 30_000 });
    expect(new URL(page.url()).pathname, route).toBe(route);
    await expect(page.locator(".icde-workspace")).toHaveCount(0);
  }
});

test("R10 a tab opened before a deployment reloads once into the current build when its workspace chunk is gone", async ({ page }) => {
  // the landing page is already open, as in a tab left from an earlier visit; a new deployment has since replaced
  // the hashed workspace chunk, so the first request for it fails, and the reload must fetch the current one
  let requests = 0;
  await page.route(/\/assets\/IcdeWorkspace-[^/]+\.js$/, (route) => (requests++ === 0 ? route.fulfill({ status: 404, contentType: "text/plain", body: "gone" }) : route.continue()));
  let loads = 0;
  page.on("load", () => loads++);
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "Start demo", exact: true }).click();
  await expect(page.getByTestId("instruction")).toHaveText("Select a dataset to begin.", { timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe("/icde");
  expect(requests).toBe(2); // the missing chunk, then the current one after the reload
  expect(loads).toBe(2); // exactly one reload
  expect(await page.evaluate(() => sessionStorage.getItem("omnia.preloadReloadAt"))).not.toBeNull();
});

test("R09 no console error or page error through a complete walkthrough", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "Start demo", exact: true }).click();
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
  await pickDataset(page, "NELL23K");
  await page.getByTestId("entity-search").fill("flowers");
  await page.getByTestId(`entity-result-${NELL_CHAIN[0]}`).click();
  await page.getByTestId("load-archived").click();
  await page.locator(`li[data-key='${JSON.stringify(NELL_CHAIN)}'] [data-testid="candidate-row"]`).click();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("show-evidence").click();
  await page.getByTestId("fullscreen-toggle").click();
  await page.keyboard.press("Escape");
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await page.getByTestId("decide-accept").click();
  await page.getByTestId("open-summary").click();
  await page.getByTestId("summary-adaptation").click();
  await expect(page.getByTestId("record-ap")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("adaptation-back").click();
  await page.getByTestId("nav-evaluation").click();
  await expect(page.getByTestId("eval-chart")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("eval-back").click();
  await page.getByTestId("scenarios-menu").click();
  await page.getByTestId("scenario-2").click();
  await expect(page.locator('[data-testid="icde-graph"] .react-flow__node').first()).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});
