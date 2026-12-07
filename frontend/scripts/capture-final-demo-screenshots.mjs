/**
 * Screenshots of the final demo states for docs/final-demo-redesign/screenshots/.
 *
 *   python scripts/run_archive_server.py --port 8013        (serves frontend/dist and the archive API)
 *   node frontend/scripts/capture-final-demo-screenshots.mjs [baseURL] [outDir] [viewport tags, comma-separated]
 *   (or: cd frontend && FRONTEND_BASE=http://127.0.0.1:8013 npm run capture:icde:archive)
 *
 * Every state is reached by clicking through the real interface on recorded data. The only interception is
 * the simulated unreachable service of the "backend-error" state.
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const BASE = process.argv[2] ?? process.env.FRONTEND_BASE ?? "http://127.0.0.1:8013";
const OUT = resolve(process.argv[3] ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../docs/final-demo-redesign/screenshots"));
mkdirSync(OUT, { recursive: true });

const NELL = ["concept_agriculturalproduct_flowers", "concept:agriculturalproducttoattractinsect", "concept_insect_insects"];
const WD = ["Q259379", "P22", "Q103774"];
const CODEX = ["Q296039", "P27", "Q30"];

/** Viewports and the states captured at each (all states at the primary 1440×900). */
const VIEWPORTS = [
  { tag: "1440x900", width: 1440, height: 900, scale: 1, states: "all" },
  { tag: "1280x720", width: 1280, height: 720, scale: 1, states: ["landing", "workspace-empty", "observed-graph", "advanced-dialog", "candidates-no-selection", "candidate-evidence", "structural-available", "review-after", "summary-additions", "evaluation"] },
  { tag: "1920x1080", width: 1920, height: 1080, scale: 1, states: ["landing", "observed-graph", "candidate-evidence", "graph-explorer", "summary-additions", "adaptation", "evaluation"] },
  { tag: "768x1024", width: 768, height: 1024, scale: 1, states: ["landing", "workspace-empty", "observed-graph", "candidate-evidence", "review-after", "summary-additions", "evaluation"] },
  { tag: "390x844", width: 390, height: 844, scale: 2, states: ["landing", "get-started", "workspace-empty", "dataset-selected", "observed-graph", "candidates-no-selection", "candidate-evidence", "structural-available", "review-after", "summary-additions", "evaluation", "expansion-dialog", "backend-error"] },
  // 1280×720 at 200 % browser zoom: half the CSS pixels at twice the density
  { tag: "1280x720-zoom200", width: 640, height: 360, scale: 2, states: ["landing", "workspace-empty", "observed-graph", "candidate-evidence", "summary-additions", "evaluation"] },
];

const browser = await chromium.launch();
const shotsTaken = [];

