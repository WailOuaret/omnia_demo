/**
 * Performance of the final demo, measured in a real browser on recorded data (no invented targets).
 *
 *   node frontend/scripts/measure-final-demo-performance.mjs <finalBase> [baselineBase] [runs] [outFile]
 *
 * Both builds should be served the same way and read the same archive service (e.g. one static server per
 * build proxying /api to the archive). Comparable page loads (landing, workspace boot, Scenario 1 graph) are
 * measured for both builds in fresh browser contexts; the interactions of the new workflow (search, retrieval,
 * stage transitions, Graph Explorer, expansion) exist only in the final build and are measured there. Times are
 * milliseconds from the action to the first animation frame in which its result is in the DOM.
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

const [FINAL, BASELINE, RUNS = "9", OUT] = process.argv.slice(2);
const runs = Number(RUNS);
const NELL = ["concept_agriculturalproduct_flowers", "concept:agriculturalproducttoattractinsect", "concept_insect_insects"];

const q = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const summary = (xs) => ({ n: xs.length, p50: Math.round(q(xs, 50)), p95: Math.round(q(xs, 95)), min: Math.round(Math.min(...xs)), max: Math.round(Math.max(...xs)) });

/** Click (in the page) and time until a selector is present, at animation-frame resolution. */
const timed = async (page, click, done) => {
  await page.waitForSelector(click, { state: "attached", timeout: 30_000 });
  return page.evaluate(
    ([c, d]) =>
      new Promise((resolve, reject) => {
        const el = document.querySelector(c);
        if (!el) return reject(new Error(`missing ${c}`));
        const t0 = performance.now();
        el.click();
        const limit = t0 + 60_000;
        const check = () => (document.querySelector(d) ? resolve(performance.now() - t0) : performance.now() > limit ? reject(new Error(`timeout ${d}`)) : requestAnimationFrame(check));
        check();
      }),
    [click, done],
  );
};
/** Type into a search box and time until the target result is listed and the search has finished. */
const typed = (page, input, text, done) =>
  page.evaluate(
    ([i, t, d]) =>
      new Promise((resolve, reject) => {
        const el = document.querySelector(i);
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        const t0 = performance.now();
        setter.call(el, t);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        const limit = t0 + 60_000;
        const busy = () => (document.querySelector('[data-testid="sidebar"]')?.textContent ?? "").includes("Searching");
        const check = () => (document.querySelector(d) && !busy() ? resolve(performance.now() - t0) : performance.now() > limit ? reject(new Error(`timeout ${d}`)) : requestAnimationFrame(check));
        check();
      }),
    [input, text, done],
  );
/**
 * Navigation start → the moment the selector is in the DOM (recorded in the page by a MutationObserver, so the
 * harness's own polling is not counted); for the workspace also after the dataset list has been received.
 * Fresh context, empty cache.
 */
async function load(browser, url, selector, waitDatasets) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(
    ({ sel, ds }) => {
      const ready = () => document.querySelector(sel) && (!ds || performance.getEntriesByType("resource").some((e) => /\/datasets(\?|$)/.test(e.name) && e.responseEnd > 0));
      const mo = new MutationObserver(() => {
        if (window.__ready === undefined && ready()) {
          window.__ready = performance.now();
          mo.disconnect();
        }
      });
      mo.observe(document, { childList: true, subtree: true, attributes: true });
    },
    { sel: selector, ds: Boolean(waitDatasets) },
  );
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "commit" });
  await page.waitForFunction(() => window.__ready !== undefined, null, { timeout: 60_000 });
  const m = await page.evaluate(() => ({
    at: window.__ready,
    fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
    domNodes: document.getElementsByTagName("*").length,
  }));
  await ctx.close();
  return m;
}

const browser = await chromium.launch({ args: ["--enable-precise-memory-info"] });
const result = { runs, measuredAt: new Date().toISOString(), browser: browser.version(), viewport: "1440x900", pageLoads: {}, interactions: {}, remounts: null };

const LOADS = [
  { id: "landing", path: "/paper-demo", selector: "button" },
  { id: "workspace-boot", path: "/icde?icde=1", selector: '[data-testid="dataset-picker"]', waitDatasets: true },
  { id: "scenario-1-graph", path: "/icde?icde=1&scenario=1", selector: '[data-testid="icde-graph"] .react-flow__node[data-id="Q259379"]' },
];
for (const [name, base] of [["final", FINAL], ["baseline", BASELINE]]) {
  if (!base) continue;
  result.pageLoads[name] = {};
  for (const l of LOADS) {
    const xs = [];
    for (let i = 0; i < runs + 1; i++) xs.push(await load(browser, base + l.path, l.selector, l.waitDatasets));
    const warm = xs.slice(1); // the first run warms the service and the disk cache of the archive
    result.pageLoads[name][l.id] = {
      readyMs: summary(warm.map((m) => m.at)),
      fcpMs: warm.every((m) => m.fcp !== null) ? summary(warm.map((m) => m.fcp)) : null, // null: no paint entry before the selector
      heapMB: Number(q(warm.map((m) => m.heapMB), 50).toFixed(1)),
      domNodes: q(warm.map((m) => m.domNodes), 50),
    };
  }
}

