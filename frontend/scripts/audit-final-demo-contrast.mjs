// Text contrast audit of the ICDE demo (WCAG 2.x ratio) through a complete walkthrough on the real archive.
// Usage: node frontend/scripts/audit-final-demo-contrast.mjs [baseURL] [outFile]
// For every visible element with its own text it composites the text colour (with the opacity of its
// ancestors) over the first opaque background behind it and reports ratios below 4.5:1 (3:1 for large text).
// Text inside disabled controls and the deliberately faded context of the graph's focus mode are counted
// apart, not hidden. No secrets or response bodies are written.
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? process.env.FRONTEND_BASE ?? "http://127.0.0.1:8013";
const OUT = process.argv[3] ?? null;
const NELL = ["concept_agriculturalproduct_flowers", "concept:agriculturalproducttoattractinsect", "concept_insect_insects"];

function audit() {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 0];
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const over = (top, a, base) => top.map((v, i) => v * a + base[i] * (1 - a));
  const background = (el) => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let base = [255, 255, 255];
    for (const c of layers.reverse()) base = over(c.slice(0, 3), c[3], base);
    return base;
  };
  const opacity = (el) => {
    let o = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o;
  };
  const rows = [];
  let checked = 0;
  let disabled = 0;
  let faded = 0;
  for (const el of document.querySelectorAll("body *")) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    if (!own) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (cs.visibility === "hidden" || cs.display === "none" || r.width < 1 || r.height < 1 || el.closest("[aria-hidden='true'], .sr-only")) continue;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
    const op = opacity(el);
    if (op < 0.05) continue;
    if (el.closest("button:disabled, [aria-disabled='true']")) {
      disabled++;
      continue;
    }
    if (el.closest(".react-flow__node, .react-flow__edgelabel-renderer") && op < 0.6) {
      faded++;
      continue;
    }
    checked++;
    const fgc = parse(cs.color);
    const bg = background(el);
    const fg = over(fgc.slice(0, 3), fgc[3] * op, bg);
    const L1 = lum(fg);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const need = large ? 3 : 4.5;
    if (ratio + 1e-9 < need)
      rows.push({ text: own.slice(0, 48), ratio: Math.round(ratio * 100) / 100, need, fontPx: size, color: cs.color, testid: el.closest("[data-testid]")?.getAttribute("data-testid") ?? null });
  }
  return { checked, disabled, faded, failures: rows };
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const results = {};
const shot = async (name) => {
  results[name] = await page.evaluate(audit);
  const f = results[name].failures.length;
  console.log(`${name}: ${results[name].checked} checked, ${f} below threshold, ${results[name].disabled} in disabled controls, ${results[name].faded} faded context`);
};
const settled = () => page.waitForSelector('[data-testid="icde-graph"][data-camera="settled"]', { timeout: 60_000 });

await page.goto(`${BASE}/paper-demo`);
await page.getByRole("button", { name: "Start", exact: true }).waitFor();
await shot("landing");
await page.getByRole("button", { name: "Start", exact: true }).click();
await page.getByRole("button", { name: "Start demo", exact: true }).waitFor();
await shot("get-started");
await page.getByRole("button", { name: "Start demo", exact: true }).click();
await page.getByTestId("sidebar").waitFor({ timeout: 60_000 });
await shot("workspace-empty");
await page.getByTestId("dataset-picker").click();
await page.getByTestId("dataset-option-NELL23K").click();
await page.getByTestId("entity-search").waitFor({ timeout: 60_000 });
await shot("dataset-selected");
await page.getByTestId("entity-search").fill("flowers");
await page.getByTestId(`entity-result-${NELL[0]}`).click();
await settled();
await shot("observed-graph");
await page.getByTestId("load-archived").click();
await page.locator(`li[data-key='${JSON.stringify(NELL)}'] [data-testid="candidate-row"]`).click();
await page.getByTestId("provenance").waitFor({ timeout: 30_000 });
await settled();
await shot("candidate-evidence");
await page.getByTestId("next-stage").click();
await page.getByTestId("inspect-structural").click();
await page.getByTestId("structural-record").waitFor({ timeout: 30_000 }).catch(() => {});
await shot("structural");
await page.getByTestId("next-stage").click();
await page.getByTestId("inspect-semantic").click();
await page.getByTestId("semantic-verdict").waitFor({ timeout: 30_000 });
await shot("semantic");
await page.getByTestId("next-stage").click();
await page.getByTestId("decide-accept").click();
await page.getByTestId("decision-status").waitFor({ timeout: 30_000 });
await shot("review");
await page.getByTestId("open-summary").click();
await page.getByTestId("summary-reviewed-value").waitFor({ timeout: 30_000 });
await shot("summary");
await page.getByTestId("summary-adaptation").click();
await page.getByTestId("record-ap").waitFor({ timeout: 30_000 });
await shot("adaptation");
await page.getByTestId("adaptation-back").click();
await page.getByTestId("nav-evaluation").click();
await page.getByTestId("eval-chart").waitFor({ timeout: 30_000 });
await shot("evaluation");
await browser.close();

const total = Object.values(results).reduce((n, r) => n + r.failures.length, 0);
const report = { base: BASE, viewport: "1440x900", rule: "WCAG 2.x contrast ratio; 4.5:1, or 3:1 for text >= 24px or >= 18.66px bold", states: results, failuresTotal: total };
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1));
console.log(total ? `${total} text element(s) below threshold` : "no text below threshold");
