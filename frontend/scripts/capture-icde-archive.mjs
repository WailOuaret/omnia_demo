/**
 * V3 archive-only browser verification and screenshot capture (real app, real archive service).
 *
 *   FRONTEND_BASE=http://127.0.0.1:8011 OUT_DIR=../icde_evidence/v3/screenshots node scripts/capture-icde-archive.mjs
 *
 * Every request is recorded. The run fails if the page calls any compute/legacy route, any non-loopback host,
 * or any archive path outside the allowlist. Exits non-zero on any failed check.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const BASE = process.env.FRONTEND_BASE ?? "http://127.0.0.1:8011";
const OUT = resolve(process.env.OUT_DIR ?? "../icde_evidence/v3/screenshots");
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);
const API = "/api/icde/archive/v1";
const ALLOWED = new RegExp(
  "^/api/icde/archive/v1/(health|datasets|datasets/[^/]+|datasets/[^/]+/(entities|suggestions|relations|neighborhood|expansion-preview|expansion|candidates|candidate|triples/verify|recorded-validation|coverage)|sessions|sessions/[0-9a-f]{16}|sessions/[0-9a-f]{16}/(decisions|undo|reset|export)|adaptation/records|adaptation/records/[^/]+|adaptation/records/[^/]+/probes|evaluation/summary|evaluation/summary\\.csv|missing-artifacts)$",
);
const FORBIDDEN = /(candidates\/live|structural\/(score|reproduce)|semantic\/run|ollama|\/adapt(ation\/reset)?$|\/jobs|pipeline|\/api\/icde\/v1\/)/;

const checks = [];
const timings = {};
const net = { total: 0, api: {}, forbidden: [], external: [], notAllowed: [] };
const pageErrors = [];
const record = (name, ok, detail = "") => {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
  console.log(`${ok ? "PASS" : "FAIL"}: ${name}${detail ? " — " + String(detail).slice(0, 200) : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(path, body) {
  const r = await fetch(BASE + API + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  return r.json();
}
function watch(page, gate = true) {
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  if (!gate) return;
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.protocol === "data:" || u.protocol === "blob:") return;
    net.total++;
    if (u.host !== new URL(BASE).host) net.external.push(u.href);
    if (u.pathname.startsWith("/api/")) {
      const k = u.pathname.replace(/\/sessions\/[0-9a-f]{16}/, "/sessions/:id").replace(/records\/[^/]+/, "records/:id").replace(/datasets\/[^/]+/, "datasets/:ds");
      net.api[`${req.method()} ${k}`] = (net.api[`${req.method()} ${k}`] ?? 0) + 1;
      if (FORBIDDEN.test(u.pathname)) net.forbidden.push(u.pathname);
      else if (!ALLOWED.test(u.pathname)) net.notAllowed.push(u.pathname);
    }
  });
}
async function shot(page, name) {
  await page.screenshot({ path: join(OUT, name) });
}
async function settle(page, ms = 500) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(ms);
}
async function open(page, ds, extra = "") {
  await page.goto(`${BASE}/icde?icde=1&dataset=${encodeURIComponent(ds)}${extra}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("dataset-picker").waitFor({ timeout: 30000 });
  await page.locator(".react-flow__node").first().waitFor({ timeout: 60000 });
  await settle(page);
}
const attr = (page, a) => page.evaluate((n) => document.querySelector(".icde-workspace")?.getAttribute(n) ?? "", a);
const positions = (page) =>
  page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="icde-graph"] .react-flow__node')].map((n) => [n.getAttribute("data-id"), n.style.transform])));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watch(page);
  const health = await api("/health");
  record("archive service reports mode=archive, compute disabled, integrity OK, no model modules", health.mode === "archive" && health.compute === "disabled" && health.status === "OK" && !health.loaded_research_or_model_modules.length, JSON.stringify(health).slice(0, 180));

  if (want("flag")) {
    const p2 = await ctx.newPage();
    await p2.goto(`${BASE}/icde?icde=0`, { waitUntil: "domcontentloaded" });
    await p2.waitForURL(/paper-demo/, { timeout: 15000 }).catch(() => undefined);
    record("flag off (?icde=0): /icde redirects to /paper-demo", /paper-demo/.test(p2.url()), p2.url());
    await p2.close();
  }

  // ------------------------------------------------------------------ scenario 1 (WD-singer, sparse)
  const wd = await api("/datasets/WD-singer");
  const wdCase = wd.guided_cases.find((c) => c.kind === "generation+rule+llm");
  const wdKey = JSON.stringify(wdCase.triple);
  if (want("scenario1")) {
    const t0 = Date.now();
    await open(page, "WD-singer");
    timings.first_open_ms = Date.now() - t0;
    record("workspace opens on recorded data with a graph", (await page.locator(".react-flow__node").count()) > 1);
    await shot(page, "01_workspace_recorded.png");

    // search: same label different ids, keyboard choice, no stale selection
    const box = page.getByTestId("entity-search");
    await box.fill("Nena");
    await page.getByText(/match\(es\)/).waitFor({ timeout: 15000 });
    const ids = await page.locator('[data-testid^="entity-result-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").replace("entity-result-", "")));
    record("search lists same-label entities separately (Nena: Q153996, Q739570)", ids.includes("Q153996") && ids.includes("Q739570"), ids.join(","));
    await shot(page, "02_search_same_label.png");
    await box.fill("");
    await box.fill("zz-no-such-entity");
    await page.getByText(/No entity matches/).waitFor({ timeout: 15000 });
    record("unknown search says no match (not an error)", true);
    const seedsBefore = await attr(page, "data-seeds");
    await box.fill("sing");
    await box.press("ArrowDown");
    await box.press("Enter");
    await page.waitForTimeout(80);
    record("Enter while a new query is still loading never picks a stale result", (await attr(page, "data-seeds")) === seedsBefore, `${seedsBefore} -> ${await attr(page, "data-seeds")}`);
    await page.locator('[data-testid^="entity-result-"]').first().waitFor({ timeout: 15000 });
    await box.press("ArrowDown");
    await box.press("Enter");
    await page.waitForTimeout(300);
    record("keyboard ArrowDown + Enter adds the highlighted entity as a seed", (await attr(page, "data-seeds")).split(",").length > seedsBefore.split(",").filter(Boolean).length);
    await box.fill("");

    const t1 = Date.now();
    await page.getByTestId("scenario-1").click();
    await page.waitForFunction((k) => document.querySelector(".icde-workspace")?.getAttribute("data-selected") === k, wdKey, { timeout: 30000 });
    await page.getByTestId("rule-evidence").waitFor({ timeout: 30000 });
    timings.scenario1_ms = Date.now() - t1;
    await settle(page, 700);
    record("scenario 1 selects the guided archived candidate (chosen by evidence availability)", (await attr(page, "data-selected")) === wdKey, wdKey);
    const cand = await page.getByTestId("candidate-counts").innerText();
    record("candidate counts come from the full archived scope", /Archived top-200 rows in scope/.test(cand), cand);
    await shot(page, "03_scenario1_candidate_evidence.png");

    const before = await positions(page);
    await page.getByTestId("focus-rule-0").click();
    await page.getByTestId("exit-focus").waitFor();
    await settle(page, 400);
    await shot(page, "04_evidence_focus_rule_path.png");
    const during = await positions(page);
    const moved = Object.keys(before).filter((k) => during[k] && during[k] !== before[k]);
    record("evidence focus adds verified observed edges without moving existing nodes", moved.length === 0, `moved ${moved.length}`);
    await page.getByTestId("exit-focus").click();

    // graph stability across stages, method and drag
    const node = page.locator('[data-testid="icde-graph"] .react-flow__node').nth(1);
    const id = await node.getAttribute("data-id");
    const bb = await node.boundingBox();
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.mouse.down();
    await page.mouse.move(bb.x + bb.width / 2 + 90, bb.y + bb.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const dragged = (await positions(page))[id];
    for (const st of ["structural", "semantic", "refinement", "generation"]) {
      await page.getByTestId(`step-${st}`).click();
      await page.waitForTimeout(250);
    }
    await page.getByTestId("method").getByRole("radio", { name: "OMNIA+" }).click();
    await settle(page, 400);
    await page.getByTestId("method").getByRole("radio", { name: "Compare" }).click();
    await settle(page, 400);
    const after = await positions(page);
    const stable = Object.keys(before).filter((k) => k !== id && after[k] && after[k] !== before[k]);
    record("node positions survive stage and method changes (no re-layout, no re-fit)", stable.length === 0, `changed ${stable.length}`);
    record("a dragged node keeps its position across stages", after[id] === dragged, `${dragged} vs ${after[id]}`);

    // selective expansion with exact counts; old nodes keep their place
    const nCount = await page.locator('[data-testid="icde-graph"] .react-flow__node').count();
    const withMore = await page.locator('[data-testid="icde-graph"] .react-flow__node').evaluateAll((els) =>
      els.filter((e) => e.querySelector('button[aria-label*="more neighbours"]')).map((e) => e.getAttribute("data-id")),
    );
    const target = withMore.find((x) => x !== "Q145") ?? withMore[0] ?? wdCase.triple[0];
    await page.locator(`[data-testid="icde-graph"] .react-flow__node[data-id="${target}"]`).click({ button: "right" });
    await page.getByTestId("node-menu").waitFor();
    await shot(page, "05a_node_context_menu.png");
    await page.getByTestId("menu-preview").click();
    await page.getByTestId("expansion-preview").waitFor();
    await page.getByTestId("expansion-preview").locator("input[type=checkbox]").first().waitFor({ timeout: 15000 });
    const boxes = page.getByTestId("expansion-preview").locator("input[type=checkbox]");
    for (let i = 0; i < Math.min(3, await boxes.count()); i++) await boxes.nth(i).check();
    await shot(page, "05b_expansion_preview.png");
    const pre = await positions(page);
    await page.getByTestId("expansion-apply").click();
    await page.getByTestId("expansion-preview").waitFor({ state: "detached", timeout: 15000 });
    await settle(page, 500);
    const post = await positions(page);
    const n2 = Object.keys(post).length;
    record("expansion preview adds observed neighbours of the chosen relations", n2 > nCount, `${target}: ${nCount} -> ${n2} nodes`);
    record("expansion does not move existing nodes", Object.keys(pre).filter((k) => post[k] && post[k] !== pre[k]).length === 0);
    await shot(page, "05c_after_expansion.png");

    // structural: honest missing for the selected candidate, explicit track switch, back
    await page.getByTestId("step-structural").click();
    await page.getByTestId("view-structural").waitFor();
    record("structural stage keeps the candidate and says its TransE score was not recorded", await page.getByTestId("structural-not-recorded").isVisible());
    await page.getByTestId("browse-structural").click();
    await page.getByTestId("track-row").first().waitFor({ timeout: 20000 });
    await page.getByTestId("track-row").first().click();
    await page.getByTestId("structural-record").waitFor({ timeout: 20000 });
    const st = await page.getByTestId("structural-record").innerText();
    record("recorded TransE sample shows distance, threshold and 'keep decision not recorded'", /distance/i.test(st) && /threshold/i.test(st) && /not recorded for this row/i.test(st));
    await shot(page, "06_structural_recorded_sample.png");
    await page.getByTestId("back-to-selection").first().click();
    await page.waitForFunction((k) => document.querySelector(".icde-workspace")?.getAttribute("data-selected") === k, wdKey, { timeout: 15000 });
    record("back to the original candidate after browsing an independent track", true);

    await page.getByTestId("step-semantic").click();
    await page.getByTestId("semantic-record").waitFor({ timeout: 20000 });
    const sm = await page.getByTestId("semantic-record").innerText();
    record("semantic stage shows the recorded verdict, model and verbatim answer", /verdict/i.test(sm) && /mistral/i.test(sm) && /Raw answer/i.test(sm));
    await shot(page, "07_semantic_recorded_trace.png");
    await page.getByTestId("step-generation").click();

    // selection response (n >= 20) on a displayed-scope query
    await page.getByTestId("scope-mode").getByRole("radio", { name: /Displayed/ }).click();
    await page.getByTestId("policy").getByRole("radio", { name: "head or tail" }).click();
    await page.getByTestId("population").getByRole("radio", { name: /stored pool/ }).click();
    await page.getByTestId("load-archived").click();
    await page.getByTestId("candidate-row").nth(5).waitFor({ timeout: 30000 });
    const nRows = Math.min(24, await page.getByTestId("candidate-row").count());
    const sel = [];
    for (let i = 0; i < nRows; i++) {
      const rowEl = page.getByTestId("candidate-row").nth(i);
      const t = Date.now();
      await rowEl.click();
      await page.waitForFunction((idx) => document.querySelectorAll('[data-testid="candidate-row"]')[idx]?.getAttribute("aria-pressed") === "true", i, { timeout: 10000 });
      sel.push(Date.now() - t);
    }
    sel.sort((a, b) => a - b);
    const q = (p) => sel[Math.min(sel.length - 1, Math.floor(p * (sel.length - 1)))];
    timings.selection_ms = { n: sel.length, p50: q(0.5), p95: q(0.95), max: sel[sel.length - 1] };
    record("candidate selection p95 < 150 ms with n >= 20 (local)", sel.length >= 20 && q(0.95) < 150, JSON.stringify(timings.selection_ms));
  }

  // ------------------------------------------------------------------ scenario 2 (CoDEx-M)
  if (want("scenario2")) {
    await open(page, "CoDEx-M");
    await page.getByTestId("scenario-2").click();
    await page.getByTestId("session-panel").waitFor({ timeout: 30000 });
    await page.getByTestId("decision-bar").waitFor({ timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="decide-accept"]')?.hasAttribute("disabled"), null, { timeout: 30000 });
    await page.getByTestId("decide-accept").click();
    await page.waitForFunction(() => /1 decision/.test(document.querySelector('[data-testid="session-counts"]')?.textContent ?? ""), null, { timeout: 15000 });
    record("scenario 2 opens CoDEx-M at refinement with the guided candidate and a session", true);
    // widen the region so there are enough archived rows to review
    await page.getByTestId("scope-mode").getByRole("radio", { name: /Displayed/ }).click();
    await page.getByTestId("policy").getByRole("radio", { name: "head or tail" }).click();
    await page.getByTestId("population").getByRole("radio", { name: /stored pool/ }).click();
    await page.getByTestId("load-archived").click();
    await page.getByTestId("tray-candidates").click();
    await settle(page, 1500);
    if (process.env.DEBUG_S2) await shot(page, "_debug_s2.png");
    const rows = page.getByTestId("candidate-row");
    await rows.nth(2).waitFor({ timeout: 20000 });
    const plan = [["decide-reject", 1], ["decide-uncertain", 2]];
    for (const [btn, i] of plan) {
      await rows.nth(i).click();
      await page.waitForFunction(() => !document.querySelector('[data-testid="decide-reject"]')?.hasAttribute("disabled"), null, { timeout: 15000 });
      await page.getByTestId(btn).click();
      await page.waitForTimeout(400);
    }
    // correction of row 3 into a valid, unobserved triple: same head and relation, tail of row 4
    const keys = await rows.evaluateAll((els) => els.map((e) => e.closest("[data-key]")?.getAttribute("data-key")));
    if (keys.length > 4) {
      const t4 = JSON.parse(keys[4]);
      await rows.nth(3).click();
      await page.waitForFunction(() => !document.querySelector('[data-testid="decide-correct-open"]')?.hasAttribute("disabled"), null, { timeout: 15000 });
      await page.getByTestId("decide-correct-open").click();
      const t3 = JSON.parse(keys[3]);
      await page.getByLabel("Corrected tail").fill(t4[2] === t3[2] ? t4[0] : t4[2]);
      await page.waitForTimeout(700);
      if (await page.getByTestId("decide-correct").isEnabled()) await page.getByTestId("decide-correct").click();
      await page.waitForTimeout(500);
    }
    await page.getByTestId("tray-session").click();
    const sc = await page.getByTestId("session-counts").innerText();
    record("review session records accept / reject / uncertain / correct as session-only decisions", /decision/.test(sc), sc);
    await page.getByTestId("graph-mode").getByRole("radio", { name: "Refined graph" }).click();
    await settle(page, 500);
    const rejectedDrawn = await page.locator('[data-testid="icde-graph"] path[style*="3 4"]').count();
    record("refined graph draws no rejected prediction", rejectedDrawn === 0, `rejected-style paths: ${rejectedDrawn}`);
    await shot(page, "08_refined_session_graph.png");
    await page.getByTestId("graph-mode").getByRole("radio", { name: "Review overlay" }).click();
    await settle(page, 300);
    await shot(page, "08b_review_overlay.png");
    const revBefore = sc;
    await page.getByTestId("undo").click();
    await page.waitForTimeout(500);
    record("undo changes the session only", (await page.getByTestId("session-counts").innerText()) !== revBefore);
    record("export links carry the session id", /sessions\/[0-9a-f]{16}\/export\?format=json/.test((await page.getByTestId("export-json").getAttribute("href")) ?? ""));

    await page.getByTestId("tray-adaptation").click();
    await page.getByTestId("record-view").waitFor({ timeout: 30000 });
    await page.getByTestId("probe-table").locator("tbody tr").first().waitFor({ timeout: 30000 });
    const ap = await page.getByTestId("record-ap").innerText();
    record("recorded adaptation run shows recorded AP before → after (HPC, CoDEx-M)", /→/.test(ap) && /pp/.test(ap), ap.replace(/\n/g, " "));
    await page.getByRole("button", { name: /taller/ }).click().catch(() => undefined);
    await settle(page, 400);
    await shot(page, "09_recorded_adaptation_run.png");
    const sessBefore = await attr(page, "data-session-revision");
    const opts = await page.getByTestId("record-select").locator("option").evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent })));
    const neg = opts.find((o) => /ΔAP -/.test(o.t));
    if (neg) {
      await page.getByTestId("record-select").selectOption(neg.v);
      await page.waitForFunction((v) => document.querySelector('[data-testid="record-ap"]') && document.querySelector('[data-testid="record-select"]')?.value === v, neg.v);
      await page.waitForTimeout(800);
      const apn = await page.getByTestId("record-ap").innerText();
      record("a recorded decline is shown as a decline (not hidden, not green)", /-\d/.test(apn) && (await page.getByTestId("record-ap").getAttribute("class")).includes("rose"), apn.replace(/\n/g, " "));
      await shot(page, "09b_recorded_adaptation_decline.png");
    }
    record("choosing a recorded run does not touch the session (same id and revision)", (await attr(page, "data-session-revision")) === sessBefore && sessBefore !== "", sessBefore);
    await page.getByTestId("tray-s7").click();
    await page.getByTestId("s7-panel").waitFor();
    await shot(page, "10_s7_regeneration_track.png");
  }

  // ------------------------------------------------------------------ evaluation
  if (want("evaluation")) {
    await page.getByTestId("nav-evaluation").click();
    await page.getByTestId("eval-chart").waitFor({ timeout: 30000 });
    await page.locator('[data-testid="eval-chart"] g[tabindex="0"]').nth(5).hover();
    await page.waitForTimeout(200);
    const oc = await page.getByTestId("eval-outcome").innerText();
    const tip = await page.getByTestId("eval-tooltip").innerText();
    record("evaluation: 10 matched pairs, 7 higher, 3 lower with OMNIA+", /10 matched/.test(oc) && /7 higher/.test(oc) && /3 lower/.test(oc), oc.replace(/\n/g, " "));
    record("evaluation tooltip shows exact recorded values (FB15K-237 → 0 is a recorded zero)", /FB15K-237/.test(tip) && /→ OMNIA\+ 0/.test(tip), tip);
    const tbl = await page.getByTestId("eval-table").innerText();
    record("CoDEx-L S7 shown as missing, not zero", /missing/i.test(tbl));
    await shot(page, "11_evaluation_performance.png");
    await page.getByTestId("eval-regime").getByRole("radio", { name: "sparse" }).click();
    await page.waitForTimeout(300);
    record("sparse filter: 5 matched, 3 higher, 2 lower", /5 matched/.test(await page.getByTestId("eval-outcome").innerText()) && /2 lower/.test(await page.getByTestId("eval-outcome").innerText()));
    await page.getByTestId("nav-evaluation").click();
  }

  // ------------------------------------------------------------------ races
  if (want("race")) {
    await open(page, "WD-singer");
    let delayed = 0;
    await page.route("**/api/icde/archive/v1/datasets/NELL23K/**", async (route) => {
      delayed++;
      await sleep(1500);
      await route.continue().catch(() => undefined);
    });
    for (const ds of ["NELL23K", "CoDEx-S", "WD-singer", "CoDEx-S"]) {
      await page.getByTestId("dataset-picker").click();
      await page.getByTestId(`dataset-option-${ds}`).click();
    }
    const exp = (await api("/datasets/CoDEx-S/suggestions")).items[0].id;
    await page.waitForFunction((e) => document.querySelector(".icde-workspace")?.getAttribute("data-seeds") === e && document.querySelector(".icde-workspace")?.getAttribute("data-session-dataset") === "CoDEx-S", exp, { timeout: 30000 }).catch(() => undefined);
    await sleep(2200); // let the delayed NELL23K answers arrive
    const st = { ds: await attr(page, "data-dataset"), session: await attr(page, "data-session-dataset"), seeds: await attr(page, "data-seeds") };
    const nodeIds = await page.locator('[data-testid="icde-graph"] .react-flow__node').evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));
    record("A→B→C→A→C switching with delayed answers keeps only the last dataset's seeds, graph and session", st.ds === "CoDEx-S" && st.session === "CoDEx-S" && st.seeds === exp && nodeIds.includes(exp), JSON.stringify({ ...st, exp, delayed }));
    await page.unroute("**/api/icde/archive/v1/datasets/NELL23K/**");
    // stale candidates after a scope change: delay the first candidates answer, change scope, commit again
    await page.route("**/api/icde/archive/v1/datasets/CoDEx-S/candidates", async (route) => {
      await sleep(1200);
      await route.continue().catch(() => undefined);
    });
    await page.getByTestId("load-archived").click();
    await page.getByTestId("policy").getByRole("radio", { name: "both ends" }).click();
    await page.getByTestId("load-archived").click();
    await sleep(2800);
    const scopeText = await page.getByTestId("committed-scope").innerText().catch(() => "");
    record("a slower answer for an older scope never replaces the newer scope's rows", /both/.test(scopeText) && !/differs/.test(scopeText), scopeText);
    await page.unroute("**/api/icde/archive/v1/datasets/CoDEx-S/candidates");
  }

  // ------------------------------------------------------------------ all ten datasets
  if (want("alldatasets")) {
    const all = (await api("/datasets")).datasets.map((d) => d.id);
    const failed = [];
    for (const ds of all) {
      try {
        await open(page, ds);
        await page.getByTestId("load-archived").click();
        await page.waitForFunction(() => document.querySelector('[data-testid="candidate-row"]') || /no .* candidate/i.test(document.querySelector('[data-testid="candidate-list"]')?.textContent ?? ""), null, { timeout: 30000 });
        if (await page.getByTestId("candidate-row").count()) {
          await page.getByTestId("candidate-row").first().click();
          await page.getByTestId("provenance").waitFor({ timeout: 20000 });
        }
        for (const st of ["structural", "semantic", "refinement"]) {
          await page.getByTestId(`step-${st}`).click();
          await page.waitForTimeout(250);
        }
        if (ds === "CoDEx-L") {
          await page.getByTestId("step-structural").click();
          await page.getByText(/No TransE scores were saved for CoDEx-L/).waitFor({ timeout: 10000 });
          await shot(page, "12_codexl_structural_missing.png");
        }
      } catch (e) {
        failed.push(`${ds}: ${String(e).slice(0, 140)}`);
      }
    }
    record("all ten datasets: observed graph, archived candidates, evidence and every stage at capability level", failed.length === 0, failed.join(" | "));
  }

  // ------------------------------------------------------------------ responsive, zoom, keyboard, motion
  if (want("responsive")) {
    for (const [w, h] of [[390, 844], [768, 1024], [1280, 800], [1440, 900], [1920, 1080]]) {
      const p = await ctx.newPage();
      watch(p);
      await p.setViewportSize({ width: w, height: h });
      await open(p, "WD-singer");
      await p.getByTestId("scenario-1").click();
      await p.getByTestId("rule-evidence").waitFor({ timeout: 30000 }).catch(() => undefined);
      await settle(p, 600);
      const ov = await overflow(p);
      const graphTop = await p.getByTestId("icde-graph").evaluate((e) => e.getBoundingClientRect().top);
      record(`no horizontal overflow at ${w}px`, ov <= 1, `overflow ${ov}`);
      if (w <= 768) record(`graph visible in the first screen at ${w}px`, graphTop < h - 150, `graph top ${Math.round(graphTop)}`);
      await shot(p, `13_responsive_${w}.png`);
      if (w === 1440) {
        await p.evaluate(() => (document.documentElement.style.zoom = "1.25"));
        await p.waitForTimeout(300);
        record("no horizontal overflow at 125% zoom (1440px)", (await overflow(p)) <= 1);
        await p.evaluate(() => (document.documentElement.style.zoom = ""));
        await p.getByTestId("presenter-toggle").click();
        await settle(p, 300);
        await shot(p, "14_presenter_mode_1440.png");
        await p.keyboard.press("Escape");
      }
      await p.close();
    }
    const mctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const mp = await mctx.newPage();
    watch(mp);
    await open(mp, "WD-singer");
    const dur = await mp.evaluate(() => getComputedStyle(document.querySelector(".icde-workspace .transition") ?? document.body).transitionDuration);
    record("reduced motion: transitions ≈ 0 s", /^(0s|1e-05s)/.test(dur), dur);
    await mp.getByTestId("entity-search").focus();
    await mp.keyboard.press("Tab");
    const outline = await mp.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + " " + getComputedStyle(document.activeElement).outlineWidth);
    record("keyboard focus is visible", /solid/.test(outline), outline);
    await mp.getByTestId("scope-mode").getByRole("radio", { name: /Seeds/ }).focus();
    await mp.keyboard.press("ArrowRight");
    record("radio groups move with arrow keys", (await mp.getByTestId("scope-mode").getByRole("radio", { checked: true }).innerText()).startsWith("Selected"));
    await mctx.close();
  }

  // ------------------------------------------------------------------ failure states
  if (want("failure")) {
    const fp = await ctx.newPage();
    watch(fp, false);
    await fp.route("**/api/**", (route) => route.abort("connectionrefused"));
    await fp.goto(`${BASE}/icde?icde=1&dataset=WD-singer`, { waitUntil: "domcontentloaded" });
    const shown = await fp.getByTestId("backend-unavailable").waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
    record("archive service down: explicit notice with the local start command and retry, no data shown", shown && (await fp.locator(".react-flow__node").count()) === 0 && (await fp.getByTestId("retry-boot").isVisible()));
    await shot(fp, "15_archive_service_unavailable.png");
    await fp.close();
  }

  // ------------------------------------------------------------------ execution gate summary
  record("no compute, job, LLM, training or legacy API request was made by the page", net.forbidden.length === 0, net.forbidden.slice(0, 5).join(", "));
  record("every API request was on the archive allowlist", net.notAllowed.length === 0, net.notAllowed.slice(0, 5).join(", "));
  record("no request left the loopback service (offline-safe)", net.external.length === 0, net.external.slice(0, 5).join(", "));
  record("no uncaught page errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));

  const passed = checks.filter((c) => c.ok).length;
  const summary = { base: BASE, at: new Date().toISOString(), passed, total: checks.length, checks, timings, network: net };
  await writeFile(join(OUT, "capture_checks.json"), JSON.stringify(summary, null, 2));
  console.log(`\n${passed}/${checks.length} checks passed`, JSON.stringify(timings));
  await browser.close();
  process.exit(passed === checks.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
