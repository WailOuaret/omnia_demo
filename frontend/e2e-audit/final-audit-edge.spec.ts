/**
 * Final conference audit (2026-12-08): exceptional cases, landing, evaluation/adaptation pages and mobile.
 * Records: <AUDIT_DIR>/browser_results_<target>/EDGE_*.json; screenshots under evidence/screenshots/<group>/.
 */
import { test, expect, type Page, type Browser } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const AUDIT = path.resolve(process.env.AUDIT_DIR ?? "../docs/final-demo-redesign/final_audit_20261208");
const TARGET = process.env.AUDIT_TARGET ?? "local";
const SHOTS = path.join(AUDIT, TARGET === "local" ? "evidence/screenshots" : `evidence/screenshots_${TARGET}`);
const RES = path.join(AUDIT, `browser_results_${TARGET}`);

type Check = { name: string; stage: string; expected: unknown; actual: unknown; status: "PASS" | "FAIL" | "INFO"; note?: string };
const paren = (s: string | null | undefined) => {
  const m = (s ?? "").match(/\(([\d,]+)\)/);
  return m ? Number(m[1].replace(/,/g, "")) : NaN;
};

function recorder(id: string, group: string, dataset: string, entity: string) {
  const dir = path.join(SHOTS, group, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(RES, { recursive: true });
  const rec = { target: TARGET, scenario: id, dataset, entity, kind: "edge", checks: [] as Check[], shots: [] as Record<string, string>[], console_errors: [] as string[], failed_requests: [] as string[], error: null as string | null, archive_id: "" };
  let n = 0;
  return {
    rec,
    check(stage: string, name: string, expected: unknown, actual: unknown, ok?: boolean, note?: string) {
      const pass = ok ?? JSON.stringify(expected) === JSON.stringify(actual);
      rec.checks.push({ name, stage, expected, actual, status: pass ? "PASS" : "FAIL", note });
    },
    async shot(page: Page, stage: string, what: string, expected: string, actual: string, status = "PASS", population = "") {
      n += 1;
      const f = `${String(n).padStart(2, "0")}_${stage}_${what}.png`;
      await page.screenshot({ path: path.join(dir, f) });
      rec.shots.push({ file: path.relative(AUDIT, path.join(dir, f)).replace(/\\/g, "/"), stage, what, url: page.url(), population, expected, actual, status });
    },
    watch(page: Page) {
      page.on("console", (m) => m.type() === "error" && rec.console_errors.push(m.text().slice(0, 300)));
      page.on("response", (r) => r.status() >= 400 && rec.failed_requests.push(`${r.status()} ${r.url()}`));
    },
    save() {
      fs.writeFileSync(path.join(RES, `${id}.json`), JSON.stringify(rec, null, 1));
    },
  };
}

async function open(page: Page, ds: string, entity: string) {
  await page.goto("/icde?icde=1");
  await page.getByTestId("dataset-picker").click();
  await page.getByTestId(`dataset-option-${ds}`).click();
  await page.getByTestId("entity-search").fill(entity);
  await page.getByTestId(`entity-result-${entity}`).click({ timeout: 20_000 });
  await page.getByTestId("load-archived").click();
  await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
}
async function next(page: Page, to: string) {
  await page.getByTestId("next-stage").first().click();
  await expect(page).toHaveURL(new RegExp(`stage=${to}`), { timeout: 20_000 });
  await page.waitForTimeout(1500);
}
const archiveId = async (page: Page) => ((await (await page.request.get("/api/icde/archive/v1/health")).json()).archive_id as string) ?? "";

async function run(id: string, group: string, ds: string, entity: string, page: Page, body: (r: ReturnType<typeof recorder>) => Promise<void>) {
  const r = recorder(id, group, ds, entity);
  r.watch(page);
  try {
    r.rec.archive_id = await archiveId(page);
    await body(r);
  } catch (e) {
    r.rec.error = String(e).slice(0, 1500);
    await page.screenshot({ path: path.join(SHOTS, group, id, "99_error.png") }).catch(() => undefined);
  } finally {
    r.save();
  }
  expect(r.rec.error).toBeNull();
  expect(r.rec.checks.filter((c) => c.status === "FAIL")).toEqual([]);
}

test.describe.configure({ mode: "parallel" });

test("EDGE_landing", async ({ page }) => {
  await run("EDGE_landing", "landing", "", "", page, async (r) => {
    await page.goto("/icde?icde=1");
    await expect(page.getByTestId("dataset-picker")).toBeVisible({ timeout: 30_000 });
    r.check("landing", "dataset picker shown", true, true);
    r.check("landing", "no API failure message", false, await page.getByTestId("backend-unavailable").isVisible().catch(() => false));
    await r.shot(page, "landing", "start", "dataset picker, no error", "shown");
    await page.getByTestId("dataset-picker").click();
    await page.waitForTimeout(400);
    await r.shot(page, "landing", "dataset_menu", "WD-singer and NELL23K listed", "menu open");
    r.check("landing", "WD-singer offered", true, await page.getByTestId("dataset-option-WD-singer").isVisible());
    r.check("landing", "NELL23K offered", true, await page.getByTestId("dataset-option-NELL23K").isVisible());
  });
});

test("EDGE_refresh_and_history", async ({ page }) => {
  await run("EDGE_refresh_and_history", "wd-singer", "WD-singer", "Q649", page, async (r) => {
    await open(page, "WD-singer", "Q649");
    await next(page, "structural");
    await page.getByTestId("candidate-row").first().click();
    await page.waitForTimeout(1500);
    const url = page.url();
    r.check("refresh", "URL carries dataset, entity, stage, candidate", true, /dataset=WD-singer/.test(url) && /entity=Q649/.test(url) && /stage=structural/.test(url) && /candidate=/.test(url), undefined, url);
    await page.reload();
    await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(2000);
    r.check("refresh", "stage restored after reload", true, /stage=structural/.test(page.url()), undefined, page.url());
    r.check("refresh", "population restored after reload (All = 114)", 114, paren(await page.getByTestId("partition-all").innerText().catch(() => "")));
    r.check("refresh", "selected candidate restored", true, await page.getByTestId("structural-record").isVisible().catch(() => false));
    await r.shot(page, "structural", "after_reload", "structural stage, 114 candidates, selection restored", page.url());
    await next(page, "semantic");
    await page.goBack();
    await page.waitForTimeout(1500);
    r.check("history", "browser Back returns to Structural", true, /stage=structural/.test(page.url()), undefined, page.url());
    await r.shot(page, "structural", "after_back", "Back → structural", page.url());
    await page.goForward();
    await page.waitForTimeout(1500);
    r.check("history", "browser Forward returns to Semantic", true, /stage=semantic/.test(page.url()), undefined, page.url());
    await page.getByTestId("home").first().click().catch(() => undefined);
    await page.waitForTimeout(1200);
    const yes = page.getByTestId("start-over-yes");
    if (await yes.isVisible().catch(() => false)) await yes.click();
    await page.waitForTimeout(800);
    r.check("history", "Home returns to the start (no stale scope)", false, await page.getByTestId("candidate-row").first().isVisible().catch(() => false));
    await r.shot(page, "landing", "after_home", "start screen", page.url());
  });
});

test("EDGE_deep_links", async ({ page }) => {
  await run("EDGE_deep_links", "nell23k", "NELL23K", "concept_sport_baseball", page, async (r) => {
    await page.goto("/icde?icde=1&dataset=NELL23K&entity=concept_sport_baseball&stage=generation");
    await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    r.check("deep-link", "deep link loads the scope (All = 154)", 154, paren(await page.getByTestId("partition-all").innerText()));
    await r.shot(page, "generation", "deep_link", "baseball scope from URL", page.url());
    await page.goto("/icde?icde=1&dataset=NELL23K&entity=concept_sport_baseball&stage=semantic");
    await page.waitForTimeout(4000);
    const st = new URL(page.url()).searchParams.get("stage");
    r.check("deep-link", "deep link to a later stage opens a valid stage", true, ["generation", "structural", "semantic"].includes(st ?? ""), undefined, page.url());
    await r.shot(page, String(st), "deep_link_stage", "valid stage opened", page.url());
    await page.goto("/icde?icde=1&dataset=NELL23K&entity=NOT_AN_ENTITY_xyz&stage=bogus");
    await page.waitForTimeout(4000);
    const body = await page.locator("body").innerText();
    r.check("deep-link", "invalid entity/stage handled without crash", true, !/Unexpected Application Error|TypeError|undefined is not/i.test(body), undefined, body.slice(0, 200));
    await r.shot(page, "generation", "invalid_deep_link", "graceful message, no crash", page.url());
    await page.goto("/icde?icde=1&dataset=NOPE&entity=Q649");
    await page.waitForTimeout(3000);
    const b2 = await page.locator("body").innerText();
    r.check("deep-link", "unknown dataset handled without crash", true, !/Unexpected Application Error|TypeError/i.test(b2), undefined, b2.slice(0, 200));
    await r.shot(page, "landing", "unknown_dataset", "graceful", page.url());
  });
});

test("EDGE_dataset_switch", async ({ page }) => {
  await run("EDGE_dataset_switch", "nell23k", "NELL23K", "concept_sport_baseball", page, async (r) => {
    await open(page, "WD-singer", "Q649");
    await page.getByTestId("dataset-picker").click();
    await page.getByTestId("dataset-option-NELL23K").click();
    await page.waitForTimeout(2000);
    const yes = page.getByTestId("start-over-yes");
    if (await yes.isVisible().catch(() => false)) await yes.click();
    const body = await page.locator("body").innerText();
    r.check("switch", "no Moscow candidates remain after switching dataset", false, /Moscow/.test(body));
    await r.shot(page, "landing", "after_switch", "NELL23K selected, empty scope", page.url());
    await page.getByTestId("entity-search").fill("concept_sport_baseball");
    await page.getByTestId("entity-result-concept_sport_baseball").click({ timeout: 20_000 });
    await page.getByTestId("load-archived").click();
    await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    r.check("switch", "new dataset scope loads (All = 154)", 154, paren(await page.getByTestId("partition-all").innerText()));
    await r.shot(page, "generation", "switched_scope", "baseball 154", page.url());
  });
});

test("EDGE_api_failure_is_not_zero", async ({ page }) => {
  await run("EDGE_api_failure_is_not_zero", "wd-singer", "WD-singer", "Q649", page, async (r) => {
    let fail = true;
    await page.route("**/api/icde/archive/v1/datasets/*/candidates", async (route) => {
      if (fail) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "simulated outage (audit)" }) });
      else await route.continue();
    });
    await page.goto("/icde?icde=1");
    await page.getByTestId("dataset-picker").click();
    await page.getByTestId("dataset-option-WD-singer").click();
    await page.getByTestId("entity-search").fill("Q649");
    await page.getByTestId("entity-result-Q649").click({ timeout: 20_000 });
    await page.getByTestId("load-archived").click();
    await page.waitForTimeout(5000);
    const body = await page.locator("body").innerText();
    r.check("failure", "failure is reported as an error", true, /could not be read|unavailable|failed|error/i.test(body), undefined, body.slice(0, 300));
    r.check("failure", "failure is not shown as zero candidates", false, /No candidate triple involves this entity/.test(body));
    await r.shot(page, "generation", "api_failure", "error notice with Retry; not '0 candidates'", "error shown");
    fail = false;
    const retry = page.getByRole("button", { name: /Retry/i }).first();
    if (await retry.isVisible().catch(() => false)) await retry.click();
    await expect(page.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1000);
    r.check("failure", "Retry recovers (All = 114)", 114, paren(await page.getByTestId("partition-all").innerText()));
    await r.shot(page, "generation", "after_retry", "114 candidates", "recovered");
  });
});

