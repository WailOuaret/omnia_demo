// Screenshots of the simple demo release from the running archive service (real data, real browser, no mockups).
//   FRONTEND_BASE=http://127.0.0.1:8011 OUT_DIR=../icde_evidence/simple_release/screenshots node scripts/capture-simple-demo.mjs
// Writes <OUT_DIR>/manifest.json (name, viewport, ok/error, what the screen shows) and a network summary.
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.FRONTEND_BASE ?? "http://127.0.0.1:8011";
const OUT = process.env.OUT_DIR ?? "../icde_evidence/simple_release/screenshots";
const API = "/api/icde/archive/v1";
const FORBIDDEN = /(candidates\/live|structural\/(score|reproduce)|semantic\/run|ollama|\/adapt(ation\/reset)?$|\/jobs|pipeline|\/api\/icde\/v1\/)/;
mkdirSync(OUT, { recursive: true });
const manifest = [];
const net = { requests: 0, api: 0, external: [], forbidden: [], byPath: {} };
const browser = await chromium.launch();

async function context(viewport, extra = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, acceptDownloads: true, ...extra });
  const page = await ctx.newPage();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (["data:", "blob:"].includes(u.protocol)) return;
    net.requests += 1;
    if (u.host !== new URL(BASE).host) net.external.push(u.href);
    if (u.pathname.startsWith("/api/")) {
      net.api += 1;
      const p = u.pathname.replace(/\/sessions\/[0-9a-f]+/, "/sessions/{id}").replace(/\/datasets\/[^/]+/, "/datasets/{ds}");
      net.byPath[p] = (net.byPath[p] ?? 0) + 1;
      if (!u.pathname.startsWith(API + "/") || FORBIDDEN.test(u.pathname)) net.forbidden.push(u.pathname);
    }
  });
  return { ctx, page };
}

async function shot(page, name, what, fn, opts = {}) {
  const vp = page.viewportSize();
  try {
    await fn();
    await page.waitForTimeout(opts.wait ?? 900);
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: Boolean(opts.full) });
    manifest.push({ name: `${name}.png`, viewport: `${vp.width}x${vp.height}`, ok: true, shows: what });
    console.log("OK  ", name);
  } catch (e) {
    manifest.push({ name: `${name}.png`, viewport: `${vp.width}x${vp.height}`, ok: false, shows: what, error: String(e).slice(0, 300) });
    console.log("FAIL", name, String(e).slice(0, 200));
  }
}

const gnodes = (page) => page.locator('[data-testid="icde-graph"] .react-flow__node');
async function scenarioOne(page) {
  await page.goto(`${BASE}/icde?icde=1&scenario=1`);
  await page.getByTestId("guide-text").waitFor({ timeout: 60000 });
  await gnodes(page).first().waitFor({ timeout: 60000 });
}

