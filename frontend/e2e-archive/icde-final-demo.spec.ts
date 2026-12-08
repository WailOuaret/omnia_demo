import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * SUPERSEDED (2026-12-08 final audit): assertions target 12-07 copy and deleted Candidate-exploration
 * controls (`scope-mode`, Visible neighborhood, …). Scientific coverage moved to
 * `frontend/e2e-audit/final-audit.spec.ts` (+ edge suite), which reads expected values from the API.
 *
 * Keep this file for historical reference; do not extend it. Run the audit suite instead:
 *   FRONTEND_BASE=… npx playwright test -c playwright.audit.config.ts
 *
 *   python scripts/run_archive_server.py --port 8013      (serves frontend/dist)
 *   FRONTEND_BASE=http://127.0.0.1:8013 npx playwright test -c playwright.icde-archive.config.ts
 */
test.describe.configure({ mode: "serial" });
test.skip(true, "Superseded by frontend/e2e-audit (final audit 2026-12-08); stale 12-07 copy/testids.");

const API = "/api/icde/archive/v1";
const FORBIDDEN = /(candidates\/live|structural\/(score|reproduce)|semantic\/run|ollama|\/adapt(ation\/reset)?$|\/jobs|pipeline|\/api\/icde\/v1\/|regenerat|\/s7)/;
type Triple = [string, string, string];
const WD_CASE: Triple = ["Q259379", "P22", "Q103774"]; // Anoushka — supplementary TransE + recorded plausible LLM
const NELL_CHAIN: Triple = ["concept_agriculturalproduct_flowers", "concept:agriculturalproducttoattractinsect", "concept_insect_insects"]; // every assessment recorded (historical S7 + LLM)
const CODEX_CASE: Triple = ["Q296039", "P27", "Q30"]; // James LaBrie — country of citizenship → United States
/** CoDEx-L has no structural/semantic tracks in the archive (honest absent). */
const CODEX_L_HEAD = "Q305021";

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
const attr = (page: Page, a: string) => page.evaluate((n) => document.querySelector(".icde-workspace")?.getAttribute(n) ?? "", a);
const graphNodes = (page: Page) => page.locator('[data-testid="icde-graph"] .react-flow__node');
const node = (page: Page, id: string) => page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${id}"]`);
const positions = (page: Page) =>
  page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].map((n) => [n.getAttribute("data-id"), (n as HTMLElement).style.transform])));
const camera = (page: Page, sel = '[data-testid="icde-graph"]') =>
  page.evaluate((s) => {
    const t = (document.querySelector(`${s} .react-flow__viewport`) as HTMLElement | null)?.style.transform ?? "";
    const m = t.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/);
    return m ? { x: Number(m[1]), y: Number(m[2]), zoom: Number(m[3]), raw: t } : null;
  }, sel);
const noHorizontalOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

async function openWorkspace(page: Page) {
  await page.goto("/icde?icde=1");
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
}
async function pickDataset(page: Page, ds: string) {
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId(`dataset-option-${ds}`).click();
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
}
async function pickEntity(page: Page, query: string, id: string) {
  await page.getByTestId("entity-search").fill(query);
  await page.getByTestId(`entity-result-${id}`).click();
  await expect(node(page, id)).toBeVisible({ timeout: 60_000 });
}
async function explore(page: Page) {
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first().or(page.getByTestId("candidates-empty"))).toBeVisible({ timeout: 60_000 });
}
const row = (page: Page, t: Triple) => page.locator(`li[data-key='${JSON.stringify(t)}'] [data-testid="candidate-row"]`);
async function selectTriple(page: Page, t: Triple) {
  await row(page, t).click();
  await expect(page.getByTestId("view-generation")).toBeVisible();
  await expect(page.getByTestId("provenance")).toBeVisible({ timeout: 30_000 });
}
async function toCase(page: Page, ds: string, query: string, entity: string, t: Triple) {
  await openWorkspace(page);
  await pickDataset(page, ds);
  await pickEntity(page, query, entity);
  await explore(page);
  await selectTriple(page, t);
}
/** Advance past Structural Filtering: record may already be open after evidence-aware Next. */
async function completeStructural(page: Page) {
  const inspect = page.getByTestId("inspect-structural");
  if (await inspect.count()) {
    try {
      if (await inspect.isVisible({ timeout: 500 })) await inspect.click();
    } catch {
      /* already resolved */
    }
  }
  await expect(page.getByTestId("structural-record").or(page.getByTestId("structural-skipped")).or(page.getByTestId("structural-not-recorded"))).toBeVisible({ timeout: 15_000 });
}
async function completeSemantic(page: Page) {
  const inspect = page.getByTestId("inspect-semantic");
  if (await inspect.count()) {
    try {
      if (await inspect.isVisible({ timeout: 500 })) await inspect.click();
    } catch {
      /* already resolved */
    }
  }
  await expect(page.getByTestId("semantic-record").or(page.getByTestId("semantic-skipped")).or(page.getByTestId("semantic-not-recorded"))).toBeVisible({ timeout: 15_000 });
}
/** The complete chain on the NELL23K case: every assessment inspected, review stage open. */
async function chainToReview(page: Page) {
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  await expect(page.getByTestId("view-review")).toBeVisible();
}
const primaries = (scope: Locator) => scope.locator('[data-variant="primary"]:visible');
/** The framing after a new graph or Fit graph has finished: the canvas reports data-camera fitting → settled. */
async function framed(page: Page) {
  const c = page.getByTestId("icde-graph");
  await expect(c).toHaveAttribute("data-camera", "fitting");
  await expect(c).toHaveAttribute("data-camera", "settled");
}
const settled = (page: Page) => expect(page.getByTestId("icde-graph")).toHaveAttribute("data-camera", "settled");
/** Click the middle of a drawn edge (React Flow edges are SVG paths; the middle lies on the path). */
async function clickEdge(page: Page, id: string) {
  const pt = await page.evaluate((key) => {
    const g = [...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__edge')].find((e) => e.getAttribute("data-id") === key);
    const path = (g?.querySelector("path.react-flow__edge-interaction") ?? g?.querySelector("path")) as SVGPathElement | null;
    if (!path) return null;
    const m = path.getPointAtLength(path.getTotalLength() / 2);
    const ctm = path.getScreenCTM()!;
    return { x: m.x * ctm.a + m.y * ctm.c + ctm.e, y: m.x * ctm.b + m.y * ctm.d + ctm.f };
  }, id);
  expect(pt, `edge ${id} drawn`).not.toBeNull();
  await page.mouse.click(pt!.x, pt!.y);
}

// ------------------------------------------------------------------ A01–A03 entry

test("A01 landing: exact title and subtitle, Start only, centered, no overflow", async ({ page }) => {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto("/paper-demo");
    const landing = page.getByTestId("icde-landing");
    await expect(landing.getByRole("heading", { level: 1 })).toHaveText("OMNIA+");
    await expect(landing).toContainText("Interactive LLM-Based Knowledge Graph Completion System");
    await expect(landing.getByRole("button")).toHaveCount(1);
    await expect(landing.getByRole("button", { name: "Start", exact: true })).toBeVisible();
    await expect(landing.locator("img, svg, figure")).toHaveCount(0); // no architecture figure
    const h1 = await landing.getByRole("heading", { level: 1 }).boundingBox();
    expect(Math.abs(h1!.x + h1!.width / 2 - size.width / 2)).toBeLessThan(4);
    await noHorizontalOverflow(page);
  }
});

test("A02 Get Started: minimal intro, Start demo opens a clean workspace", async ({ page }) => {
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const gs = page.getByTestId("icde-get-started");
  await expect(gs.getByRole("heading", { level: 1 })).toHaveText("Get Started");
  await expect(gs).toContainText("Explore missing relations, validate them, and refine the knowledge graph.");
  await expect(gs.getByRole("list")).toHaveCount(0);
  await expect(gs).not.toContainText("Select a dataset");
  await gs.getByRole("button", { name: "Start demo", exact: true }).click();
  await expect(page).toHaveURL(/\/icde\?icde=1/);
  await expect(page.getByText("Select a dataset to begin.", { exact: true })).toBeVisible({ timeout: 60_000 });
});