test("EDGE_stale_response", async ({ page }) => {
  await run("EDGE_stale_response", "wd-singer", "WD-singer", "Q145", page, async (r) => {
    await page.route("**/api/icde/archive/v1/datasets/*/candidates", async (route) => {
      const body = route.request().postData() ?? "";
      if (body.includes('"Q649"')) await new Promise((res) => setTimeout(res, 6000));
      await route.continue().catch(() => undefined);
    });
    await page.goto("/icde?icde=1");
    await page.getByTestId("dataset-picker").click();
    await page.getByTestId("dataset-option-WD-singer").click();
    await page.getByTestId("entity-search").fill("Q649");
    await page.getByTestId("entity-result-Q649").click({ timeout: 20_000 });
    await page.getByTestId("load-archived").click();
    await page.waitForTimeout(800);
    // change the scope while Moscow's answer is still in flight
    const chip = page.getByRole("button", { name: /Remove Moscow|Moscow ×|remove/i }).first();
    if (await chip.isVisible().catch(() => false)) await chip.click();
    else await page.getByTestId("change-region").click().catch(() => undefined);
    await page.waitForTimeout(500);
    const search = page.getByTestId("entity-search");
    if (await search.isVisible().catch(() => false)) {
      await search.fill("Q145");
      await page.getByTestId("entity-result-Q145").click({ timeout: 20_000 });
      await page.getByTestId("load-archived").click();
    }
    await page.waitForTimeout(9000);
    const all = paren(await page.getByTestId("partition-all").innerText().catch(() => ""));
    const seeds = await page.getByTestId("selected-entities").innerText().catch(() => "");
    r.check("stale", "late Moscow answer does not overwrite the newer scope", true, all !== 114, undefined, `All=${all} seeds=${seeds.replace(/\s+/g, " ")}`);
    await r.shot(page, "generation", "stale_response", "newer scope kept", `All=${all}`);
  });
});