// ---------------------------------------------------------------- desktop 1440 × 900: the whole journey
{
  const { ctx, page } = await context({ width: 1440, height: 900 });
  await shot(page, "01_original_cover_1440", "Original cover (unchanged artwork, title, Start Knowledge Completion)", async () => {
    await page.goto(`${BASE}/paper-demo`);
    await page.getByRole("button", { name: /Start Knowledge Completion/i }).waitFor({ timeout: 30000 });
  });
  await shot(page, "02_original_get_started_1440", "Original Get Started page (four numbered steps, Start demo)", async () => {
    await page.getByRole("button", { name: /Start Knowledge Completion/i }).click();
    await page.getByRole("button", { name: /Start demo/i }).waitFor();
  });
  await shot(page, "03_clean_generation_original_graph_1440", "Start demo → scenario 1 opens on the original graph with “Choose an entity or explore its neighbours”", async () => {
    await page.getByRole("button", { name: /Start demo/i }).click();
    await page.getByTestId("guide-text").waitFor({ timeout: 60000 });
    await gnodes(page).first().waitFor({ timeout: 60000 });
  });
  await shot(page, "04_overlay_omnia_omniaplus_1440", "Explore candidates: recorded OMNIA / OMNIA+ proposals for the confirmed region, selected case", async () => {
    await page.getByTestId("guide-next").click();
    await page.getByTestId("rule-evidence").waitFor({ timeout: 45000 });
  });
  await shot(page, "05_focused_evidence_1440", "Show evidence: the observed rule path and its relation labels, other elements dimmed", async () => {
    await page.getByTestId("guide-next").click();
    await page.getByTestId("exit-focus").waitFor({ timeout: 20000 });
  });
  await shot(page, "06_fullscreen_graph_1440", "Full screen graph workspace (same mounted graph, compact stage bar, drawers closed)", async () => {
    await page.getByTestId("fullscreen-toggle").click();
  });
  await shot(page, "07_fullscreen_drawers_1440", "Full screen with the explorer and details drawers opened on demand", async () => {
    await page.getByTestId("x-explorer").click();
    await page.getByTestId("x-inspector").click();
  });
  await shot(page, "08_structural_evidence_1440", "Structural Validation: same triple; no recorded TransE score is reported honestly (not a rejection)", async () => {
    await page.getByTestId("x-explorer").click();
    await page.getByTestId("step-structural").click();
    await page.getByTestId("view-structural").waitFor();
  });
  await shot(page, "09_semantic_evidence_1440", "Semantic Validation: recorded verdict; raw response and prompt behind details; retrieved context not recorded", async () => {
    await page.getByTestId("step-semantic").click();
    await page.getByTestId("semantic-record").waitFor({ timeout: 20000 });
    await page.keyboard.press("Escape");
  });
  await shot(page, "10_review_decisions_1440", "Graph Refinement: Accept / Reject / Uncertain / Correct; the accepted edge turns solid green", async () => {
    await page.getByTestId("step-refinement").click();
    await page.getByTestId("decide-accept").click();
    await page.waitForFunction(() => /1 relationship/.test(document.querySelector('[data-testid="session-counts"]')?.textContent ?? ""), null, { timeout: 20000 });
  });
  const t0 = Date.now();
  await shot(page, "11_summary_original_vs_refined_1440", "Completion summary: cards and Original vs Your refined graph side by side", async () => {
    await page.getByTestId("open-summary").click();
    await page.getByTestId("summary-card-added-value").filter({ hasText: "1" }).waitFor({ timeout: 20000 });
  });
  const summaryMs = Date.now() - t0;
  await shot(page, "12_summary_full_page_1440", "Completion summary, full page: chart, Your review row, changes list, export and next actions", async () => {}, { full: true });
  await shot(page, "13_summary_methods_side_by_side_1440", "Compare OMNIA / OMNIA+ panes with shared positions", async () => {
    await page.getByTestId("summary-compare").getByRole("radio", { name: /Compare OMNIA/ }).click();
  });
  await shot(page, "14_summary_fullscreen_1440", "Completion comparison in full screen", async () => {
    await page.getByTestId("summary-fullscreen").click();
  });
  await page.keyboard.press("Escape");
  await shot(page, "15_evaluation_1440", "Evaluation Performance: separate archived matched-budget results", async () => {
    await page.getByTestId("nav-evaluation").click();
    await page.getByTestId("eval-outcome").waitFor({ timeout: 30000 });
  });
  const mem = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
  manifest.push({ name: "_metrics", summary_open_to_counts_ms: summaryMs, js_heap_mb_after_journey: mem, note: "local loopback, one run; not a production claim" });
  await ctx.close();
}

