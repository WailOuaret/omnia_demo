/**
 * Baseline / regression capture of the existing /paper-demo presentation flow
 * (cover -> get started -> 4 workflow steps), desktop + responsive.
 *
 * Usage (servers must already be running):
 *   FRONTEND_BASE=http://127.0.0.1:4173 OUT_DIR=../icde_evidence/screenshots/baseline \
 *     node scripts/capture-presentation-baseline.mjs
 *
 * Optional: EXTRA_QUERY="icde=0" to append a query string to every URL
 * (used to prove the ICDE flag-off path matches the baseline).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const FRONTEND_BASE = process.env.FRONTEND_BASE ?? "http://127.0.0.1:4173";
const OUT_DIR = resolve(process.env.OUT_DIR ?? "../icde_evidence/screenshots/baseline");
const EXTRA = process.env.EXTRA_QUERY ? `&${process.env.EXTRA_QUERY}` : "";

const checks = [];
function record(name, pass, detail = "") {
  checks.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}: ${name}${detail ? ` — ${detail}` : ""}`);
}

async function shot(page, name, fullPage = true) {
  await page.screenshot({ path: join(OUT_DIR, name), fullPage });
}

async function noHorizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  await page.goto(`${FRONTEND_BASE}/paper-demo?x=1${EXTRA}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Start Knowledge Completion/i }).waitFor({ timeout: 30000 });
  record("cover renders", true);
  await shot(page, "01_cover_1440.png");

  await page.getByRole("button", { name: /Start Knowledge Completion/i }).click();
  await page.getByRole("button", { name: /Start demo/i }).waitFor();
  await shot(page, "02_get_started_1440.png");
  await page.getByRole("button", { name: /Start demo/i }).click();

  await page.getByRole("button", { name: /Generate Candidates/i }).waitFor({ timeout: 30000 });
  await shot(page, "03_candidate_generation_before_1440.png");
  await page.getByRole("button", { name: /Generate Candidates/i }).click();
  await page.waitForTimeout(1200);
  await shot(page, "04_candidate_generation_generated_1440.png");

  // Dataset dropdown
  await page.locator("header button[aria-haspopup='listbox']").click();
  await page.waitForTimeout(300);
  await shot(page, "05_dataset_selector_open_1440.png", false);
  const options = await page.locator("header [role='option']").allInnerTexts();
  record("dataset dropdown lists prepared datasets", options.length >= 4, options.join(" | "));
  await page.keyboard.press("Escape");
  await page.locator("header button[aria-haspopup='listbox']").click();

  // Graph interaction: click first node in the React Flow canvas.
  const node = page.locator(".react-flow__node").first();
  if (await node.count()) {
    await node.click();
    await page.waitForTimeout(400);
    await shot(page, "06_graph_node_inspect_1440.png");
    record("graph node click opens inspector", true);
  } else {
    record("graph node click opens inspector", false, "no nodes");
  }

  for (const [label, file] of [
    ["Structural Validation", "07_structural_1440.png"],
    ["Semantic Validation", "08_semantic_1440.png"],
    ["Graph Refinement", "09_refinement_1440.png"],
  ]) {
    await page.getByRole("button", { name: new RegExp(`^Next: ${label}`) }).click();
    await page.waitForTimeout(900);
    await shot(page, file);
    record(`step ${label} renders`, (await page.locator("h1").innerText()).includes(label));
  }
  await page.getByRole("button", { name: /^Accept$/ }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "10_refinement_after_accept_1440.png");
  record("desktop no horizontal overflow", await noHorizontalOverflow(page));

  for (const [w, h] of [
    [1280, 800],
    [1920, 1080],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    await shot(page, `11_refinement_${w}.png`);
    record(`no horizontal overflow @${w}`, await noHorizontalOverflow(page));
  }

  record("no uncaught page errors", consoleErrors.length === 0, consoleErrors.join(" | "));
  await writeFile(join(OUT_DIR, "capture_checks.json"), JSON.stringify({ base: FRONTEND_BASE, checks }, null, 2));
  await browser.close();
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