test("EDGE_session_isolation", async ({ browser }) => {
  const a = await (browser as Browser).newContext();
  const b = await (browser as Browser).newContext();
  const pa = await a.newPage();
  const pb = await b.newPage();
  await run("EDGE_session_isolation", "wd-singer", "WD-singer", "Q414", pa, async (r) => {
    await open(pa, "WD-singer", "Q414");
    await open(pb, "WD-singer", "Q414");
    for (const p of [pa, pb]) {
      await next(p, "structural");
      await next(p, "semantic");
      await next(p, "refinement");
    }
    await pa.getByTestId("candidate-row").first().click();
    await pa.waitForTimeout(1200);
    await pa.getByTestId("decide-accept").click();
    await pa.waitForTimeout(1500);
    const ta = await pa.getByTestId("partition-decided").innerText();
    // B re-reads its own session from the server (reload), then returns to Graph Refinement
    await pb.reload();
    await expect(pb.getByTestId("candidate-row").first()).toBeVisible({ timeout: 60_000 });
    await pb.waitForTimeout(1500);
    for (let i = 0; i < 3 && !/stage=refinement/.test(pb.url()); i++) {
      await pb.getByTestId("next-stage").first().click();
      await pb.waitForTimeout(1500);
    }
    const tb = await pb.getByTestId("partition-decided").innerText().catch(() => "");
    r.check("isolation", "participant A has 1 decision", true, /Decided \(1\)/.test(ta), undefined, ta);
    r.check("isolation", "participant B is unaffected (decided 0)", true, /Decided \(0\)/.test(tb), undefined, tb);
    await r.shot(pa, "refinement", "participant_A", "A: decided 1", ta);
    await r.shot(pb, "refinement", "participant_B", "B: decided 0", tb);
    // open the summary for A
    const sum = pa.getByTestId("open-summary").first();
    if (await sum.isVisible().catch(() => false)) {
      await sum.click();
      await pa.waitForTimeout(2500);
      r.check("summary", "summary view opens after a decision", true, await pa.getByTestId("summary-view").isVisible().catch(() => false));
      await r.shot(pa, "summary", "summary", "refined graph summary with 1 accepted triple", "opened");
    }
  });
  await a.close();
  await b.close();
});