test("A03 fresh entry: only the dataset selector; no graph, toolbar, list, inspector, stepper or scientific query", async ({ page, baseURL }) => {
  const paths: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith(API)) paths.push(u.pathname.slice(API.length));
  });
  const bad = gate(page, baseURL!);
  await openWorkspace(page);
  await expect(page.getByTestId("instruction")).toHaveText("Select a dataset to begin.");
  for (const id of ["workflow-stepper", "graph-canvas", "graph-toolbar", "candidate-section", "inspector", "next-stage", "entity-search", "fit", "fullscreen-toggle"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Graph Explorer" })).toHaveCount(0);
  await expect(page.getByTestId("free-explore")).toHaveCount(0); // normal mode is the default, not an extra action
  expect(new Set(paths)).toEqual(new Set(["/health", "/datasets"]));
  expect(await attr(page, "data-phase")).toBe("no-dataset");
  expect(bad).toEqual([]);
});

// ------------------------------------------------------------------ A04–A08 dataset, entity, region, retrieval

test("A04 dataset selection reveals entity search only; ten verified datasets with metadata", async ({ page, request }) => {
  const cat = await (await request.get(`${API}/datasets`)).json();
  expect(cat.datasets).toHaveLength(10);
  for (const d of cat.datasets) expect(d.availability.integrity.status, d.id).toBe("VERIFIED");
  await openWorkspace(page);
  await page.getByTestId("dataset-picker").click();
  await expect(page.locator('[data-testid^="dataset-option-"]')).toHaveCount(10);
  await page.getByTestId("dataset-option-WD-singer").click();
  await expect(page.getByTestId("entity-search")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("dataset-summary")).toContainText(/training triples/);
  await expect(page.getByTestId("workflow-stepper")).toBeVisible();
  for (const id of ["graph-canvas", "graph-toolbar", "scope-box", "candidate-section", "inspector", "next-stage"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.getByTestId("instruction")).toHaveText("Select an entity to explore.");
  // no automatic entity, and every other stage is locked
  expect(await attr(page, "data-seeds")).toBe("");
  for (const st of ["structural", "semantic", "refinement"]) await expect(page.getByTestId(`step-${st}`)).toBeDisabled();
});

test("A05 entity search by label and exact id; unknown text gives no result and never auto-selects", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "WD-singer");
  await page.getByTestId("entity-search").fill("Anoushka");
  await expect(page.getByTestId("entity-result-Q259379")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("entity-search").fill("Q259379");
  await expect(page.getByTestId("entity-result-Q259379")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("entity-search").fill("zzqqxxnotanentity");
  await expect(page.locator('[data-testid^="entity-result-"]')).toHaveCount(0, { timeout: 30_000 });
  expect(await attr(page, "data-seeds")).toBe("");
  await expect(page.getByTestId("graph-canvas")).toHaveCount(0);
  // ids keep their leading zeros (WN18RR); a label shared by several entities is marked and shown with its id
  await pickDataset(page, "WN18RR");
  await page.getByTestId("entity-search").fill("00001740");
  await expect(page.locator('[data-testid^="entity-result-"]').first()).toHaveAttribute("data-testid", "entity-result-00001740", { timeout: 30_000 });
  await pickDataset(page, "CoDEx-M");
  await page.getByTestId("entity-search").fill("John Waters");
  await expect(page.getByTestId("entity-result-Q314926")).toContainText("same name, different id", { timeout: 30_000 });
  await expect(page.getByTestId("entity-result-Q314926")).toContainText("Q314926");
  expect(await attr(page, "data-seeds")).toBe("");
});

test("A06 entity selection draws the observed graph only; the primary action is visible at 1280×720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await pickEntity(page, "flowers", NELL_CHAIN[0]);
  await expect(page.getByTestId("graph-title")).toHaveText("Observed graph");
  await expect(page.getByTestId("count-observed")).toContainText(/\d+ observed nodes · \d+ edges shown/);
  await expect(page.getByTestId("legend-observed")).toBeVisible();
  for (const g of ["candidate", "evidence", "added", "rejected", "uncertain"]) await expect(page.getByTestId(`legend-${g}`), g).toHaveCount(0);
  await expect(page.getByTestId("inspector")).toHaveCount(0);
  await expect(page.getByTestId("candidate-section")).toHaveCount(0);
  const btn = await page.getByTestId("load-archived").boundingBox();
  expect(btn!.y + btn!.height).toBeLessThanOrEqual(720);
  await expect(page.getByTestId("load-archived")).toHaveText("Explore candidate triples");
});

test("A07 region snapshot: a changed region invalidates the selection; panning never changes it", async ({ page }) => {
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  expect(await attr(page, "data-selected")).toBe(JSON.stringify(NELL_CHAIN));
  // panning the canvas: same region, same selection
  const pane = await page.locator('[data-testid="icde-graph"] .react-flow__pane').boundingBox();
  await page.mouse.move(pane!.x + pane!.width - 40, pane!.y + pane!.height - 40);
  await page.mouse.down();
  await page.mouse.move(pane!.x + pane!.width - 160, pane!.y + pane!.height - 90, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("region-changed")).toHaveCount(0);
  expect(await attr(page, "data-selected")).toBe(JSON.stringify(NELL_CHAIN));
  // switching to the visible neighbourhood changes the region: selection and inspector go, update is required
  await page.getByTestId("scope-mode").getByRole("radio", { name: /Visible neighborhood/ }).click();
  await expect(page.getByTestId("region-changed")).toBeVisible();
  await expect(page.getByTestId("inspector")).toHaveCount(0);
  expect(await attr(page, "data-selected")).toBe("");
  await expect(page.getByTestId("candidate-list")).toHaveCount(0);
  await expect(page.getByTestId("load-archived")).toHaveText("Refresh candidate triples");
  const req = page.waitForRequest((r) => r.url().endsWith("/datasets/NELL23K/candidates") && r.method() === "POST");
  await page.getByTestId("load-archived").click();
  expect(((await req).postDataJSON() as { entities: string[] }).entities.length).toBeGreaterThan(1);
  await expect(page.getByTestId("region-changed")).toHaveCount(0);
});

test("A08 retrieval is an explicit archive read (OMNIA+ order, global ranks); loading, error and empty are distinct", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "WD-singer");
  await pickEntity(page, "Anoushka", WD_CASE[0]);
  // error first (service answers 500 once), then retry succeeds with the real rows
  let fail = true;
  await page.route(`**${API}/datasets/WD-singer/candidates`, async (route) => {
    if (fail) {
      fail = false;
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "temporarily unavailable" }) });
    } else {
      await new Promise((r) => setTimeout(r, 800));
      await route.continue();
    }
  });
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-section")).toContainText("could not be read", { timeout: 30_000 });
  await expect(page.getByTestId("candidate-row")).toHaveCount(0);
  const req = page.waitForRequest((r) => r.url().endsWith("/datasets/WD-singer/candidates") && r.method() === "POST");
  await page.getByTestId("candidate-section").getByRole("button", { name: "Retry" }).click();
  const body = (await req).postDataJSON() as { order: string; entities: string[]; population: string };
  expect(body.order).toBe("V1");
  expect(body.entities).toEqual([WD_CASE[0]]);
  expect(body.population).toBe("global_topB");
  await expect(page.getByTestId("candidate-section")).toHaveAttribute("aria-busy", "true");
  await expect(row(page, WD_CASE)).toBeVisible({ timeout: 30_000 });
  await expect(row(page, WD_CASE)).toContainText("#7"); // recorded global rank, not the list position
  await expect(page.getByTestId("disclosure")).toHaveText("Precomputed experimental results.");
  await expect(page.getByTestId("inspector")).toHaveCount(0); // nothing selected automatically
  // a real region without candidates: an empty result, not a scientific zero, with a way forward
  await page.unroute(`**${API}/datasets/WD-singer/candidates`);
  await pickDataset(page, "NELL23K");
  await pickEntity(page, "raccoons", "concept_mammal_raccoons");
  await explore(page);
  await expect(page.getByTestId("candidates-empty")).toContainText("No candidate triples available for this region.");
  await expect(page.getByTestId("use-stored-pool")).toBeVisible();
  for (const st of ["structural", "semantic", "refinement"]) await expect(page.getByTestId(`step-${st}`)).toBeDisabled();
});

