/**
 * Render an SVG file to PNG at device scale factor 2 with headless Chromium (local, no network).
 * Usage: node scripts/render-svg.mjs <in.svg> <out.png>
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) {
  console.error("usage: node scripts/render-svg.mjs <in.svg> <out.png>");
  process.exit(2);
}
const svg = await readFile(resolve(inPath), "utf8");
const w = Number(svg.match(/width="(\d+)"/)?.[1] ?? 1400);
const h = Number(svg.match(/height="(\d+)"/)?.[1] ?? 860);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`);
await page.locator("svg").first().screenshot({ path: resolve(outPath) });
await browser.close();
console.log(`wrote ${outPath} (${w}x${h} @2x)`);