test("EDGE_evaluation_and_adaptation", async ({ page }) => {
  await run("EDGE_evaluation_and_adaptation", "evaluation", "", "", page, async (r) => {
    await page.goto("/icde?icde=1&page=evaluation");
    await page.waitForTimeout(4000);
    const ev = await page.getByTestId("view-evaluation").isVisible().catch(() => false);
    r.check("evaluation", "evaluation page opens", true, ev);
    await r.shot(page, "evaluation", "page", "recorded evaluation results", ev ? "shown" : "missing", ev ? "PASS" : "FAIL");
    const body = await page.locator("body").innerText();
    r.check("evaluation", "no internal labels", [], ["A0_cluster", "V1_matched", "scoring_pool", "LIVE_LOCAL"].filter((x) => body.includes(x)));
    const toAd = page.getByTestId("eval-open-adaptation").first();
    if (await toAd.isVisible().catch(() => false)) {
      await toAd.click();
      await page.waitForTimeout(3500);
      const ad = await page.getByTestId("adaptation").isVisible().catch(() => false);
      r.check("adaptation", "adaptation page opens", true, ad);
      const t = await page.locator("body").innerText();
      fs.mkdirSync(path.join(SHOTS, "adaptation"), { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, "adaptation", "01_adaptation_page.png"), fullPage: true });
      r.rec.shots.push({ file: path.relative(AUDIT, path.join(SHOTS, "adaptation", "01_adaptation_page.png")).replace(/\\/g, "/"), stage: "adaptation", what: "page", url: page.url(), population: "", expected: "recorded adaptation results; live update status stated", actual: t.slice(0, 160).replace(/\s+/g, " "), status: ad ? "PASS" : "FAIL" });
    } else r.check("adaptation", "adaptation entry from evaluation", true, false, undefined, "eval-open-adaptation not visible");
  });
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("EDGE_mobile", async ({ page }) => {
    await run("EDGE_mobile", "mobile", "WD-singer", "Q649", page, async (r) => {
      await page.goto("/icde?icde=1");
      await page.waitForTimeout(2500);
      const ov = async () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      r.check("mobile", "landing: no horizontal overflow", true, (await ov()) <= 2, undefined, String(await ov()));
      await r.shot(page, "landing", "mobile", "usable at 390 px", "");
      await open(page, "WD-singer", "Q649");
      r.check("mobile", "generation: no horizontal overflow", true, (await ov()) <= 2, undefined, String(await ov()));
      await r.shot(page, "generation", "mobile", "list and graph stacked", "");
      await next(page, "structural");
      r.check("mobile", "structural: Next reachable and stage changes", true, /stage=structural/.test(page.url()));
      await r.shot(page, "structural", "mobile", "structural summary", "");
      await page.screenshot({ path: path.join(SHOTS, "mobile", "EDGE_mobile", "full_structural.png"), fullPage: true });
    });
  });
});