// ------------------------------------------------------------------ A09–A12 selection, evidence, stepper, stages

test("A09 evidence only after explicit selection; graph edge and list stay in sync; deselect recovers the width", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await pickEntity(page, "flowers", NELL_CHAIN[0]);
  await explore(page);
  await expect(page.getByText("Why was this triple proposed?", { exact: true })).toHaveCount(0);
  const canvasBefore = (await page.getByTestId("graph-canvas").boundingBox())!.width;
  // select from the graph edge (frame the whole graph first, then click the middle of the dashed edge)
  await page.getByTestId("fit").click();
  await framed(page);
  await clickEdge(page, JSON.stringify(NELL_CHAIN));
  await expect(page.getByTestId("inspector")).toBeVisible({ timeout: 30_000 });
  await expect(row(page, NELL_CHAIN)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Why was this triple proposed?", { exact: true })).toBeVisible({ timeout: 30_000 });
  const canvasWith = (await page.getByTestId("graph-canvas").boundingBox())!.width;
  expect(canvasWith).toBeLessThan(canvasBefore);
  await page.getByTestId("inspector-close").click();
  await expect(page.getByTestId("inspector")).toHaveCount(0); // unmounted, not hidden
  await expect.poll(async () => (await page.getByTestId("graph-canvas").boundingBox())!.width).toBeCloseTo(canvasBefore, 0);
  expect(await attr(page, "data-selected")).toBe("");
});

test("A10 provenance: recorded rule with confidence/support, observed path, reconstructed similar entities, focus", async ({ page }) => {
  await toCase(page, "WD-singer", "Anoushka", WD_CASE[0], WD_CASE);
  await expect(page.getByTestId("rule-evidence")).toContainText(/Recorded confidence [\d.]+ · support \d+/);
  await expect(page.getByTestId("rule-evidence")).toContainText("not a probability");
  await expect(page.getByTestId("rule-evidence")).toContainText("Supporting path:");
  await expect(page.getByTestId("cluster-evidence")).toContainText("Reconstructed from the observed graph");
  await page.getByTestId("show-evidence").click();
  await expect(page.getByTestId("legend-evidence")).toBeVisible();
  await expect(page.getByTestId("exit-focus")).toBeVisible();
  await page.getByTestId("exit-focus").click();
  await expect(page.getByTestId("legend-evidence")).toHaveCount(0);
});

test("A11 compact centered stepper; guarded next steps; one primary action per stage", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  const row0 = await page.getByTestId("stepper-row").boundingBox();
  expect(row0!.height).toBeLessThanOrEqual(110);
  const nav = await page.getByTestId("workflow-stepper").boundingBox();
  expect(Math.abs(nav!.x + nav!.width / 2 - 720)).toBeLessThan(4);
  await expect(page.getByTestId("step-generation")).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("step-structural")).toBeEnabled();
  await expect(page.getByTestId("step-semantic")).toBeDisabled();
  await expect(page.getByTestId("step-refinement")).toBeDisabled();
  expect(await primaries(page.getByTestId("inspector")).count()).toBe(1);
  await page.getByTestId("next-stage").click();
  await expect(ws(page)).toHaveAttribute("data-stage", "structural");
  await expect(page.getByTestId("step-generation")).toHaveAttribute("data-status", "completed");
  // NELL flowers has both recorded assessments: evidence-aware Next resolves them without empty panels.
  await completeStructural(page);
  await expect(page.getByTestId("step-semantic")).toBeEnabled();
  expect(await primaries(page.getByTestId("inspector")).count()).toBe(1);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await expect(page.getByTestId("step-structural")).toHaveAttribute("data-status", "completed");
  await page.getByTestId("next-stage").click();
  await expect(ws(page)).toHaveAttribute("data-stage", "refinement");
  // going back is always possible and never erases the inspected assessments
  await page.getByTestId("step-generation").click();
  await expect(ws(page)).toHaveAttribute("data-stage", "generation");
  await expect(page.getByTestId("step-refinement")).toBeEnabled();
});

test("A12 every stage shows its own output; no permanent bank of graph-mode buttons", async ({ page }) => {
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  const toolbar = page.getByTestId("graph-toolbar");
  for (const name of ["Original", "Proposals", "Evidence", "Refined", "Candidates", "Details", "Explore"]) await expect(toolbar.getByRole("button", { name, exact: true }), name).toHaveCount(0);
  await expect(page.getByTestId("provenance")).toBeVisible();
  await page.getByTestId("next-stage").click();
  await expect(page.getByTestId("view-structural")).toBeVisible();
  await expect(page.getByTestId("provenance")).toHaveCount(0);
  await expect(page.getByTestId("graph-title")).toHaveText("Observed graph");
  await completeStructural(page);
  await expect(page.locator('[data-testid="icde-graph"]')).toContainText("TransE distance 6.00 · threshold 5.34");
  await page.getByTestId("next-stage").click();
  await expect(page.getByTestId("view-semantic")).toBeVisible();
  await expect(page.getByTestId("structural-record")).toHaveCount(0);
  await completeSemantic(page);
  await expect(page.locator('[data-testid="icde-graph"]')).toContainText("Recorded verdict: Plausible");
  await page.getByTestId("next-stage").click();
  await expect(page.getByTestId("decision-bar")).toBeVisible();
  await expect(page.getByTestId("graph-title")).toHaveText("Refined knowledge graph");
  await expect(page.getByTestId("candidate-section")).toHaveCount(0);
});

// ------------------------------------------------------------------ A13–A18 graph