// ---------------------------------------------------------------- desktop: exploration details, region, stale state, rich summary
{
  const { ctx, page } = await context({ width: 1440, height: 900 });
  await shot(page, "16_expansion_preview_1440", "Expand neighbours of a hub (CoDEx-M English): exact relation–direction groups, paging", async () => {
    await page.goto(`${BASE}/icde?icde=1&dataset=CoDEx-M&explore=free`);
    await gnodes(page).first().waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: "clear all" }).click();
    await page.getByTestId("entity-search").fill("Q1860");
    await page.getByTestId("entity-result-Q1860").click();
    const n = page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]');
    await n.waitFor({ timeout: 60000 });
    await page.waitForTimeout(800);
    await n.click({ button: "right" });
    await page.getByTestId("menu-preview").click();
    await page.getByTestId("expansion-summary").waitFor({ timeout: 30000 });
    await page.getByTestId("group-in-P1412").check();
    await page.getByTestId("expansion-browse").click();
    await page.getByTestId("expansion-page").waitFor({ timeout: 30000 });
  });
  await page.keyboard.press("Escape");
  await shot(page, "17_selected_region_1440", "Selected nodes (Ctrl-click) → “Use selected nodes” → graph region", async () => {
    await page.goto(`${BASE}/icde?icde=1&dataset=WD-singer&explore=free`);
    await gnodes(page).first().waitFor({ timeout: 60000 });
    await page.getByTestId("fit").click();
    await page.waitForTimeout(500);
    await gnodes(page).nth(1).click({ modifiers: ["Control"] });
    await gnodes(page).nth(2).click({ modifiers: ["Control"] });
    await gnodes(page).nth(3).click({ modifiers: ["Control"] });
    await page.getByTestId("use-selected").click();
  });
  await shot(page, "18_region_candidates_1440", "Explore candidates for the selected region (recorded, top-ranked, starting in this region)", async () => {
    await page.getByTestId("load-archived").click();
    await page.getByTestId("candidate-counts").waitFor({ timeout: 30000 });
  });
  await shot(page, "19_stale_region_1440", "Region changed — update candidates (old list kept and marked, never shown as current)", async () => {
    await page.getByTestId("scope-mode").getByRole("radio", { name: /Visible/ }).click();
    await page.getByTestId("stale-region").waitFor();
  });
  await shot(page, "20_stored_candidates_summary_chart_1440", "Stored candidates, candidates touching the region: summary chart with shared / method-only bars and table alternative", async () => {
    await page.getByTestId("advanced-options").locator("summary").click();
    await page.getByTestId("policy").getByRole("radio", { name: "touches region" }).click();
    await page.getByTestId("population").getByRole("radio", { name: "Stored candidates" }).click();
    await page.getByTestId("stale-update").click();
    await page.getByTestId("candidate-row").first().waitFor({ timeout: 30000 });
    await page.getByTestId("step-refinement").click();
    await page.getByTestId("open-summary").click();
    await page.getByTestId("summary-chart").waitFor({ timeout: 30000 });
    await page.getByTestId("summary-chart-section").scrollIntoViewIfNeeded();
  });
  await shot(page, "21_summary_changes_list_1440", "Exact changes list: OMNIA+ only tab with paging and search", async () => {
    await page.getByTestId("summary-tab-omnia_plus_only").click();
    await page.getByTestId("summary-row").first().waitFor({ timeout: 20000 });
    await page.getByTestId("summary-changes").scrollIntoViewIfNeeded();
  });
  await shot(page, "22_summary_reveal_row_1440", "A list row revealed in the method panes (differences only)", async () => {
    await page.getByTestId("summary-row").first().click();
    await page.getByTestId("summary-diff").check();
    await page.getByTestId("summary-compare-panel").scrollIntoViewIfNeeded();
  });
  await ctx.close();
}

// ---------------------------------------------------------------- scenario 2 (CoDEx-M review → summary → recorded adaptation)
{
  const { ctx, page } = await context({ width: 1440, height: 900 });
  await shot(page, "23_scenario2_review_1440", "Scenario 2: CoDEx-M review of a recorded proposal", async () => {
    await page.goto(`${BASE}/icde?icde=1`);
    await page.getByTestId("scenarios-menu").click();
    await page.getByTestId("scenario-2").click();
    await page.getByTestId("decision-bar").waitFor({ timeout: 60000 });
  });
  await shot(page, "24_scenario2_summary_1440", "Scenario 2: completion summary after a rejection (nothing removed from the original graph)", async () => {
    await page.getByTestId("decide-reject").click();
    await page.waitForTimeout(1200);
    await page.getByTestId("guide-next").click();
    await page.getByTestId("summary-view").waitFor();
  });
  await shot(page, "25_recorded_adaptation_1440", "Recorded CoDEx-M feedback experiments (separate from this session)", async () => {
    await page.getByTestId("guide-next").click();
    await page.getByTestId("record-ap").waitFor({ timeout: 30000 });
  });
  await ctx.close();
}