const only = process.argv[4] ? new Set(process.argv[4].split(",")) : null;
for (const vp of VIEWPORTS.filter((v) => !only || only.has(v.tag))) {
  const want = (s) => vp.states === "all" || vp.states.includes(s);
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.scale, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const settle = (ms = 700) => page.waitForTimeout(ms);
  const shot = async (name, focus) => {
    if (!want(name)) return;
    if (focus) await page.getByTestId(focus).first().scrollIntoViewIfNeeded().catch(() => undefined);
    await settle(250);
    const file = `${name}--${vp.tag}.png`;
    await page.screenshot({ path: resolve(OUT, file) });
    shotsTaken.push(file);
  };
  const tid = (id) => page.getByTestId(id);
  const pickDataset = async (ds) => {
    await tid("dataset-picker").click();
    await tid(`dataset-option-${ds}`).click();
    await tid("entity-search").waitFor({ timeout: 60_000 });
  };
  const pickEntity = async (q, id) => {
    await tid("entity-search").fill(q);
    await tid(`entity-result-${id}`).click();
    await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${id}"]`).waitFor({ timeout: 60_000 });
    await settle();
  };
  const row = (t) => page.locator(`li[data-key='${JSON.stringify(t)}'] [data-testid="candidate-row"]`);

  // ---- entry
  await page.goto(`${BASE}/paper-demo`);
  await page.getByRole("button", { name: "Start", exact: true }).waitFor();
  await shot("landing");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await tid("icde-get-started").waitFor();
  await shot("get-started");
  await page.getByRole("button", { name: "Start demo", exact: true }).click();
  await tid("sidebar").waitFor({ timeout: 60_000 });
  await shot("workspace-empty");

  // ---- NELL23K complete chain
  await pickDataset("NELL23K");
  await shot("dataset-selected");
  await pickEntity("flowers", NELL[0]);
  await shot("observed-graph", "graph-canvas");
  if (want("advanced-dialog") || want("one-node-incoming")) {
    await tid("advanced-open").click();
    await tid("advanced-dialog").waitFor();
    await shot("advanced-dialog");
    await tid("direction").getByRole("radio", { name: "Incoming" }).click();
    await tid("advanced-done").click();
    await tid("graph-no-edges").waitFor({ timeout: 30_000 });
    await settle();
    await shot("one-node-incoming", "graph-canvas");
    await tid("show-both-directions").click();
    await tid("graph-no-edges").waitFor({ state: "detached", timeout: 30_000 });
    await settle();
  }
  await tid("load-archived").click();
  await row(NELL).waitFor({ timeout: 60_000 });
  await settle();
  await shot("candidates-no-selection", "candidate-section");
  await row(NELL).click();
  await tid("provenance").waitFor({ timeout: 30_000 });
  await tid("show-evidence").click().catch(() => undefined);
  await settle();
  await shot("candidate-evidence", "inspector");
  if (want("graph-explorer")) {
    await tid("fullscreen-toggle").click();
    await settle();
    await shot("graph-explorer");
    await page.keyboard.press("Escape");
    await settle(300);
  }
  await tid("exit-focus").click().catch(() => undefined);
  await tid("next-stage").click();
  await shot("structural-before-inspect", "inspector");
  await tid("inspect-structural").click();
  await shot("structural-available", "inspector");
  await tid("next-stage").click();
  await tid("inspect-semantic").click();
  await shot("semantic-result", "inspector");
  await tid("next-stage").click();
  await tid("decision-bar").waitFor();
  await shot("review-before", "inspector");
  await tid("decide-accept").click();
  await tid("decision-status").waitFor({ timeout: 20_000 });
  await settle();
  await shot("review-after", "inspector");
  await tid("open-summary").click();
  await tid("summary-view").waitFor();
  await tid("summary-row").first().waitFor({ timeout: 30_000 });
  await settle(900);
  await shot("summary-additions");
  await tid("summary-adaptation").click();
  await tid("record-ap").waitFor({ timeout: 30_000 });
  await shot("adaptation");
  await tid("adaptation-back").click();
  await tid("nav-evaluation").click();
  await tid("eval-chart").waitFor({ timeout: 30_000 });
  await shot("evaluation");
  await tid("eval-back").click();

  // ---- the expansion dialog (bottom sheet on phones)
  if (want("expansion-dialog")) {
    await pickDataset("CoDEx-M");
    await pickEntity("Q1860", "Q1860");
    const hub = page.locator('[data-testid="icde-graph"] .react-flow__node[data-id="Q1860"]');
    await hub.scrollIntoViewIfNeeded();
    await hub.click({ button: "right" });
    await tid("menu-preview").click();
    await tid("expansion-summary").waitFor({ timeout: 30_000 });
    await shot("expansion-dialog");
    await page.keyboard.press("Escape");
  }

  // ---- Scenario 1 (WD-singer): structural not recorded, rejected, zero additions
  if (["guided-scenario-1", "structural-unavailable", "summary-zero-additions", "free-mode"].some(want)) {
    await tid("scenarios-menu").click();
    await tid("scenario-1").click();
    await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${WD[0]}"]`).waitFor({ timeout: 60_000 });
    await settle();
    await tid("load-archived").click();
    await row(WD).waitFor({ timeout: 60_000 });
    await settle();
    await shot("guided-scenario-1", "guide-bar");
    await row(WD).click();
    await tid("provenance").waitFor({ timeout: 30_000 });
    await tid("next-stage").click();
    await tid("inspect-structural").click();
    await shot("structural-unavailable", "inspector");
    await tid("continue-without-structural").click();
    await tid("inspect-semantic").click();
    await tid("next-stage").click();
    await tid("decide-reject").click();
    await tid("decision-status").waitFor({ timeout: 20_000 });
    await tid("open-summary").click();
    await tid("summary-no-additions").waitFor({ timeout: 30_000 });
    await settle(900);
    await shot("summary-zero-additions");
    await tid("summary-back").click();
    await tid("guide-exit").click();
    await settle(300);
    await shot("free-mode");
  }

  // ---- Scenario 2 (CoDEx-M): guide continues on the recorded experiments
  if (want("guided-scenario-2")) {
    await tid("scenarios-menu").click();
    await tid("scenario-2").click();
    await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${CODEX[0]}"]`).waitFor({ timeout: 60_000 });
    await settle();
    await tid("load-archived").click();
    await row(CODEX).waitFor({ timeout: 60_000 });
    await row(CODEX).click();
    await tid("provenance").waitFor({ timeout: 30_000 });
    await settle();
    await shot("guided-scenario-2", "guide-bar");
  }

  // ---- unreachable service
  if (want("backend-error")) {
    const p2 = await ctx.newPage();
    await p2.route("**/api/icde/archive/v1/**", (r) => r.fulfill({ status: 503, body: "unavailable" }));
    await p2.goto(`${BASE}/icde?icde=1`);
    await p2.getByTestId("backend-unavailable").waitFor({ timeout: 60_000 });
    await p2.waitForTimeout(250);
    await p2.screenshot({ path: resolve(OUT, `backend-error--${vp.tag}.png`) });
    shotsTaken.push(`backend-error--${vp.tag}.png`);
    await p2.close();
  }
  await ctx.close();
}
await browser.close();
console.log(`${shotsTaken.length} screenshots in ${OUT}`);
console.log(shotsTaken.join("\n"));