test("A13 Graph Explorer keeps the same mounted graph; Escape returns with positions, stage, selection and focus", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await chainToReview(page);
  await page.getByTestId("step-generation").click();
  await settled(page); // a resize within 0.7 s of a fit re-frames by design; Graph Explorer opens after the framing settled
  await page.evaluate(() => document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node').forEach((n) => ((n as HTMLElement).dataset.mark = "kept")));
  const before = await positions(page);
  const zoom0 = (await camera(page))!.zoom;
  const toggle = page.getByTestId("fullscreen-toggle");
  await toggle.click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  const box = await ws(page).boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(1438);
  expect(box!.height).toBeGreaterThanOrEqual(898);
  await expect(page.getByTestId("x-exit")).toHaveText("Back to Workflow");
  await expect(page.getByRole("button", { name: "Back to Workflow" })).toHaveCount(1);
  await expect(page.getByTestId("sidebar")).toHaveCount(0);
  expect(await page.locator('[data-testid="icde-graph"] .react-flow__node[data-mark="kept"]').count()).toBe(Object.keys(before).length);
  expect(await positions(page)).toEqual(before);
  expect((await camera(page))!.zoom).toBeCloseTo(zoom0, 5);
  // drag a node, then move through the stages inside Graph Explorer
  const moved = graphNodes(page).first();
  const id = await moved.getAttribute("data-id");
  const mb = await moved.boundingBox();
  await page.mouse.move(mb!.x + mb!.width / 2, mb!.y + mb!.height / 2);
  await page.mouse.down();
  await page.mouse.move(mb!.x + mb!.width / 2 + 80, mb!.y + mb!.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  const dragged = (await positions(page))[id!];
  expect(dragged).not.toBe(before[id!]);
  for (const st of ["structural", "semantic", "refinement", "generation"]) {
    await page.getByTestId(`step-${st}`).click();
    await expect(ws(page)).toHaveAttribute("data-stage", st);
    await expect(ws(page)).toHaveAttribute("data-expanded", "true");
  }
  await page.keyboard.press("Escape");
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
  await expect(toggle).toBeFocused();
  expect((await positions(page))[id!]).toBe(dragged);
  expect(await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${id}"][data-mark="kept"]`).count()).toBe(1);
  expect(await attr(page, "data-selected")).toBe(JSON.stringify(NELL_CHAIN));
  expect(await page.evaluate(() => document.documentElement.style.overflow)).not.toBe("hidden");
  // the header button returns as well
  await toggle.click();
  await page.getByTestId("x-exit").click();
  await expect(ws(page)).toHaveAttribute("data-expanded", "false");
  expect(bad).toEqual([]);
});

test("A14 one-node incoming-only graph is centred at 100 % and says why there are no edges", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await pickEntity(page, "flowers", NELL_CHAIN[0]);
  await page.getByTestId("advanced-open").click();
  await page.getByTestId("direction").getByRole("radio", { name: "Incoming" }).click();
  await page.getByTestId("advanced-done").click();
  await expect(page.getByTestId("graph-no-edges")).toHaveText(/No incoming relationships in this neighborhood\.\s*Show both directions/, { timeout: 30_000 });
  await expect(graphNodes(page)).toHaveCount(1);
  await expect.poll(async () => (await camera(page))?.zoom).toBeCloseTo(1, 2);
  const c = (await page.getByTestId("icde-graph").boundingBox())!;
  const n = (await node(page, NELL_CHAIN[0]).boundingBox())!;
  expect(Math.abs(n.x + n.width / 2 - (c.x + c.width / 2))).toBeLessThan(6);
  expect(Math.abs(n.y + n.height / 2 - (c.y + c.height / 2))).toBeLessThan(6);
  await page.getByTestId("show-both-directions").click();
  await expect(page.getByTestId("graph-no-edges")).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => graphNodes(page).count()).toBeGreaterThan(1);
});

async function outsideCount(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="icde-graph"]')!.getBoundingClientRect();
    return [...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].filter((n) => {
      const r = n.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      return x < c.left || y < c.top || x > c.right || y > c.bottom;
    }).length;
  });
}

test("A15 flowers 1-hop and WD-singer 3-hop: framed after load, outside-view notice is exact", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);
  await pickDataset(page, "NELL23K");
  await pickEntity(page, "flowers", NELL_CHAIN[0]);
  await framed(page);
  expect(await outsideCount(page)).toBe(0);
  await expect(page.getByTestId("outside-fit")).toHaveCount(0);
  await pickDataset(page, "WD-singer");
  await pickEntity(page, "Anoushka", WD_CASE[0]);
  await page.getByTestId("hops").getByRole("radio", { name: "3 hops" }).click();
  await expect.poll(() => graphNodes(page).count(), { timeout: 60_000 }).toBeGreaterThan(20);
  await framed(page);
  const out = await outsideCount(page);
  if (out > 0) await expect(page.getByTestId("outside-fit")).toHaveText(`${out} node${out === 1 ? "" : "s"} outside view · Fit graph`);
  else await expect(page.getByTestId("outside-fit")).toHaveCount(0);
  await page.getByTestId("fit").click();
  await framed(page);
  expect(await outsideCount(page)).toBe(0);
  await expect(page.getByTestId("outside-fit")).toHaveCount(0);
});

async function openEnglish(page: Page) {
  await openWorkspace(page);
  await pickDataset(page, "CoDEx-M");
  await page.getByTestId("entity-search").fill("Q1860");
  await page.getByTestId("entity-result-Q1860").click();
  await node(page, "Q1860").waitFor({ timeout: 60_000 });
  await expect.poll(() => observedNodes(page), { timeout: 30_000 }).toBe(60);
  return node(page, "Q1860");
}
async function observedNodes(page: Page): Promise<number> {
  const t = (await page.getByTestId("count-observed").textContent()) ?? "";
  return Number((t.match(/(\d+) observed nodes?/) ?? [])[1] ?? NaN);
}

test("A16 exact-pair paged expansion appends pages; collapse and undo; context menu of the spec", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.url().includes(`${API}/datasets/CoDEx-M/expansion`) && !r.url().includes("preview")) bodies.push(r.postDataJSON());
  });
  const hub = await openEnglish(page);
  // the menu of the spec; the selected entity offers its removal instead of "Select entity"
  const other = graphNodes(page).filter({ hasNot: page.locator('[data-id="Q1860"]') }).nth(3);
  await other.click({ button: "right" });
  await expect(page.getByTestId("node-menu").getByRole("menuitem")).toHaveText(["Expand neighbors…", "Select entity", "Center on entity", "Pin", "Entity details", "Explore from this entity", "Hide from view"]);
  await page.keyboard.press("Escape");
  await hub.click({ button: "right" });
  await expect(page.getByTestId("node-menu").getByRole("menuitem")).toHaveText(["Expand neighbors…", "Remove from selected entities", "Center on entity", "Pin", "Entity details", "Explore from this entity", "Hide from view"]);
  await page.getByTestId("menu-preview").click();
  await expect(page.getByTestId("expansion-preview")).toBeVisible();
  await expect(page.getByTestId("expansion-summary")).toContainText("4,024 incident triple(s)", { timeout: 30_000 });
  await page.getByTestId("group-in-P1412").check();
  await expect(page.getByTestId("expansion-selected")).toContainText("3,928 triple(s)");
  await page.getByTestId("expansion-page-size").selectOption("48");
  await page.getByTestId("expansion-browse").click();
  await expect(page.getByTestId("expansion-page")).toContainText("Triples 1–48 of 3,928", { timeout: 30_000 });
  expect(await observedNodes(page)).toBe(60); // browsing never changes the graph
  await page.getByTestId("expansion-apply").click();
  await expect(page.getByTestId("expansion-message")).toContainText("Added", { timeout: 30_000 });
  await expect(page.getByTestId("expansion-page")).toContainText("Triples 49–96", { timeout: 30_000 });
  const afterOne = await observedNodes(page);
  expect(afterOne).toBeGreaterThan(60);
  await page.getByTestId("expansion-apply").click();
  await expect(page.getByTestId("expansion-page")).toContainText("Triples 97–144", { timeout: 30_000 });
  const afterTwo = await observedNodes(page);
  expect(afterTwo).toBeGreaterThan(afterOne);
  for (const b of bodies) {
    expect(b.groups).toEqual([{ relation: "P1412", direction: "in" }]);
    expect(b).not.toHaveProperty("exclude");
  }
  expect(bodies[0].cursor).toBeNull();
  expect(typeof bodies[1].cursor).toBe("string");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("expansion-preview")).toBeHidden();
  await hub.click({ button: "right" });
  await page.getByTestId("menu-collapse").click();
  await expect.poll(() => observedNodes(page)).toBe(60);
  await page.getByTestId("graph-more").click();
  await page.getByTestId("view-back").click();
  await expect.poll(() => observedNodes(page)).toBe(afterTwo);
  // pin and center (camera only: the region is unchanged)
  await hub.click({ button: "right" });
  await page.getByTestId("menu-pin").click();
  await hub.click({ button: "right" });
  await expect(page.getByTestId("menu-pin")).toHaveText("Unpin");
  await page.getByTestId("menu-center").click();
  await expect.poll(async () => (await camera(page))?.zoom).toBeCloseTo(1, 2);
  expect(await attr(page, "data-seeds")).toBe("Q1860");
  expect(bad).toEqual([]);
});

