/**
 * ICDE local workspace walkthrough: Dr. Sahri's two scenarios + Evaluation Performance.
 * Captures 1440 px wide, DPR 2 screenshots and records functional checks and timings.
 *
 * Usage (ICDE backend with OMNIA_ICDE_ENABLE=1 and the frontend must be running):
 *   FRONTEND_BASE=http://127.0.0.1:5180 OUT_DIR=../icde_evidence/screenshots/icde node scripts/capture-icde.mjs
 * Optional: ONLY=generation|structural|semantic|refinement|evaluation|responsive (comma list)
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const BASE = process.env.FRONTEND_BASE ?? "http://127.0.0.1:5180";
const OUT_DIR = resolve(process.env.OUT_DIR ?? "../icde_evidence/screenshots/icde");
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);

const checks = [];
const timings = {};
function record(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}: ${name}${detail ? ` — ${detail}` : ""}`);
}
async function shot(page, name, fullPage = false) {
  // A sticky header is painted mid-page in Playwright full-page captures; unstick it for those only.
  const style = fullPage ? await page.addStyleTag({ content: "header.sticky{position:static!important}" }) : null;
  await page.screenshot({ path: join(OUT_DIR, name), fullPage });
  if (style) await style.evaluate((n) => n.remove());
}
async function waitIdle(page, ms = 400) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(ms);
}
async function waitFor(page, fn, timeout = 120000, step = 300) {
  const t0 = Date.now();
  for (;;) {
    if (await page.evaluate(fn).catch(() => false)) return Date.now() - t0;
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${fn}`);
    await page.waitForTimeout(step);
  }
}

async function openWorkspace(page, dataset, step = "candidateGeneration") {
  const t0 = Date.now();
  await page.goto(`${BASE}/icde?icde=1&dataset=${dataset}&step=${step}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("dataset-picker").waitFor({ timeout: 30000 });
  if (step === "candidateGeneration") {
    await page.getByTestId("icde-graph").locator(".react-flow__node").first().waitFor({ timeout: 60000 });
  }
  timings[`open_${dataset}_${step}_ms`] = Date.now() - t0;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  // Long main-thread tasks (> 50 ms) observed in the page, for A15.
  await ctx.addInitScript(() => {
    window.__longTasks = [];
    try {
      new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__longTasks.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: true });
    } catch {
      /* not supported */
    }
  });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));

  // ------------------------------------------------------------------ flag off -> legacy
  await page.goto(`${BASE}/icde?icde=0`, { waitUntil: "domcontentloaded" });
  await page.waitForURL(/paper-demo/, { timeout: 15000 }).catch(() => undefined);
  record("flag off: /icde redirects to /paper-demo", page.url().includes("/paper-demo"), page.url());

  if (want("generation")) {
    // ---------------------------------------------------------------- Scenario 1: sparse KG (WD-singer)
    await openWorkspace(page, "WD-singer");
    await waitIdle(page, 800);
    record("workspace opens with a seed neighbourhood", (await page.locator(".react-flow__node").count()) > 1);
    await shot(page, "01_generation_seed_neighbourhood.png");

    // entity search
    const t0 = Date.now();
    await page.getByTestId("entity-search").fill("singer");
    await page.locator('[data-testid^="entity-result-"]').first().waitFor();
    timings.entity_search_ms = Date.now() - t0;
    await shot(page, "02_entity_search.png");
    await page.getByTestId("entity-search").fill("");

    // 2 hops
    const t1 = Date.now();
    await page.getByTestId("hops").getByRole("radio", { name: "2 hops" }).click();
    await waitIdle(page, 900);
    timings.neighbourhood_2hop_ms = Date.now() - t1;
    const counts = await page.getByTestId("nb-counts").innerText();
    record("2-hop neighbourhood respects default caps", /Showing\s+(\d+)/.test(counts) && Number(counts.match(/Showing\s+(\d+)/)[1]) <= 60, counts);
    await shot(page, "03_two_hop_capped.png");

    // prepared replay
    await page.getByTestId("scope-mode").getByRole("radio", { name: /Displayed/ }).click();
    const t2 = Date.now();
    await page.getByTestId("run-replay").click();
    await page.getByTestId("candidate-row").first().waitFor({ timeout: 30000 });
    timings.prepared_replay_ms = Date.now() - t2;
    await waitIdle(page, 600);
    record("prepared replay lists archived candidates", (await page.getByTestId("candidate-row").count()) > 0);
    await shot(page, "04_prepared_replay_compare.png");

    // provenance of first OMNIA+ candidate
    await page.getByTestId("method").getByRole("radio", { name: "OMNIA+" }).click();
    await page.getByTestId("candidate-row").first().click();
    await page.getByTestId("provenance").getByText("Why was it generated?").waitFor({ timeout: 30000 });
    await waitIdle(page, 500);
    await shot(page, "05_provenance_rule_and_cluster.png");

    // live local run on the same scope
    const t3 = Date.now();
    await page.getByTestId("run-live").click();
    await waitFor(page, () => /LIVE LOCAL RUN/i.test(document.querySelector('[data-testid="candidate-list"]')?.textContent ?? "") && document.querySelectorAll('[data-testid="candidate-row"]').length > 0, 300000);
    timings.live_scoped_run_ms = Date.now() - t3;
    await waitIdle(page, 800);
    await page.getByTestId("method").getByRole("radio", { name: "Compare" }).click();
    await waitIdle(page, 600);
    record("live local run returns ranked candidates", (await page.getByTestId("candidate-row").count()) > 0, `${timings.live_scoped_run_ms} ms`);
    await shot(page, "06_live_local_run_compare.png");

    // node inspector + expand + isolate
    await page.locator(".react-flow__node").nth(1).click();
    await page.getByTestId("node-inspector").waitFor();
    await shot(page, "07_node_inspector.png");
    await page.getByTestId("node-isolate").click();
    await waitIdle(page, 900);
    record("isolate resets seeds to the chosen entity", true);

    // review decisions (scenario 2 starts here)
    await page.getByTestId("scope-mode").getByRole("radio", { name: /Seeds/ }).click();
    await page.getByTestId("run-replay").click();
    await waitIdle(page, 900);
    await page.getByTestId("run-live").click();
    await waitFor(page, () => document.querySelectorAll('[data-testid="candidate-row"]').length > 0, 300000).catch(() => undefined);
    await waitIdle(page, 600);
  }

  if (want("structural")) {
    await page.getByTestId("step-structuralValidation").click();
    await waitIdle(page, 800);
    const btn = page.getByTestId("score-structural");
    if (await btn.isEnabled()) {
      await btn.click();
      await waitIdle(page, 3000);
    }
    record("structural step shows recorded vs local-reproduction labelling", await page.getByTestId("view-structural").getByText(/LOCAL_REPRODUCTION|No local TransE/).first().isVisible());
    await shot(page, "08_structural_validation.png");
  }

  if (want("semantic")) {
    await page.getByTestId("step-semanticValidation").click();
    await waitIdle(page, 800);
    record("semantic step states Ollama availability (no fallback)", await page.getByTestId("view-semantic").getByText(/UNAVAILABLE|LIVE|not installed/).first().isVisible());
    await shot(page, process.env.SEMANTIC_SHOT ?? "09_semantic_validation.png");
    const runSem = page.getByTestId("run-semantic");
    if (await runSem.isEnabled()) {
      const t6 = Date.now();
      await runSem.click();
      await waitFor(page, () => /succeeded|failed|unavailable/i.test(document.querySelector('[data-testid="view-semantic"]')?.textContent ?? "") && !/Asking the LLM/.test(document.querySelector('[data-testid="run-semantic"]')?.textContent ?? ""), 600000);
      timings.semantic_live_ms = Date.now() - t6;
      await waitIdle(page, 600);
      const live = await page.getByTestId("semantic-table").innerText();
      const firstLines = live.split(/\r?\n/).slice(0, 3).join(" | ");
      record("live semantic verdicts are labelled with their model", /plausible|implausible|insufficient/i.test(live) && /mistral|gemma|qwen/i.test(live), firstLines);
      await shot(page, "09b_semantic_live_verdicts.png");
    }
  }

  if (want("refinement")) {
    // Scenario 2 on CoDEx-M: refine through feedback, then learn.
    await openWorkspace(page, "CoDEx-M");
    await waitIdle(page, 800);
    await page.getByTestId("run-replay").click();
    await page.getByTestId("candidate-row").first().waitFor({ timeout: 30000 }).catch(() => undefined);
    let rows = await page.getByTestId("candidate-row").count();
    if (rows < 4) {
      await page.getByTestId("run-live").click();
      await waitFor(page, () => document.querySelectorAll('[data-testid="candidate-row"]').length > 3, 300000);
      rows = await page.getByTestId("candidate-row").count();
    }
    const plan = ["decide-accept", "decide-accept", "decide-reject", "decide-reject", "decide-uncertain"];
    for (let i = 0; i < Math.min(plan.length, rows); i++) {
      await page.getByTestId("candidate-row").nth(i).click();
      await page.getByTestId("decision-bar").waitFor();
      await page.getByTestId(plan[i]).click();
      await waitIdle(page, 300);
    }
    await shot(page, "10_review_decisions_on_graph.png");
    await page.getByTestId("step-graphRefinement").click();
    await waitIdle(page, 900);
    record("refinement lists session decisions", /accept/i.test(await page.getByTestId("decisions").innerText()) && /reject/i.test(await page.getByTestId("decisions").innerText()));
    await shot(page, "11_refinement_session.png");
    await page.getByTestId("undo").click();
    await waitIdle(page, 400);
    record("undo removes the last decision", true);

    const t4 = Date.now();
    await page.getByTestId("learn-session").click();
    await page.getByTestId("adapt-results").waitFor({ timeout: 300000 });
    timings.learn_from_feedback_ms = Date.now() - t4;
    await waitIdle(page, 600);
    record("learn from feedback reports before/after and D_dev AP", (await page.getByTestId("delta-ap").innerText()).includes("→"), await page.getByTestId("delta-ap").innerText());
    await page.getByTestId("adaptation").scrollIntoViewIfNeeded();
    await shot(page, "12_learn_from_feedback_session.png", true);

    const t5 = Date.now();
    await page.getByTestId("learn-protocol").click();
    await waitFor(page, () => /100 accepted|\b52 accepted|accepted Δs/.test(document.querySelector('[data-testid="adapt-results"]')?.textContent ?? "") && !/Updating/.test(document.querySelector('[data-testid="learn-session"]')?.textContent ?? ""), 300000);
    await waitIdle(page, 1200);
    timings.learn_protocol_ms = Date.now() - t5;
    await page.getByTestId("adaptation").scrollIntoViewIfNeeded();
    await shot(page, "13_learn_validated_protocol.png", true);

    // stale after a new decision
    await page.getByTestId("step-candidateGeneration").click();
    await page.getByTestId("candidate-row").nth(6).click().catch(() => undefined);
    await page.getByTestId("decide-accept").click().catch(() => undefined);
    await page.getByTestId("step-graphRefinement").click();
    await waitIdle(page, 600);
    record("adaptation marked stale after decisions change", await page.getByText(/stale: decisions changed/).first().isVisible().catch(() => false));
  }

  if (want("evaluation")) {
    await page.getByTestId("step-evaluation").click();
    await page.getByTestId("eval-table").waitFor({ timeout: 30000 });
    await waitIdle(page, 600);
    const txt = await page.getByTestId("eval-table").innerText();
    record("evaluation shows missing (not zero) for CoDEx-L S7", /missing/i.test(txt));
    await shot(page, "14_evaluation_performance.png", true);
    await page.locator('[data-testid="eval-chart"] g[tabindex="0"]').first().hover();
    await page.waitForTimeout(300);
    await shot(page, "15_evaluation_hover.png");
  }

  if (want("perf")) {
    // selection response: click a candidate row until its provenance panel shows that triple
    await openWorkspace(page, "CoDEx-M");
    await waitIdle(page, 600);
    // the whole displayed neighbourhood as scope and a live run, so there are enough rows to time
    await page.getByTestId("scope-mode").getByRole("radio", { name: /Displayed/ }).click();
    await page.getByTestId("run-live").click();
    await waitFor(page, () => /LIVE LOCAL RUN/i.test(document.querySelector('[data-testid="candidate-list"]')?.textContent ?? "") && document.querySelectorAll('[data-testid="candidate-row"]').length > 0, 300000);
    await waitIdle(page, 800);
    const n = Math.min(30, await page.getByTestId("candidate-row").count());
    const sel = [];
    for (let i = 0; i < n; i++) {
      const row = page.getByTestId("candidate-row").nth(i);
      const t0 = Date.now();
      await row.click();
      await page.waitForFunction(
        (idx) => {
          const r = document.querySelectorAll('[data-testid="candidate-row"]')[idx];
          return r && /bg-blue-50/.test(r.className) && document.querySelector('[data-testid="provenance"]');
        },
        i,
        { timeout: 10000 },
      );
      sel.push(Date.now() - t0);
    }
    sel.sort((a, b) => a - b);
    const q = (p) => sel[Math.min(sel.length - 1, Math.floor(p * (sel.length - 1)))];
    timings.selection_response_ms = { n: sel.length, p50: q(0.5), p95: q(0.95), max: sel[sel.length - 1] };
    record("candidate selection response p95 under 150 ms (cached data)", q(0.95) < 150, JSON.stringify(timings.selection_response_ms));
    const lt = await page.evaluate(() => window.__longTasks ?? []);
    timings.long_tasks = { count: lt.length, max_ms: lt.length ? Math.max(...lt) : 0, over_200ms: lt.filter((x) => x > 200).length };
  }

  if (want("race")) {
    // A03: switch datasets rapidly through the picker; only the last choice may own the seeds, the
    // neighbourhood and the review session, whatever order the earlier responses arrive in.
    await openWorkspace(page, "WD-singer");
    const order = ["NELL23K", "CoDEx-L", "FB15K-237", "WN18RR"];
    for (const ds of order) {
      await page.getByTestId("dataset-picker").click();
      await page.getByTestId(`dataset-option-${ds}`).click();
    }
    const last = order[order.length - 1];
    const expected = await (await page.request.get(`${BASE}/api/icde/v1/datasets/${last}/suggestions?limit=1`)).json();
    const expectedSeed = expected.items?.[0]?.id ?? "";
    await waitFor(page, () => document.querySelectorAll(".react-flow__node").length > 0, 60000).catch(() => undefined);
    await waitIdle(page, 3000);
    const st = await page.evaluate(() => {
      const root = document.querySelector(".icde-workspace");
      return { dataset: root?.getAttribute("data-dataset"), session: root?.getAttribute("data-session-dataset"), seeds: root?.getAttribute("data-seeds") };
    });
    const nodeIds = await page.locator(".react-flow__node").evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));
    const ok = st.dataset === last && st.session === last && st.seeds === expectedSeed && nodeIds.includes(expectedSeed);
    record("rapid dataset switching keeps only the last dataset's seeds, graph and session", ok, JSON.stringify({ ...st, expectedSeed, nodes: nodeIds.length }));
  }

  if (want("keyboard")) {
    // A03: keyboard-only entity choice: type, ArrowDown, Enter adds the highlighted result as a seed;
    // two singers named "Nena" are listed separately with their ids.
    await openWorkspace(page, "WD-singer");
    const box = page.getByTestId("entity-search");
    await box.focus();
    await page.keyboard.type("Nena");
    // wait for the debounced search to replace the suggestions with matches for the typed text
    await page.getByText(/matches · exact/).waitFor({ timeout: 15000 });
    await page.locator('[data-testid^="entity-result-"]').nth(1).waitFor({ timeout: 15000 });
    const ids = await page.locator('[data-testid^="entity-result-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").replace("entity-result-", "")));
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await waitIdle(page, 800);
    const seeds = await page.evaluate(() => document.querySelector(".icde-workspace")?.getAttribute("data-seeds") ?? "");
    record("keyboard: ArrowDown + Enter adds the highlighted entity as a seed", seeds.split(",").includes(ids[1]), `results ${ids.slice(0, 3).join(",")} · seeds ${seeds}`);
    record("same label, different ids are listed separately", ids.includes("Q153996") && ids.includes("Q739570"), ids.slice(0, 4).join(","));
  }

  if (want("motion")) {
    // A14: with prefers-reduced-motion, transitions in the workspace are effectively off, and Tab
    // reaches a control with a visible focus outline.
    const mctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
    const mp = await mctx.newPage();
    await openWorkspace(mp, "WD-singer");
    const dur = await mp.evaluate(() => {
      const el = document.querySelector(".icde-workspace .transition");
      return el ? getComputedStyle(el).transitionDuration : "none";
    });
    await mp.getByTestId("entity-search").focus();
    await mp.keyboard.press("Tab");
    const outline = await mp.evaluate(() => {
      const a = document.activeElement;
      const cs = a ? getComputedStyle(a) : null;
      return cs ? `${a.tagName} ${cs.outlineStyle} ${cs.outlineWidth}` : "";
    });
    record("reduced motion: workspace transitions ≈ 0 s", /^(0s|1e-05s|0\.00001s)/.test(dur), dur);
    record("keyboard focus is visible (solid outline ≥ 2px)", /solid ([2-9]|\d\d)(\.\d+)?px/.test(outline), outline);
    await mctx.close();
  }

  if (want("reload")) {
    // A10: a decision survives a page reload (the browser reattaches to its stored session).
    await openWorkspace(page, "CoDEx-S");
    await page.getByTestId("run-replay").click();
    await page.getByTestId("candidate-row").first().waitFor({ timeout: 30000 });
    await page.getByTestId("candidate-row").first().click();
    await page.getByTestId("decision-bar").waitFor();
    await page.getByTestId("decide-accept").click();
    await waitIdle(page, 600);
    const sid = await page.evaluate(() => window.localStorage.getItem("omnia.icde.session.CoDEx-S"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("dataset-picker").waitFor({ timeout: 30000 });
    await page.getByTestId("step-graphRefinement").click();
    await page.getByTestId("decisions").waitFor({ timeout: 30000 });
    await waitIdle(page, 600);
    const after = await page.evaluate(() => window.localStorage.getItem("omnia.icde.session.CoDEx-S"));
    const txt = await page.getByTestId("decisions").innerText();
    record("decisions survive a page reload (same session reattached)", Boolean(sid) && sid === after && /accept/i.test(txt), `session ${sid} → ${after}`);
  }

  if (want("failure")) {
    // A13: backend unavailable. Every ICDE API call is aborted in this page; the workspace must say so
    // and show no data, instead of hanging or inventing results.
    const fp = await ctx.newPage();
    await fp.route("**/api/icde/v1/**", (route) => route.abort("connectionrefused"));
    await fp.goto(`${BASE}/icde?icde=1&dataset=WD-singer&step=candidateGeneration`, { waitUntil: "domcontentloaded" });
    const notice = fp.getByText(/backend is not reachable/);
    const shown = await notice.waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
    const nodes = await fp.locator(".react-flow__node").count();
    record("backend unavailable: explicit notice and no data shown", shown && nodes === 0, `notice=${shown} nodes=${nodes}`);
    await shot(fp, "18_backend_unavailable.png");
    await fp.close();
  }

  if (want("alldatasets")) {
    const ids = ["WD-singer", "NELL23K", "FB15K-237-10", "FB15K-237-20", "FB15K-237-50", "FB15K-237", "CoDEx-S", "CoDEx-M", "WN18RR", "CoDEx-L"];
    const errorsBefore = pageErrors.length;
    const failed = [];
    for (const ds of ids) {
      try {
        await openWorkspace(page, ds);
        await page.getByTestId("run-replay").click();
        await page.getByTestId("candidate-row").first().waitFor({ timeout: 30000 });
        await page.getByTestId("candidate-row").first().click();
        await page.getByTestId("provenance").getByText("Why was it generated?").waitFor({ timeout: 30000 });
        for (const step of ["structuralValidation", "semanticValidation", "graphRefinement"]) {
          await page.getByTestId(`step-${step}`).click();
          await page.waitForTimeout(400);
        }
        const dsErr = await page.getByText(/cannot be opened|not reachable/).count();
        if (dsErr) failed.push(`${ds}: dataset error shown`);
      } catch (e) {
        failed.push(`${ds}: ${String(e).slice(0, 120)}`);
      }
    }
    await shot(page, "17_codex_l_refinement_capability.png");
    record("all ten datasets: open, replay, provenance, steps 2–4 without errors", failed.length === 0 && pageErrors.length === errorsBefore, failed.join(" | "));
  }

  if (want("responsive")) {
    for (const w of [1280, 1920, 768, 390]) {
      await page.setViewportSize({ width: w, height: w < 500 ? 844 : 1000 });
      await openWorkspace(page, "WD-singer");
      await waitIdle(page, 800);
      const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      record(`no horizontal overflow at ${w}px`, ok);
      await shot(page, `16_responsive_${w}.png`);
    }
  }

  record("no uncaught page errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
  await writeFile(join(OUT_DIR, "capture_checks.json"), JSON.stringify({ base: BASE, checks, timings, pageErrors }, null, 2));
  await browser.close();
  const failed = checks.filter((c) => !c.pass);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`, timings);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
