// Screenshots of the graph-exploration release from the running archive service (real data, no mockups).
//   FRONTEND_BASE=http://127.0.0.1:8011 OUT_DIR=../icde_evidence/graph_release/screenshots node scripts/capture-graph-release.mjs
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
const BASE = process.env.FRONTEND_BASE ?? "http://127.0.0.1:8011";
const OUT = process.env.OUT_DIR ?? "../icde_evidence/graph_release/screenshots";
mkdirSync(OUT, { recursive: true });
const log = [];
const browser = await chromium.launch();
async function shot(page, name, fn) {
  try {
    await fn();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    log.push({ name, ok: true });
  } catch (e) {
    log.push({ name, ok: false, error: String(e).slice(0, 300) });
  }
}
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const external = [];
page.on("request", (r) => { const u = new URL(r.url()); if (!["data:", "blob:"].includes(u.protocol) && u.host !== new URL(BASE).host) external.push(u.href); });
const node = (id) => page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${id}"]`);
async function english() {
  await page.goto(`${BASE}/icde?icde=1&dataset=CoDEx-M&explore=free`);
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: "clear all" }).click();
  await page.getByTestId("entity-search").fill("Q1860");
  await page.getByTestId("entity-result-Q1860").click();
  await node("Q1860").waitFor({ timeout: 60000 });
  await page.waitForTimeout(1200);
}
await shot(page, "01_original_cover", async () => { await page.goto(`${BASE}/paper-demo`); await page.getByRole("button", { name: /Start Knowledge Completion/i }).waitFor(); });
await shot(page, "02_original_get_started", async () => { await page.getByRole("button", { name: /Start Knowledge Completion/i }).click(); await page.getByRole("button", { name: /Start demo/i }).waitFor(); });
await shot(page, "03_observed_1hop_hub_60_120", english);
await shot(page, "04_hub_grouped_preview", async () => { await node("Q1860").click({ button: "right" }); await page.getByTestId("menu-preview").click(); await page.getByTestId("expansion-summary").waitFor(); await page.getByTestId("group-in-P1412").check(); await page.getByTestId("expansion-page-size").selectOption("24"); await page.getByTestId("expansion-browse").click(); await page.getByTestId("expansion-page").waitFor(); });
await shot(page, "05_pages_1_2_3_merged", async () => { for (let i = 0; i < 3; i++) { await page.getByTestId("expansion-apply").click(); await page.waitForTimeout(900); } });
await shot(page, "06_after_expansion_fit", async () => { await page.keyboard.press("Escape"); await page.getByTestId("fit").click(); });
await shot(page, "07_branch_collapsed", async () => { await node("Q1860").click({ button: "right" }); await page.getByTestId("menu-collapse").click(); await page.getByTestId("fit").click(); });
await shot(page, "08_node_inspector_exact_counts", async () => { await node("Q1860").click(); await page.getByTestId("node-inspector").waitFor(); });
await shot(page, "09_two_hop_capped", async () => { await page.getByTestId("hops").getByRole("radio", { name: "2 hops" }).click(); await page.waitForTimeout(1500); await page.getByTestId("fit").click(); });
await shot(page, "10_recentered_back_available", async () => { const any = page.locator('[data-testid="icde-graph"] .react-flow__node').nth(3); await any.click({ button: "right" }); await page.getByTestId("menu-recenter").click(); await page.waitForTimeout(1500); });
await shot(page, "11_scenario1_candidate_overlay", async () => { await page.goto(`${BASE}/icde?icde=1&scenario=1`); await page.getByTestId("rule-evidence").waitFor({ timeout: 45000 }); });
await shot(page, "12_evidence_focus_rule_path", async () => { await page.getByRole("button", { name: /Focus on graph/i }).first().click(); });
await shot(page, "13_compare_side_by_side", async () => { await page.getByTestId("exit-focus").click().catch(() => {}); await page.getByTestId("compare-layout").getByRole("radio", { name: "side by side" }).click(); });
await shot(page, "14_structural_stage_same_candidate", async () => { await page.getByTestId("compare-layout").getByRole("radio", { name: "overlay" }).click(); await page.getByTestId("step-structural").click(); });
await shot(page, "15_semantic_stage_same_candidate", async () => { await page.getByTestId("step-semantic").click(); await page.getByTestId("semantic-record").waitFor({ timeout: 20000 }); });
await shot(page, "16_scenario2_review_and_refined", async () => { await page.goto(`${BASE}/icde?icde=1&scenario=2`); await page.getByTestId("session-panel").waitFor({ timeout: 45000 }); });
await shot(page, "17_recorded_adaptation", async () => { await page.getByTestId("tray-adaptation").click(); await page.getByTestId("record-ap").waitFor({ timeout: 30000 }); });
await shot(page, "18_evaluation", async () => { await page.getByTestId("nav-evaluation").click(); await page.getByTestId("eval-outcome").waitFor(); });
await shot(page, "19_presenter", async () => { await page.goto(`${BASE}/icde?icde=1&scenario=1`); await page.getByTestId("rule-evidence").waitFor({ timeout: 45000 }); await page.getByRole("button", { name: /^Presenter$/ }).click(); });
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const mp = await m.newPage();
await shot(mp, "20_mobile_390_expansion_sheet", async () => {
  await mp.goto(`${BASE}/icde?icde=1&dataset=CoDEx-M&explore=free`);
  await mp.locator(".react-flow__node").first().waitFor({ timeout: 60000 });
  await mp.getByTestId("mobile-explore").click();
  await mp.getByRole("button", { name: "clear all" }).click();
  await mp.getByTestId("entity-search").fill("Q1860");
  await mp.getByTestId("entity-result-Q1860").click();
  const n = mp.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]');
  await n.waitFor({ timeout: 60000 });
  await n.click({ button: "right" });
  await mp.getByTestId("menu-preview").click();
  await mp.getByTestId("expansion-summary").waitFor();
});
const t = await browser.newContext({ viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1 });
const tp = await t.newPage();
await shot(tp, "21_tablet_768", async () => { await tp.goto(`${BASE}/icde?icde=1&scenario=1`); await tp.getByTestId("icde-graph").waitFor({ timeout: 45000 }); });
writeFileSync(`${OUT}/capture_log.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), shots: log, external_requests: external }, null, 1));
console.log(log.map((x) => `${x.ok ? "ok  " : "FAIL"} ${x.name}${x.ok ? "" : " — " + x.error}`).join("\n"));
console.log("external requests:", external.length);
await browser.close();