test("A17 exact unshown counts: the +n badge equals the entity card's 'not drawn'; Graph Explorer shows canvas caps", async ({ page }) => {
  const hub = await openEnglish(page);
  await hub.click();
  const card = page.getByTestId("node-inspector");
  await expect(card).toContainText("4,024 connections in the observed graph", { timeout: 30_000 });
  await expect(card).toContainText(/· [\d,]+ not drawn/, { timeout: 30_000 });
  const notDrawn = Number(((await card.textContent())!.match(/· ([\d,]+) not drawn/) ?? [])[1].replace(/,/g, ""));
  await expect(hub.locator("button")).toHaveText(`+${notDrawn}`);
  await page.getByTestId("fullscreen-toggle").click();
  await expect(page.getByTestId("graph-details")).toContainText(/Canvas \d+\/200 nodes · \d+\/400 edges \(all layers\)/);
  await page.getByTestId("x-exit").click();
  await expect(page.getByTestId("graph-details")).toHaveCount(0);
});

test("A18 advanced options: one deliberate dialog, no clipping, searchable relation list, Escape closes; endpoint rule reaches the query, direction is view-only", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openWorkspace(page);
  await pickDataset(page, "CoDEx-M");
  await pickEntity(page, "James LaBrie", CODEX_CASE[0]);
  await page.getByTestId("advanced-open").click();
  const dlg = page.getByTestId("advanced-dialog");
  await expect(dlg).toBeVisible();
  const overlay = await dlg.locator("xpath=..").boundingBox();
  expect(overlay!.y).toBe(0);
  expect(overlay!.height).toBe(720);
  expect(await dlg.evaluate((d) => [...d.querySelectorAll("*")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible").length)).toBe(0);
  for (const id of ["direction", "policy", "population", "observed-relation-filter", "candidate-relation-filter"]) await expect(dlg.getByTestId(id), id).toHaveCount(1);
  await dlg.getByTestId("observed-relation-filter").getByRole("button", { name: "Choose" }).click();
  const search = dlg.getByTestId("observed-relation-filter").getByRole("textbox");
  await search.fill("citizen");
  await expect(dlg.getByTestId("observed-relation-filter")).toContainText(/country of citizenship/i, { timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(page.getByTestId("advanced-open")).toBeFocused();
  // the endpoint rule belongs to the region and reaches the archive query; the drawn direction is view-only
  await page.getByTestId("advanced-open").click();
  await dlg.getByTestId("policy").getByRole("radio", { name: "Touches region" }).click();
  await dlg.getByTestId("direction").getByRole("radio", { name: "Outgoing" }).click();
  await page.getByTestId("advanced-done").click();
  const req = page.waitForRequest((r) => r.url().endsWith("/datasets/CoDEx-M/candidates") && r.method() === "POST");
  await page.getByTestId("load-archived").click();
  const body = (await req).postDataJSON() as Record<string, unknown>;
  expect(body.policy).toBe("either");
  expect(body.entities).toEqual([CODEX_CASE[0]]);
  expect(body).not.toHaveProperty("direction");
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 30_000 });
  // changing the drawn direction afterwards keeps the explored region and its candidate triples
  await page.getByTestId("advanced-open").click();
  await dlg.getByTestId("direction").getByRole("radio", { name: "Both directions" }).click();
  await page.getByTestId("advanced-done").click();
  await expect(page.getByTestId("region-changed")).toHaveCount(0);
  await expect(page.getByTestId("candidate-row").first()).toBeVisible();
});

// ------------------------------------------------------------------ A19–A23 assessments and review

test("A19 structural: recorded distance and threshold, no inferred decision; missing is not zero; example is labelled", async ({ page }) => {
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await expect(page.getByTestId("transe-distance")).toContainText("6.00");
  await expect(page.getByTestId("transe-threshold")).toContainText("5.34");
  await expect(page.getByTestId("filter-decision")).toHaveText("Filtering decision not recorded.");
  await expect(page.getByTestId("view-structural")).not.toContainText(/\b(kept|filtered out|passed|discarded|removed)\b/i);
  // WD-singer Anoushka now has a verified supplementary TransE distance (still no historical keep flag)
  await toCase(page, "WD-singer", "Anoushka", WD_CASE[0], WD_CASE);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await expect(page.getByTestId("structural-record")).toBeVisible();
  await expect(page.getByTestId("transe-distance")).toContainText("6.01");
  await expect(page.getByTestId("filter-decision")).toHaveText("Filtering decision not recorded.");
});

test("A20 semantic: the recorded verdict and a short verbatim excerpt only; removed sections are absent", async ({ page }) => {
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await expect(page.getByTestId("semantic-verdict")).toHaveText("Plausible");
  await expect(page.getByTestId("semantic-rationale")).toBeVisible();
  await expect(page.getByTestId("view-semantic")).toContainText("Precomputed model assessment, not a confirmed fact.");
  const panel = page.getByTestId("view-semantic");
  for (const gone of [/raw response/i, /prompt/i, /recorded semantic examples/i, /model name/i, /experiment details/i]) await expect(panel).not.toContainText(gone);
  expect(((await page.getByTestId("semantic-rationale").textContent()) ?? "").length).toBeLessThanOrEqual(260);
});

test("A20 WN18RR: a recorded prompt that lost the leading zeros is disclosed next to the verdict", async ({ page }) => {
  const wn: Triple = ["07940552", "_synset_domain_topic_of", "06037666"]; // OMNIA+ rank 1; its prompt wrote 7940552 / 6037666
  await toCase(page, "WN18RR", wn[0], wn[0], wn);
  await page.getByTestId("next-stage").click();
  await completeStructural(page); // WN18RR rank-1 now has supplementary structural + semantic
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await expect(page.getByTestId("semantic-verdict")).toHaveText("Plausible");
  await expect(page.getByTestId("semantic-id-note")).toHaveText("The recorded prompt wrote 7940552 and 6037666 without the leading zeros.");
  await expect(page.getByTestId("view-semantic")).toContainText("07940552"); // the canonical identifiers stay those of the graph
});

test("A21 CoDEx-L absent assessments are skipped neutrally, never marked completed or fabricated", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "CoDEx-L");
  // use a suggestion (search labels may not match Q-ids on CoDEx-L)
  await page.getByTestId("entity-search").click();
  await page.getByTestId("entity-result").first().or(page.locator('[data-testid^="entity-result-"]').first()).click({ timeout: 60_000 });
  await explore(page);
  await page.getByTestId("candidate-row").first().click();
  await expect(page.getByTestId("view-generation")).toBeVisible();
  await page.getByTestId("next-stage").click();
  // no structural/semantic records → skip into Interactive Validation
  await expect(ws(page)).toHaveAttribute("data-stage", "refinement");
  await expect(page.getByTestId("step-structural")).toHaveAttribute("data-status", "skipped");
  await expect(page.getByTestId("step-semantic")).toHaveAttribute("data-status", "skipped");
  // full-evidence path still works on WD-singer Anoushka
  await toCase(page, "WD-singer", "Anoushka", WD_CASE[0], WD_CASE);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await expect(page.getByTestId("semantic-verdict")).toHaveText("Plausible");
  await page.getByTestId("next-stage").click();
  await expect(page.getByTestId("assessment-summary")).toBeVisible();
  await expect(page.getByTestId("assessment-summary")).toContainText(/6\.01|TransE|Plausible/i);
});