// interactions of the final workflow
const I = {};
const add = (k, v) => (I[k] ??= []).push(v);
for (let i = 0; i < runs; i++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${FINAL}/icde?icde=1`);
  await page.waitForSelector('[data-testid="dataset-picker"]', { timeout: 60_000 });
  await page.getByTestId("dataset-picker").click();
  add("open-dataset", await timed(page, '[data-testid="dataset-option-NELL23K"]', '[data-testid="entity-search"]'));
  // a search whose result is not among the suggestions (the guided case entities are suggested)
  add("entity-search", await typed(page, '[data-testid="entity-search"]', "raccoons", '[data-testid="entity-result-concept_mammal_raccoons"]'));
  await page.getByTestId("entity-search").fill("flowers");
  await page.locator('[data-testid="sidebar"]').getByText(/\d+ match/).waitFor({ timeout: 30_000 });
  add("observed-graph", await timed(page, `[data-testid="entity-result-${NELL[0]}"]`, `[data-testid="icde-graph"] .react-flow__node[data-id="${NELL[0]}"]`));
  add("candidate-retrieval", await timed(page, '[data-testid="load-archived"]', '[data-testid="candidate-row"]'));
  add("select-candidate", await timed(page, `li[data-key='${JSON.stringify(NELL)}'] [data-testid="candidate-row"]`, '[data-testid="provenance"]'));
  add("graph-explorer-open", await timed(page, '[data-testid="fullscreen-toggle"]', '.icde-workspace[data-expanded="true"]'));
  add("graph-explorer-close", await timed(page, '[data-testid="x-exit"]', '.icde-workspace[data-expanded="false"]'));
  // node elements added or removed while moving through the stages (0 = the graph is never remounted)
  await page.evaluate(() => {
    window.__remounts = 0;
    const root = document.querySelector('[data-testid="icde-graph"] .react-flow__nodes');
    window.__mo = new MutationObserver((ms) => ms.forEach((m) => (window.__remounts += [...m.addedNodes, ...m.removedNodes].filter((n) => n.classList?.contains("react-flow__node")).length)));
    window.__mo.observe(root, { childList: true });
  });
  add("stage-to-structural", await timed(page, '[data-testid="next-stage"]', '[data-testid="view-structural"]'));
  add("inspect-structural", await timed(page, '[data-testid="inspect-structural"]', '[data-testid="transe-distance"]'));
  add("stage-to-semantic", await timed(page, '[data-testid="next-stage"]', '[data-testid="view-semantic"]'));
  add("inspect-semantic", await timed(page, '[data-testid="inspect-semantic"]', '[data-testid="semantic-verdict"]'));
  add("stage-to-review", await timed(page, '[data-testid="next-stage"]', '[data-testid="decision-bar"]'));
  add("stage-back-to-generation", await timed(page, '[data-testid="step-generation"]', '[data-testid="provenance"]'));
  add("remounts", await page.evaluate(() => window.__remounts));
  await page.getByTestId("step-refinement").click();
  add("decision-accept", await timed(page, '[data-testid="decide-accept"]', '[data-testid="decision-status"]'));
  add("open-summary", await timed(page, '[data-testid="open-summary"]', '[data-testid="summary-row"]'));
  add("open-experiments", await timed(page, '[data-testid="summary-adaptation"]', '[data-testid="record-ap"]'));
  await page.getByTestId("adaptation-back").click();
  add("open-evaluation", await timed(page, '[data-testid="nav-evaluation"]', '[data-testid="eval-chart"]'));
  await page.getByTestId("eval-back").click();
  // expansion of a hub (CoDEx-M English, 4,024 incident triples)
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId("dataset-option-CoDEx-M").click();
  await page.waitForSelector('[data-testid="entity-search"]');
  await typed(page, '[data-testid="entity-search"]', "Q1860", '[data-testid="entity-result-Q1860"]');
  await page.getByTestId("entity-result-Q1860").click();
  const hub = page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]');
  await hub.waitFor({ timeout: 60_000 });
  await hub.click({ button: "right" });
  add("expansion-preview", await timed(page, '[data-testid="menu-preview"]', '[data-testid="group-in-P1412"]'));
  await page.getByTestId("group-in-P1412").check();
  add("expansion-browse-48", await (async () => {
    await page.getByTestId("expansion-page-size").selectOption("48");
    return timed(page, '[data-testid="expansion-browse"]', '[data-testid="expansion-page"]');
  })());
  await ctx.close();
}
const remounts = I.remounts;
delete I.remounts;
for (const [k, xs] of Object.entries(I)) result.interactions[k] = summary(xs);
result.remounts = { perRun: remounts, total: remounts.reduce((a, b) => a + b, 0) };
await browser.close();

const json = JSON.stringify(result, null, 2);
if (OUT) writeFileSync(OUT, json + "\n");
console.log(json);