// ---------------------------------------------------------------- 1920, 768, 390 and 200 % zoom
for (const [w, h, tag] of [[1920, 1080, "1920"], [768, 1024, "768"]]) {
  const { ctx, page } = await context({ width: w, height: h });
  await shot(page, `30_evidence_${tag}`, `Scenario 1 with evidence at ${w}px`, async () => {
    await scenarioOne(page);
    await page.getByTestId("guide-next").click();
    await page.getByTestId("rule-evidence").waitFor({ timeout: 45000 });
  });
  await shot(page, `31_summary_${tag}`, `Completion summary at ${w}px`, async () => {
    if (await page.getByTestId("step-refinement").isVisible()) await page.getByTestId("step-refinement").click();
    else await page.getByTestId("stage-select").selectOption("refinement");
    if (await page.getByTestId("mobile-inspect").isVisible()) await page.getByTestId("mobile-inspect").click();
    await page.getByTestId("decide-accept").click();
    await page.waitForTimeout(1200);
    await page.getByTestId("open-summary").click();
    await page.getByTestId("summary-card-added-value").filter({ hasText: "1" }).waitFor({ timeout: 20000 });
  });
  await ctx.close();
}
{
  const { ctx, page } = await context({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await shot(page, "40_mobile_390_graph_first", "390px: graph first, bottom tab bar for details / candidates / search", async () => {
    await scenarioOne(page);
  });
  await shot(page, "41_mobile_390_fullscreen", "390px: full screen graph", async () => {
    await page.getByTestId("fullscreen-toggle").click();
  });
  await shot(page, "42_mobile_390_summary", "390px: completion summary", async () => {
    await page.getByTestId("fullscreen-toggle").click();
    await page.getByTestId("guide-next").click();
    await page.getByTestId("rule-evidence").waitFor({ timeout: 45000 }).catch(() => undefined);
    await page.getByTestId("stage-select").selectOption("refinement");
    await page.getByTestId("mobile-inspect").click();
    await page.getByTestId("decide-accept").click();
    await page.waitForTimeout(1200);
    await page.getByTestId("open-summary").click();
    await page.getByTestId("summary-cards").waitFor({ timeout: 20000 });
  });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  manifest.push({ name: "_mobile_390_scrollWidth", value: sw });
  await ctx.close();
}
{
  // browser zoom 200 % on a 1440 px window = 720 CSS px at device scale 2
  const { ctx, page } = await context({ width: 720, height: 450 }, { deviceScaleFactor: 2 });
  await shot(page, "50_zoom200_workspace", "200% zoom (1440 px window): workspace reflows, no clipped primary controls", async () => {
    await scenarioOne(page);
  });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  manifest.push({ name: "_zoom200_scrollWidth", value: sw });
  await ctx.close();
}

await browser.close();
writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ captured_at: new Date().toISOString(), base: BASE, screenshots: manifest }, null, 1));
writeFileSync(`${OUT}/../network_summary.json`, JSON.stringify({ ...net, external_count: net.external.length, forbidden_count: net.forbidden.length }, null, 1));
const failed = manifest.filter((m) => m.ok === false);
console.log(`\n${manifest.filter((m) => m.ok).length} screenshots, ${failed.length} failed; external requests ${net.external.length}; forbidden ${net.forbidden.length}`);
if (failed.length || net.external.length || net.forbidden.length) process.exitCode = 1;