test("A22 review: gated, four decisions, correction validation, undo, reset with confirmation, failed write and retry", async ({ page }) => {
  await openWorkspace(page);
  await pickDataset(page, "WD-singer");
  await pickEntity(page, "Anoushka", WD_CASE[0]);
  await explore(page);
  await expect(page.getByTestId("step-refinement")).toBeDisabled();
  await selectTriple(page, WD_CASE);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("next-stage").click();
  await completeSemantic(page);
  await page.getByTestId("next-stage").click();
  for (const d of ["decide-accept", "decide-reject", "decide-uncertain", "decide-correct-open"]) await expect(page.getByTestId(d)).toBeEnabled();
  await expect(page.getByTestId("open-summary")).toHaveCount(0); // no graph-change result before a decision
  // a failed write shows an error and changes nothing; retrying succeeds
  let failed = false;
  await page.route(`**${API}/sessions/*/decisions`, async (route) => {
    if (!failed) {
      failed = true;
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "service unavailable" }) });
    } else await route.continue();
  });
  await page.getByTestId("decide-uncertain").click();
  await expect(page.getByTestId("view-review").getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("decision-status")).toHaveCount(0);
  await page.getByTestId("decide-uncertain").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Marked uncertain. Nothing is added.", { timeout: 20_000 });
  // change the decision, then undo
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.", { timeout: 20_000 });
  await page.getByTestId("undo-decision").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Marked uncertain. Nothing is added.", { timeout: 20_000 });
  // correction: nothing to confirm until a part changes; a replacement already observed adds nothing
  await page.getByTestId("decide-correct-open").click();
  await expect(page.getByTestId("decide-correct")).toBeDisabled();
  const form = page.getByTestId("correction-form");
  await form.getByLabel("Corrected relation").fill("sibling");
  await form.getByRole("button", { name: /sibling/ }).first().click();
  await form.getByLabel("Corrected tail").fill("Q3482622");
  await form.getByRole("button", { name: /Q3482622/ }).first().click();
  await expect(page.getByTestId("decide-correct")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("decide-correct").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Correction confirmed. The replacement is already in the original graph, so nothing is added.", { timeout: 20_000 });
  // reset asks first, removes every decision of this review, and can itself be undone
  await page.getByTestId("reset-decisions").click();
  await expect(page.getByTestId("reset-confirm")).toContainText("Remove all 1 decision of this review?");
  await page.getByTestId("reset-confirm-no").click();
  await expect(page.getByTestId("reset-confirm")).toHaveCount(0);
  await expect(page.getByTestId("decision-status")).toBeVisible();
  await page.getByTestId("reset-decisions").click();
  await page.getByTestId("reset-confirm-yes").click();
  await expect(page.getByTestId("decision-status")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId("open-summary")).toHaveCount(0);
  await expect(page.getByTestId("reset-decisions")).toHaveCount(0);
  await page.getByTestId("undo-decision").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Correction confirmed. The replacement is already in the original graph, so nothing is added.", { timeout: 20_000 });
});

test("A23 no simulated regeneration or compute in the public interface; compute routes are refused", async ({ page, request, baseURL }) => {
  const bad = gate(page, baseURL!);
  await chainToReview(page);
  await page.getByTestId("decide-accept").click();
  await page.getByTestId("open-summary").click();
  await expect(page.getByTestId("summary-view")).toBeVisible();
  await page.getByTestId("summary-adaptation").click();
  await expect(page.getByTestId("adaptation")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/regenerat/i);
  await expect(page.getByRole("button", { name: /simulat|retrain|run (the )?model|start training|train (the )?model/i })).toHaveCount(0);
  await page.getByTestId("adaptation-back").click();
  for (const p of [`${API}/datasets/WD-singer/candidates/live`, `${API}/datasets/WD-singer/semantic/run`, `${API}/sessions/0123456789abcdef/adapt`, "/api/icde/v1/health"]) {
    const r = await request.post(p, { data: {} });
    expect(r.status(), p).toBe(410);
  }
  const h = await (await request.get(`${API}/health`)).json();
  expect(h.mode).toBe("archive");
  expect(h.loaded_research_or_model_modules).toEqual([]);
  expect(bad).toEqual([]);
});

// ------------------------------------------------------------------ A24–A27 refinement, experiments, evaluation

test("A24/A25 refined KG = observed + accepted; exact counters; same positions; one camera; zero additions", async ({ page }) => {
  await chainToReview(page);
  const before = await positions(page);
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.", { timeout: 20_000 });
  await expect(page.getByTestId("legend-added")).toBeVisible();
  const resp = page.waitForResponse((r) => r.url().includes("/comparison-summary") && r.status() === 200);
  await page.getByTestId("open-summary").click();
  const sum = await (await resp).json();
  await expect(page.getByRole("heading", { name: "Knowledge Graph Refinement" })).toBeVisible();
  expect(sum.session.unique_added).toBe(1);
  await expect(page.getByTestId("summary-reviewed-value")).toHaveText(String(sum.session.decisions));
  await expect(page.getByTestId("summary-added-value")).toHaveText("1");
  await expect(page.getByTestId("summary-rejected-value")).toHaveText("0");
  await expect(page.getByTestId("summary-row")).toHaveCount(1);
  await expect(page.getByTestId("summary-row")).toContainText("Accepted by you");
  await expect(page.getByTestId("summary-no-additions")).toHaveCount(0);
  // same node positions as the workspace, both panes; one shared camera
  const paneTransforms = (pane: string) =>
    page.evaluate((p) => Object.fromEntries([...document.querySelectorAll(`[data-testid="${p}"] .react-flow__node`)].map((n) => [n.getAttribute("data-id"), (n as HTMLElement).style.transform])), pane);
  await expect(page.getByTestId("summary-left")).toBeVisible();
  const left = await paneTransforms("summary-left");
  for (const [id, t] of Object.entries(before)) if (left[id!]) expect(left[id!], id!).toBe(t);
  const lp = await page.locator('[data-testid="summary-left"] .react-flow__pane').boundingBox();
  await page.mouse.move(lp!.x + lp!.width - 20, lp!.y + lp!.height - 20);
  await page.mouse.down();
  await page.mouse.move(lp!.x + lp!.width - 120, lp!.y + lp!.height - 70, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await camera(page, '[data-testid="summary-right"]'))?.raw === (await camera(page, '[data-testid="summary-left"]'))?.raw).toBe(true);
  // the refined pane alone has the added edge
  const addedIn = (pane: string) => page.locator(`[data-testid="${pane}"] .react-flow__edge.icde-edge-added`).count();
  expect(await addedIn("summary-right")).toBeGreaterThan(0);
  expect(await addedIn("summary-left")).toBe(0);
  // owner-only export: token in a header, never in the URL
  const exp = page.waitForRequest((r) => r.url().includes("/comparison-export"));
  const dl = page.waitForEvent("download");
  await page.getByTestId("summary-export-json").click();
  const r = await exp;
  expect(r.headers()["x-session-token"]).toBeTruthy();
  expect(r.url()).not.toContain(r.headers()["x-session-token"]);
  await dl;
  // back to review, then reject instead: no additions, shown gracefully
  await page.getByTestId("summary-back").click();
  await page.getByTestId("decide-reject").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Candidate rejected. Nothing is added; the original graph is unchanged.", { timeout: 20_000 });
  await page.getByTestId("open-summary").click();
  await expect(page.getByTestId("summary-no-additions")).toContainText("No new triples added", { timeout: 20_000 });
  await expect(page.getByTestId("summary-added-value")).toHaveText("0");
  await expect(page.getByTestId("summary-rejected-value")).toHaveText("1");
});

test("A26 refinement experiments: separate page, recorded test runs incl. controls and unfavourable runs, dev aggregates apart", async ({ page }) => {
  await chainToReview(page);
  await page.getByTestId("decide-reject").click();
  await page.getByTestId("open-summary").click();
  await page.getByTestId("summary-adaptation").click();
  const ad = page.getByTestId("adaptation");
  await expect(ad).toContainText("Recorded experiment; your review does not retrain the model.");
  await expect(ad).toContainText("CoDEx-M");
  await expect(page.getByTestId("run-matrix")).toContainText("Frozen model (control)");
  await expect(page.getByTestId("run-matrix")).toContainText(/-\d+\.\d\d/); // unfavourable runs are listed
  await expect(page.getByTestId("record-ap")).toContainText("→", { timeout: 30_000 });
  await expect(page.getByTestId("aggregate-runs")).toContainText("not test results");
  await expect(page.getByTestId("aggregate-runs")).toContainText("+3.80 pp");
  await expect(page.getByTestId("run-matrix")).not.toContainText("3.80");
  await page.getByTestId("adaptation-back").click();
  await expect(ws(page)).toHaveAttribute("data-page", "summary");
});

test("A27 Experimental Evaluation: archive values, recorded zero vs unavailable, metric definition, state kept", async ({ page, request }) => {
  const ev = await (await request.get(`${API}/evaluation/summary`)).json();
  await chainToReview(page);
  await page.getByTestId("decide-accept").click();
  const rev = await attr(page, "data-session-revision");
  await page.getByTestId("nav-evaluation").click();
  const view = page.getByTestId("view-evaluation");
  await expect(view.getByRole("heading", { name: "Candidate Generation on Sparse Graphs" })).toBeVisible({ timeout: 30_000 });
  await expect(view.getByRole("heading", { name: "Embedding Adaptation from User Feedback" })).toBeVisible();
  await expect(view).toContainText("top-200");
  await expect(view).toContainText("not link-prediction Hits@K");
  await page.getByTestId("eval-regime").getByRole("radio", { name: "All ten" }).click();
  await page.getByTestId("eval-table-toggle").click();
  await expect(page.getByTestId("eval-table")).toBeVisible();
  const cells = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-testid="eval-table"] tbody tr')].map((tr) => {
        const c = [...tr.querySelectorAll("td")].map((td) => td.textContent?.trim() ?? "");
        return [c[0], c];
      }),
    ),
  );
  for (const p of ev.pairs as { dataset: string; A0_hits: number | null; V1_hits: number | null; status: string }[]) {
    const c = cells[p.dataset];
    expect(c, p.dataset).toBeTruthy();
    if (p.status === "matched" && p.A0_hits !== null && p.V1_hits !== null) {
      expect(c[3], `${p.dataset} OMNIA`).toBe(p.A0_hits.toLocaleString("en-US"));
      expect(c[4], `${p.dataset} OMNIA+`).toBe(p.V1_hits.toLocaleString("en-US")); // a recorded 0 is printed as 0
    } else expect(c[3], p.dataset).toBe("Comparison unavailable");
  }
  await page.getByTestId("eval-back").click();
  await expect(ws(page)).toHaveAttribute("data-page", "workspace");
  expect(await attr(page, "data-selected")).toBe(JSON.stringify(NELL_CHAIN));
  // session id prefix preserved; revision may bump if evaluation view refreshed the session handle
  expect((await attr(page, "data-session-revision")).split(":")[0]).toBe(rev.split(":")[0]);
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.");
});

// ------------------------------------------------------------------ A28–A31 scenarios, routing, failures

test("A28 Scenario 1: explicit candidate choice; pause/resume and exit keep the work", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await openWorkspace(page);
  await page.getByTestId("scenarios-menu").click();
  await expect(page.getByRole("menuitem")).toHaveText(["1. Exploring and Validating Missing Candidates", "2. KG Refinement through User Feedback"]);
  await page.getByTestId("scenario-1").click();
  await expect(node(page, NELL_CHAIN[0])).toBeVisible({ timeout: 60_000 });
  expect(await attr(page, "data-dataset")).toBe("NELL23K");
  await expect(page.getByTestId("guide-text")).toContainText("observed knowledge graph");
  await explore(page);
  expect(await attr(page, "data-selected")).toBe(""); // the guide never selects for the attendee
  await expect(page.getByTestId("guide-text")).toContainText(/Select .*flowers|candidate/i);
  await selectTriple(page, NELL_CHAIN);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  await page.getByTestId("guide-pause").click();
  await expect(page.getByTestId("guide-bar")).toHaveAttribute("data-paused", "true");
  expect(await attr(page, "data-selected")).toBe(JSON.stringify(NELL_CHAIN));
  await page.getByTestId("guide-resume").click();
  await page.getByTestId("guide-exit").click();
  await expect(page.getByTestId("guide-bar")).toHaveCount(0);
  expect(await attr(page, "data-dataset")).toBe("NELL23K");
  await expect(page.getByTestId("scenario-mode")).toHaveCount(0);
  expect(bad).toEqual([]);
});

test("A28 Scenario 2: CoDEx-M review of more than one candidate, then the recorded experiments", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  await openWorkspace(page);
  await page.getByTestId("scenarios-menu").click();
  await page.getByTestId("scenario-2").click();
  await expect(node(page, CODEX_CASE[0])).toBeVisible({ timeout: 60_000 });
  await explore(page);
  await expect(page.getByTestId("candidate-row")).toHaveCount(2);
  await selectTriple(page, CODEX_CASE);
  await page.getByTestId("next-stage").click();
  await completeStructural(page);
  const next = page.getByTestId("next-stage");
  if (await next.count()) await next.click();
  else await page.getByTestId("continue-without-structural").click();
  await completeSemantic(page);
  const next2 = page.getByTestId("next-stage");
  if (await next2.count()) await next2.click();
  else await page.getByTestId("continue-without-semantic").click();
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toHaveText("Added to the refined KG.", { timeout: 20_000 });
  await page.getByTestId("review-another").click();
  await expect(page.getByTestId("picker-row")).toHaveCount(2);
  await page.getByTestId("picker-row").filter({ hasNotText: "United States" }).first().click();
  await expect(page.getByTestId("view-review")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("decide-reject").click();
  await expect(page.getByTestId("decision-status")).toContainText("Candidate rejected", { timeout: 20_000 });
  await page.getByTestId("open-summary").click();
  await expect(page.getByTestId("summary-reviewed-value")).toHaveText("2", { timeout: 20_000 });
  await expect(page.getByTestId("summary-added-value")).toHaveText("1");
  await page.getByTestId("summary-adaptation").click();
  await expect(page.getByTestId("record-ap")).toContainText("→", { timeout: 30_000 });
  await expect(page.getByTestId("guide-text")).toContainText("do not retrain the model");
  expect(bad).toEqual([]);
});

test("A29 one shell and one vocabulary in free and guided modes; old labels absent; old links validated", async ({ page }) => {
  const OLD = /Structural Validation|Graph Refinement\b|Full screen|Session graph|Regeneration|Your graph completion|How to get started|Hub overview/;
  await page.goto("/icde?icde=1&explore=guided&graph=overview&stage=semantic");
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
  await expect(ws(page)).toHaveAttribute("data-phase", "no-dataset"); // a link without a dataset starts clean
  await expect(page.getByTestId("icde-header")).toContainText("Experimental Evaluation");
  const headerFree = await page.getByTestId("icde-header").locator("nav").getByRole("button").allTextContents();
  await expect(page.locator("body")).not.toContainText(OLD);
  await page.getByTestId("scenarios-menu").click();
  await page.getByTestId("scenario-1").click();
  await expect(node(page, NELL_CHAIN[0])).toBeVisible({ timeout: 60_000 });
  const headerGuided = await page.getByTestId("icde-header").locator("nav").getByRole("button").allTextContents();
  expect(headerGuided.map((t) => t.replace(/\d/g, ""))).toEqual(headerFree.map((t) => t.replace(/\d/g, "")));
  for (const t of ["Candidate Generation", "Structural Filtering", "Semantic Validation", "Interactive Validation"]) await expect(page.getByTestId("workflow-stepper")).toContainText(t);
  await expect(page.locator("body")).not.toContainText(OLD);
  // an unknown dataset in a link is reported, not guessed
  await page.goto("/icde?icde=1&dataset=NOT-A-DATASET");
  await expect(page.getByTestId("notice")).toBeVisible({ timeout: 60_000 });
  await expect(ws(page)).toHaveAttribute("data-phase", "no-dataset");
});

test("A30 deep link restores up to Structural Filtering after reload; back/forward; stale answers and sessions isolated", async ({ page, browser }) => {
  const link = `/icde?icde=1&dataset=NELL23K&entity=${NELL_CHAIN[0]}&candidate=${encodeURIComponent(JSON.stringify(NELL_CHAIN))}&stage=semantic`;
  await page.goto(link);
  await expect(page.getByTestId("view-structural")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("notice")).toContainText("continue from Structural Filtering");
  expect(await attr(page, "data-selected")).toBe(JSON.stringify(NELL_CHAIN));
  await page.reload();
  await expect(page.getByTestId("view-structural")).toBeVisible({ timeout: 60_000 });
  expect(page.url()).not.toMatch(/token|session/i);
  // landing → Get Started → workspace; back and forward
  await page.goto("/paper-demo");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "Start demo", exact: true }).click();
  await expect(ws(page)).toHaveAttribute("data-phase", "no-dataset", { timeout: 60_000 });
  await page.goBack();
  await expect(page.getByTestId("icde-get-started")).toBeVisible();
  await page.goForward();
  await expect(ws(page)).toHaveAttribute("data-phase", "no-dataset", { timeout: 60_000 });
  // a delayed answer for an earlier dataset never overwrites the last choice
  await pickDataset(page, "WD-singer");
  const late = { held: 0, answered: 0 };
  await page.route(`**${API}/datasets/NELL23K**`, async (route) => {
    late.held += 1;
    await new Promise((r) => setTimeout(r, 1500)); // the NELL23K answers arrive after the next choice
    await route.continue().catch(() => undefined);
    late.answered += 1;
  });
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-NELL23K").click();
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-CoDEx-S").click();
  await expect.poll(() => late.held > 0 && late.answered === late.held, { timeout: 30_000 }).toBe(true);
  await expect(page.getByTestId("entity-search")).toBeVisible();
  expect(await attr(page, "data-dataset")).toBe("CoDEx-S");
  await expect.poll(() => attr(page, "data-session-dataset")).toBe("CoDEx-S");
  // two attendees on the same dataset do not see each other's decisions
  const other = await browser.newPage();
  await chainToReview(page);
  await page.getByTestId("decide-accept").click();
  await expect(page.getByTestId("decision-status")).toBeVisible({ timeout: 20_000 });
  await chainToReview(other);
  await expect(other.getByTestId("decision-status")).toHaveCount(0);
  expect(await attr(other, "data-session-revision")).not.toBe(await attr(page, "data-session-revision"));
  await other.close();
});

test("A31 unreachable service: honest error and retry; no fake results", async ({ page }) => {
  let down = true;
  await page.route(`**${API}/**`, async (route) => (down ? route.fulfill({ status: 503, body: "unavailable" }) : route.continue()));
  await page.goto("/icde?icde=1");
  await expect(page.getByTestId("backend-unavailable")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("sidebar")).toHaveCount(0);
  await expect(page.getByTestId("dataset-picker")).toHaveCount(0);
  down = false;
  await page.getByTestId("retry-boot").click();
  await expect(page.getByTestId("sidebar")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("backend-unavailable")).toHaveCount(0);
});

// ------------------------------------------------------------------ A32–A35 responsive, accessibility, terms, network

for (const vp of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 640, height: 360 }, // 1280×720 at 200 % browser zoom
]) {
  test(`A32 responsive ${vp.width}×${vp.height}: no document overflow through the main states`, async ({ page }) => {
    await page.setViewportSize(vp);
    await openWorkspace(page);
    await noHorizontalOverflow(page);
    await pickDataset(page, "NELL23K");
    await pickEntity(page, "flowers", NELL_CHAIN[0]);
    await noHorizontalOverflow(page);
    await explore(page);
    await selectTriple(page, NELL_CHAIN);
    await noHorizontalOverflow(page);
    await expect(page.getByTestId("inspector")).toBeInViewport({ ratio: 0.01 }).catch(async () => {
      await page.getByTestId("inspector").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("inspector")).toBeInViewport({ ratio: 0.01 });
    });
    await page.getByTestId("next-stage").click();
    await completeStructural(page);
    await noHorizontalOverflow(page);
    await page.getByTestId("nav-evaluation").click();
    await expect(page.getByTestId("view-evaluation")).toBeVisible();
    await noHorizontalOverflow(page);
  });
}

test("A33 accessible names, stepper state, live status and non-colour encodings", async ({ page }) => {
  await toCase(page, "NELL23K", "flowers", NELL_CHAIN[0], NELL_CHAIN);
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll(".icde-workspace button, .icde-workspace [role='button'], .icde-workspace input, .icde-workspace select")]
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .filter((e) => {
        const el = e as HTMLElement;
        const name = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title") || el.textContent?.trim() || (el as HTMLInputElement).placeholder || el.closest("label")?.textContent?.trim();
        return !name;
      })
      .map((e) => e.outerHTML.slice(0, 120)),
  );
  expect(unnamed).toEqual([]);
  await expect(page.getByTestId("step-generation")).toHaveAttribute("aria-label", /Step 1: Candidate Generation \(current step\)/);
  await expect(page.getByTestId("step-semantic")).toHaveAttribute("aria-label", /not yet available/);
  await expect(page.getByTestId("instruction")).toHaveAttribute("aria-live", "polite");
  // the legend names every layer in text and line pattern, not by colour alone
  for (const g of ["observed", "candidate"]) await expect(page.getByTestId(`legend-${g}`)).toHaveAttribute("title", /\(.+\)/);
  // keyboard: the stepper is reachable and operable
  await page.getByTestId("step-structural").focus();
  await page.keyboard.press("Enter");
  await expect(ws(page)).toHaveAttribute("data-stage", "structural");
});

test("A34 manuscript vocabulary in every state; no old labels", async ({ page }) => {
  const OLD = /Structural Validation|Graph Refinement\b|Full screen|Exit full screen|Session graph|Your graph completion|Regeneration track|Free explore\b(?![\s\S]*Exit)/;
  await chainToReview(page);
  for (const t of ["Candidate Generation", "Structural Filtering", "Semantic Validation", "Interactive Validation"]) await expect(page.getByTestId("workflow-stepper")).toContainText(t);
  await expect(page.locator("body")).not.toContainText(/Structural Validation|Graph Refinement\b|Full screen|Session graph|Regeneration track/);
  await page.getByTestId("decide-accept").click();
  await page.getByTestId("open-summary").click();
  await expect(page.getByRole("heading", { name: "Knowledge Graph Refinement" })).toBeVisible();
  await expect(page.getByTestId("summary-view")).toContainText("Original KG");
  await expect(page.getByTestId("summary-view")).toContainText("Refined KG");
  await page.getByTestId("nav-evaluation").click();
  await expect(page.getByTestId("view-evaluation")).toContainText("Embedding Adaptation from User Feedback");
  void OLD;
});

test("A35 request audit of a complete walkthrough: only the archive API, no compute, LLM, training or external host", async ({ page, baseURL }) => {
  const bad = gate(page, baseURL!);
  const paths = new Set<string>();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/")) paths.add(`${r.method()} ${u.pathname.replace(/\/sessions\/[0-9a-f]+/, "/sessions/:id")}`);
  });
  await chainToReview(page);
  await page.getByTestId("decide-accept").click();
  await page.getByTestId("open-summary").click();
  await page.getByTestId("summary-adaptation").click();
  await expect(page.getByTestId("record-ap")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("adaptation-back").click();
  await page.getByTestId("nav-evaluation").click();
  await expect(page.getByTestId("eval-chart")).toBeVisible({ timeout: 30_000 });
  expect(bad).toEqual([]);
  for (const p of paths) expect(p, p).toMatch(new RegExp(`^(GET|POST) ${API.replace(/\//g, "\\/")}\\/`));
  test.info().annotations.push({ type: "api-paths", description: [...paths].sort().join("\n") });
});
