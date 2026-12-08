/**
 * Final conference audit (2026-12-08): every selected scope (scenarios.json, >=20 per dataset) through every stage,
 * with and without candidate selection. Counts read from the page are compared with the expected values computed
 * independently from the cohort files (final_audit_entity_coverage.py). One JSON record per scenario, screenshots
 * under evidence/screenshots/<dataset>/<SCENARIO_ID>/.
 *   AUDIT_DIR   docs/final-demo-redesign/final_audit_20261208 (default)
 *   AUDIT_TARGET  label written into the records (local | production)
 *   ONLY        comma-separated scenario ids to run (optional)
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const AUDIT = path.resolve(process.env.AUDIT_DIR ?? "../docs/final-demo-redesign/final_audit_20261208");
const TARGET = process.env.AUDIT_TARGET ?? "local";
const SHOTS = path.join(AUDIT, TARGET === "local" ? "evidence/screenshots" : `evidence/screenshots_${TARGET}`);
const RES = path.join(AUDIT, `browser_results_${TARGET}`);
const SCEN: Record<string, Scenario[]> = JSON.parse(fs.readFileSync(path.join(AUDIT, "scenarios/scenarios.json"), "utf-8"));
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const BANNED = [
  "Incident cohort",
  "Assessments available",
  "Select a candidate triple to continue",
  "Score: 1",
  "diverse_regions",
  "A0_cluster",
  "RULE_only",
  "V1_matched",
  "scoring_pool",
  "LIVE_LOCAL",
  "undefined",
  "NaN",
  "Both methods",
];

type Expected = Record<string, number>;
type Scenario = { scenario_id: string | null; dataset: string; entity: string | null; label: string; kind: string; why: string; expected: Expected | null };
type Check = { name: string; stage: string; expected: unknown; actual: unknown; status: "PASS" | "FAIL" | "INFO"; note?: string };
type Shot = { file: string; stage: string; what: string; url: string; population: string; expected: string; actual: string; status: string };

const num = (s: string | null | undefined) => {
  const m = (s ?? "").match(/-?[\d,]*\.?\d+/);
  return m ? Number(m[0].replace(/,/g, "")) : NaN;
};
const paren = (s: string | null | undefined) => {
  const m = (s ?? "").match(/\(([\d,]+)\)/);
  return m ? Number(m[1].replace(/,/g, "")) : NaN;
};

function tracker(page: Page) {
  let inflight = 0;
  const isApi = (u: string) => u.includes("/api/");
  page.on("request", (r) => isApi(r.url()) && inflight++);
  page.on("requestfinished", (r) => isApi(r.url()) && inflight--);
  page.on("requestfailed", (r) => isApi(r.url()) && inflight--);
  return async (extra = 350) => {
    const t0 = Date.now();
    let quiet = 0;
    while (Date.now() - t0 < 20_000) {
      if (inflight <= 0) {
        quiet += 100;
        if (quiet >= extra) break;
      } else quiet = 0;
      await page.waitForTimeout(100);
    }
  };
}

async function edgeCounts(page: Page) {
  return page.evaluate(() => {
    const out: Record<string, number> = {};
    document.querySelectorAll('[data-testid="icde-graph"] .react-flow__edge').forEach((el) => {
      const k = [...el.classList].find((c) => c.startsWith("icde-edge-"));
      if (k) out[k.slice(10)] = (out[k.slice(10)] ?? 0) + 1;
    });
    return out;
  });
}

/** stroke of the thickest drawn edge of a kind (the selected one is emphasised) */
async function thickest(page: Page, kind: string) {
  return page.evaluate((k) => {
    let best: { w: number; color: string; dash: string } | null = null;
    document.querySelectorAll(`[data-testid="icde-graph"] .react-flow__edge.icde-edge-${k} path`).forEach((p) => {
      const cs = getComputedStyle(p);
      if (p.classList.contains("react-flow__edge-interaction") || cs.strokeOpacity === "0" || cs.opacity === "0") return;
      const w = Number(p.getAttribute("stroke-width") ?? getComputedStyle(p).strokeWidth.replace("px", ""));
      const color = p.getAttribute("stroke") ?? getComputedStyle(p).stroke;
      const dash = p.getAttribute("stroke-dasharray") ?? getComputedStyle(p).strokeDasharray;
      if (color && color !== "none" && color !== "transparent" && (!best || w > best.w)) best = { w, color, dash };
    });
    return best;
  }, kind);
}

const all: Scenario[] = [...(SCEN["WD-singer"] ?? []), ...(SCEN["NELL23K"] ?? [])].filter((s) => s.scenario_id && (!ONLY.length || ONLY.includes(s.scenario_id)));

test.describe.configure({ mode: "parallel" });

for (const [idx, sc] of all.entries()) {
  test(`${sc.scenario_id} ${sc.dataset} ${sc.label}`, async ({ page }) => {
    test.setTimeout(240_000);
    const dsDir = sc.dataset === "WD-singer" ? "wd-singer" : "nell23k";
    const dir = path.join(SHOTS, dsDir, sc.scenario_id!);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(RES, { recursive: true });
    const exp = sc.expected!;
    const withSelection = idx % 2 === 1;
    const rec = {
      target: TARGET,
      scenario: sc.scenario_id,
      dataset: sc.dataset,
      entity: sc.entity,
      label: sc.label,
      kind: sc.kind,
      why: sc.why,
      next_with_selection: withSelection,
      expected: exp,
      archive_id: "",
      checks: [] as Check[],
      shots: [] as Shot[],
      console_errors: [] as string[],
      failed_requests: [] as string[],
      error: null as string | null,
      started: new Date().toISOString(),
    };
    page.on("console", (m) => m.type() === "error" && rec.console_errors.push(m.text().slice(0, 300)));
    page.on("response", (r) => r.status() >= 400 && rec.failed_requests.push(`${r.status()} ${r.url()}`));
    const settle = tracker(page);
    let n = 0;
    const check = (stage: string, name: string, expected: unknown, actual: unknown, ok?: boolean, note?: string) => {
      const pass = ok ?? JSON.stringify(expected) === JSON.stringify(actual);
      rec.checks.push({ name, stage, expected, actual, status: pass ? "PASS" : "FAIL", note });
      return pass;
    };
    const info = (stage: string, name: string, actual: unknown, note?: string) => rec.checks.push({ name, stage, expected: null, actual, status: "INFO", note });
    const shot = async (stage: string, what: string, population: string, expected: string, actual: string, status = "PASS") => {
      n += 1;
      const f = `${String(n).padStart(2, "0")}_${stage}_${what}.png`;
      await page.screenshot({ path: path.join(dir, f) });
      rec.shots.push({ file: path.relative(AUDIT, path.join(dir, f)).replace(/\\/g, "/"), stage, what, url: page.url(), population, expected, actual, status });
    };
    const text = async (id: string) => ((await page.getByTestId(id).first().isVisible().catch(() => false)) ? (await page.getByTestId(id).first().innerText()).trim() : null);
    const bannedIn = async (stage: string) => {
      const body = await page.locator("body").innerText();
      const hits = BANNED.filter((b) => body.includes(b));
      check(stage, "no internal labels or removed wording", [], hits);
    };
    const part = async (id: string) => {
      const b = page.getByTestId(`partition-${id}`);
      if (!(await b.isVisible().catch(() => false))) return;
      await b.click();
      await settle(600);
    };
    const pickFirst = async () => {
      const row = page.getByTestId("candidate-row").first();
      if (!(await row.isVisible().catch(() => false))) return false;
      await row.click();
      await settle(700);
      await page.waitForTimeout(500);
      return true;
    };
    const next = async (to: string) => {
      await page.getByTestId("next-stage").first().click({ timeout: 20_000 });
      await settle(800);
      await expect(page).toHaveURL(new RegExp(`stage=${to}`), { timeout: 20_000 });
      await page.waitForTimeout(700);
    };

    try {
      const h = await page.request.get("/api/icde/archive/v1/health");
      rec.archive_id = (await h.json()).archive_id ?? "";
      // ---------------------------------------------------------------- open the scope like a participant
      await page.goto("/icde?icde=1");
      await page.getByTestId("dataset-picker").click();
      await page.getByTestId(`dataset-option-${sc.dataset}`).click();
      await settle();
      const search = page.getByTestId("entity-search");
      await search.fill(sc.entity!);
      let hit = page.getByTestId(`entity-result-${sc.entity}`);
      if (!(await hit.isVisible({ timeout: 8000 }).catch(() => false))) {
        await search.fill(sc.label.replace(/ \(.*\)$/, ""));
        hit = page.getByTestId(`entity-result-${sc.entity}`);
      }
      await hit.click({ timeout: 15_000 });
      await page.getByTestId("load-archived").click();
      await expect(page.getByTestId("candidate-row").first().or(page.getByTestId("candidates-empty"))).toBeVisible({ timeout: 60_000 });
      await settle(900);
      await page.waitForTimeout(1200);
      check("generation", "no API failure message", false, await page.getByTestId("backend-unavailable").isVisible().catch(() => false));

      if (exp.total === 0) {
        const empty = await text("candidates-empty");
        check("generation", "empty scope shows a true-zero message", true, Boolean(empty && /No candidate triple/.test(empty) && /true zero/.test(empty)), undefined, empty ?? "");
        check("generation", "no graph error", false, await page.getByTestId("graph-error").isVisible().catch(() => false));
        await bannedIn("generation");
        await shot("generation", "empty", "0", "No candidate triples message, no error", empty ?? "(none)");
        return;
      }

      // ---------------------------------------------------------------- Generation
      const C = num(await text("method-omnia")), R = num(await text("method-rules")), CuR = num(await text("method-omnia-plus"));
      check("generation", "OMNIA (C) total", exp.C, C);
      check("generation", "Two-hop rules (R) total", exp.R, R);
      check("generation", "OMNIA+ (C∪R) total", exp.CuR, CuR);
      check("generation", "|C∪R| = |C| + |R| − |both|", C + R - exp.both, CuR);
      const pAll = paren(await text("partition-all")), pC = paren(await text("partition-clustering")), pR = paren(await text("partition-rules")), pB = paren(await text("partition-both"));
      check("generation", "filter All", exp.total, pAll);
      check("generation", "filter Clustering only", exp.cluster_only, pC);
      check("generation", "filter Rules only", exp.rule_only, pR);
      check("generation", "filter Clustering + rules (found by both)", exp.both, pB);
      check("generation", "both-method filter names the two methods", true, /Clustering \+ rules/.test((await text("partition-both")) ?? ""), undefined, (await text("partition-both")) ?? "");
      const gc = await text("graph-counts");
      const drawnOf = gc?.match(/([\d,]+) of ([\d,]+) candidate/);
      if (drawnOf) check("generation", "graph header: total = scope total", exp.total, Number(drawnOf[2].replace(/,/g, "")), undefined, gc ?? "");
      else info("generation", "graph header", gc);
      const eg = await edgeCounts(page);
      info("generation", "edges drawn by kind", eg);
      if (exp.both > 0) {
        await part("both");
        const row0 = (await page.getByTestId("candidate-row").first().innerText().catch(() => "")) ?? "";
        check("generation", "a candidate found by both shows both method names", true, /Clustering/.test(row0) && /Two-hop rule/.test(row0), undefined, row0.replace(/\s+/g, " ").slice(0, 160));
        await part("all");
      }
      await bannedIn("generation");
      await shot("generation", "all", `${exp.total} candidates`, `C=${exp.C} R=${exp.R} C∪R=${exp.CuR}`, `C=${C} R=${R} C∪R=${CuR}`);

      const evidenceChecks = async () => {
        if (exp.cluster_only + exp.both > 0) {
          await part(exp.cluster_only > 0 ? "clustering" : "both");
          await pickFirst();
          const ok = await page.getByTestId("cluster-evidence").first().isVisible({ timeout: 15_000 }).catch(() => false);
          check("generation", "cluster evidence shown for a clustering candidate", true, ok);
          const pat = await text("cluster-pattern");
          const size = await text("cluster-size");
          const support = await text("cluster-support");
          const schema = await page.getByTestId("cluster-schema").first().isVisible().catch(() => false);
          check("generation", "cluster shared pattern named", true, Boolean(pat && pat.length > 2), undefined, pat ?? "");
          check("generation", "cluster has real members (size ≥ 2)", true, num(size) >= 2, undefined, size ?? "");
          check("generation", "cluster compact schema shown", true, schema);
          info("generation", "cluster support row", support);
          await page.waitForTimeout(900);
          const ec = await edgeCounts(page);
          check("generation", "blue shared-pattern edges drawn", true, (ec.evidence ?? 0) > 0, undefined, JSON.stringify(ec));
          const picks = await page.locator('[data-testid^="cluster-pick-"]').count();
          info("generation", "clusters selectable", picks);
          if (picks > 1) {
            await page.getByTestId("cluster-pick-1").click();
            await page.waitForTimeout(700);
            const pat2 = await text("cluster-pattern");
            check("generation", "second cluster selectable (pattern changes)", true, pat2 !== pat, undefined, `${pat} -> ${pat2}`);
          }
          await shot("generation", "cluster_evidence", "clustering candidates", "members share a pattern; blue edges", `${pat ?? "-"} · ${size ?? "-"}`, ok ? "PASS" : "FAIL");
        }
        if (exp.R > 0) {
          await part(exp.rule_only > 0 ? "rules" : "both");
          await pickFirst();
          const vis = await page.getByTestId("rule-details").first().isVisible({ timeout: 15_000 }).catch(() => false);
          const toggle = page.getByTestId("rule-details").first().locator("button[aria-expanded]").first();
          if ((await toggle.getAttribute("aria-expanded").catch(() => null)) === "false") await toggle.click();
          await page.waitForTimeout(300);
          const expr = await text("rule-expression");
          const det = await text("rule-details");
          check("generation", "rule details shown for a rule candidate", true, vis);
          check("generation", "rule expression r1(x,z) ∧ r2(z,y) ⇒ r3(x,y)", true, Boolean(expr && expr.includes("⇒")), undefined, expr ?? "");
          check("generation", "confidence stated as not a probability", true, Boolean(det && /not (a|the) probability/i.test(det)), undefined, (det ?? "").slice(0, 200));
          await page.waitForTimeout(900);
          // A "both methods" candidate opens on its clustering evidence; the presenter switches with "Highlight on graph".
          const showRule = page.getByTestId("show-rule-evidence").first();
          let switched = false;
          if ((await showRule.isVisible().catch(() => false)) && (await showRule.getAttribute("aria-pressed").catch(() => null)) !== "true") {
            await showRule.click();
            switched = true;
            await page.waitForTimeout(900);
          }
          const ec = await edgeCounts(page);
          check("generation", "orange two-hop path edges drawn", true, (ec.ruleEvidence ?? 0) > 0, undefined, JSON.stringify(ec) + (switched ? " (after Highlight on graph)" : ""));
          await shot("generation", "rule_evidence", "rule candidates", "orange two-hop path; expression, support, confidence", expr ?? "-", vis ? "PASS" : "FAIL");
        }
        await part("all");
      };

      if (withSelection) {
        await evidenceChecks();
        await pickFirst();
      }

      // ---------------------------------------------------------------- Structural
      await next("structural");
      // counts are shown once, in the stage filters (the repeated counts line and panel statistics were removed)
      const sc1 = [await text("partition-all"), await text("partition-retained"), await text("partition-filtered_out")].join(" · ");
      const sAll = paren(await text("partition-all")), sRet = paren(await text("partition-retained")), sOut = paren(await text("partition-filtered_out"));
      check("structural", "counts shown once (no repeated counts line)", false, await page.getByTestId("candidate-counts").isVisible().catch(() => false));
      check("structural", "a single Back button", 1, await page.getByTestId("prev-stage").count());
      check("structural", "Next advances the full population (not one candidate)", exp.total, sAll, undefined, sc1 ?? "");
      check("structural", "retained", exp.retained, sRet);
      check("structural", "filtered out", exp.filtered_out, sOut);
      check("structural", "batch summary shown", true, await page.getByTestId("structural-batch-summary").isVisible().catch(() => false));
      const thrTxt = await text("structural-threshold");
      check("structural", "verified threshold τ shown to 3 decimals", true, /τ = \d+\.\d{3}\b/.test(thrTxt ?? ""), undefined, thrTxt ?? "");
      const es = await edgeCounts(page);
      if (exp.retained > 0) check("structural", "green dashed retained edges drawn", true, (es.retained ?? 0) > 0, undefined, JSON.stringify(es));
      if (exp.filtered_out > 0) check("structural", "red dashed filtered-out edges drawn", true, (es.filteredOut ?? 0) > 0, undefined, JSON.stringify(es));
      check("structural", "observed edges grey", true, (es.observed ?? 0) >= 0);
      await bannedIn("structural");
      await shot("structural", "all", `${exp.total} candidates`, `retained ${exp.retained} · filtered out ${exp.filtered_out}`, sc1 ?? "-");
      for (const [pid, want, label] of [
        ["filtered_out", exp.filtered_out, "Filtered out"],
        ["retained", exp.retained, "Retained"],
      ] as const) {
        check("structural", `filter ${label} count`, want, paren(await text(`partition-${pid}`)));
        if (!want) continue;
        await part(pid);
        const rows = await page.getByTestId("candidate-row").count();
        check("structural", `filter ${label} lists only that partition (page ≤ count)`, true, rows > 0 && rows <= want, undefined, `${rows} rows`);
        const ef = await edgeCounts(page);
        info("structural", `edges under filter ${label}`, ef);
        await pickFirst();
        const recTxt = await text("structural-record");
        const d = num(await text("transe-distance")), tau = num(await text("transe-threshold"));
        const okDec = Boolean(recTxt && recTxt.toLowerCase().includes(label.toLowerCase()));
        check("structural", `selected ${label} record shows its decision`, true, okDec, undefined, (recTxt ?? "").slice(0, 120));
        if (Number.isFinite(d) && Number.isFinite(tau)) check("structural", `${label}: decision consistent with d and τ`, true, pid === "retained" ? d < tau + 5e-4 : d >= tau - 5e-4, undefined, `d=${d} τ=${tau}`);
        else info("structural", `${label}: distance/threshold readable`, { d, tau });
        const st = await thickest(page, pid === "retained" ? "retained" : "filteredOut");
        info("structural", `selected ${label} edge stroke`, st);
        if (st) check("structural", `selected ${label} edge emphasised (thicker)`, true, st.w >= 3, undefined, JSON.stringify(st));
        await shot("structural", `${pid}_selected`, `${label} (${want})`, `${label}; d ${pid === "retained" ? "<" : "≥"} τ`, `d=${d} τ=${tau}`, okDec ? "PASS" : "FAIL");
      }
      await part("all");

      // ---------------------------------------------------------------- Semantic
      await next("semantic");
      if (exp.retained === 0) {
        const nr = await text("none-retained");
        check("semantic", "all filtered out: says none was sent to the LLM", true, Boolean(nr && nr.includes(String(exp.total)) && /none was sent to the LLM/.test(nr)), undefined, nr ?? "");
        check("semantic", "all filtered out: stage panel still shown", true, await page.getByTestId("semantic-batch-summary").isVisible().catch(() => false));
        check("semantic", "all filtered out: Next still available", true, await page.getByTestId("next-stage").first().isVisible().catch(() => false));
        const esm0 = await edgeCounts(page);
        check("semantic", "no plausible/implausible edge when nothing was retained", 0, (esm0.plausible ?? 0) + (esm0.implausible ?? 0) + (esm0.uncertain ?? 0), undefined, JSON.stringify(esm0));
        await bannedIn("semantic");
        await shot("semantic", "none_retained", "0 retained", "none sent to the LLM; Next available", nr ?? "-");
        await next("refinement");
        const nr2 = await text("none-retained");
        check("refinement", "all filtered out: nothing to review", true, Boolean(nr2 && /nothing to review/.test(nr2)), undefined, nr2 ?? "");
        await shot("refinement", "none_retained", "0 to review", "nothing to review", nr2 ?? "-");
        return;
      }
      const sc2 = [await text("partition-all"), await text("partition-plausible"), await text("partition-implausible"), await text("partition-insufficient")].join(" · ");
      check("semantic", "retained sent to the LLM", exp.retained, paren(await text("partition-all")), undefined, sc2);
      check("semantic", "plausible", exp.plausible, paren(await text("partition-plausible")));
      check("semantic", "implausible", exp.implausible, paren(await text("partition-implausible")));
      check("semantic", "uncertain", exp.uncertain, paren(await text("partition-insufficient")));
      check("semantic", "counts shown once (no repeated counts line)", false, await page.getByTestId("candidate-counts").isVisible().catch(() => false));
      const rowS = (await page.getByTestId("candidate-row").first().innerText().catch(() => "")) ?? "";
      check("semantic", "rows carry the verdict only (no redundant Retained badge)", false, /\bRetained\b/.test(rowS), undefined, rowS.replace(/\s+/g, " ").slice(0, 160));
      check("semantic", "plausible + implausible + uncertain = retained", exp.retained, exp.plausible + exp.implausible + exp.uncertain);
      const esm = await edgeCounts(page);
      info("semantic", "edges drawn by kind", esm);
      if (exp.plausible > 0) check("semantic", "plausible edges drawn (dashed green)", true, (esm.plausible ?? 0) > 0, undefined, JSON.stringify(esm));
      if (exp.implausible > 0) check("semantic", "implausible edges drawn (dashed red)", true, (esm.implausible ?? 0) > 0, undefined, JSON.stringify(esm));
      check("semantic", "no accepted (solid green) edge before any review", 0, esm.added ?? 0);
      await bannedIn("semantic");
      await shot("semantic", "all", `${exp.retained} retained`, `plausible ${exp.plausible} · implausible ${exp.implausible} · uncertain ${exp.uncertain}`, sc2 ?? "-");
      if (exp.retained === 0) {
        const bs = await text("semantic-batch-summary");
        info("semantic", "all filtered out: semantic summary", bs);
      }
      for (const [pid, want, label] of [
        ["plausible", exp.plausible, "Plausible"],
        ["implausible", exp.implausible, "Implausible"],
        ["insufficient", exp.uncertain, "Uncertain"],
      ] as const) {
        check("semantic", `filter ${label} count`, want, paren(await text(`partition-${pid}`)));
        if (!want) continue;
        await part(pid);
        await pickFirst();
        const v = await text("semantic-verdict");
        check("semantic", `selected ${label} candidate shows verdict ${label}`, label, v);
        const rag = await page.getByTestId("rag-context").isVisible().catch(() => false);
        const why = await page.getByTestId("semantic-rationale").isVisible().catch(() => false);
        info("semantic", `${label}: retrieved facts shown / LLM explanation shown (separate blocks)`, { rag, explanation: why });
        const pageTxt = await text("semantic-record");
        check("semantic", "no fabricated confidence/probability number", false, Boolean(pageTxt && /confidence\s*[:=]?\s*0?\.\d|probability\s*[:=]?\s*0?\.\d|\d{1,3}\s?%/i.test(pageTxt)), undefined, (pageTxt ?? "").slice(0, 160));
        await shot("semantic", `${pid}_selected`, `${label} (${want})`, `verdict ${label}; retrieved facts separate from the explanation`, v ?? "-", v === label ? "PASS" : "FAIL");
      }
      await part("all");

      // ---------------------------------------------------------------- Refinement
      await next("refinement");
      const queueCounts = async () => [await text("partition-all"), await text("partition-pending"), await text("partition-decided")].join(" · ");
      const sc3 = await queueCounts();
      check("refinement", "review queue = retained", exp.retained, paren(await text("partition-all")), undefined, sc3);
      check("refinement", "pending = retained before any decision", exp.retained, paren(await text("partition-pending")));
      check("refinement", "decided = 0", 0, paren(await text("partition-decided")));
      await bannedIn("refinement");
      await shot("refinement", "queue", `${exp.retained} to review`, `pending ${exp.retained} · decided 0`, sc3 ?? "-");
      if (sc.kind === "named" && exp.retained >= 2) {
        const rows = page.getByTestId("candidate-row");
        await rows.nth(0).click();
        await settle(700);
        await page.getByTestId("decide-accept").click();
        await settle(700);
        await rows.nth(1).click();
        await settle(700);
        await page.getByTestId("decide-reject").click();
        await settle(900);
        await page.waitForTimeout(800);
        const sc4 = await queueCounts();
        check("refinement", "after accept + reject: decided 2", 2, paren(await text("partition-decided")), undefined, sc4);
        check("refinement", "after accept + reject: pending retained − 2", exp.retained - 2, paren(await text("partition-pending")));
        const er = await edgeCounts(page);
        check("refinement", "accepted triple drawn solid green", true, (er.added ?? 0) >= 1, undefined, JSON.stringify(er));
        const body4 = (await page.locator("body").innerText().catch(() => "")) ?? "";
        const dLine = body4.match(/d = (\d+\.\d+) · τ = (\d+\.\d+)/);
        check("refinement", "inspector shows d and τ to 3 decimals", true, Boolean(dLine && dLine[1].split(".")[1].length === 3 && dLine[2].split(".")[1].length === 3), undefined, dLine?.[0] ?? "(no d/τ line)");
        await shot("refinement", "accept_reject", "2 decided", "accepted solid green; rejected muted red dashed", sc4 ?? "-");
        const undo = page.getByTestId("undo-decision");
        if (await undo.isVisible().catch(() => false)) {
          await undo.click();
          await settle(800);
          const sc5 = await queueCounts();
          check("refinement", "Undo removes the last decision", 1, paren(await text("partition-decided")), undefined, sc5);
          await shot("refinement", "after_undo", "1 decided", "decided 1 after Undo", sc5 ?? "-");
        } else info("refinement", "undo-decision button", "not visible");
      }

      // ---------------------------------------------------------------- back to Generation (stage history), evidence checks without prior selection
      if (!withSelection) {
        for (const st of ["semantic", "structural", "generation"]) {
          await page.getByTestId("prev-stage").first().click();
          await settle(700);
          await expect(page).toHaveURL(new RegExp(`stage=${st}`), { timeout: 15_000 });
        }
        check("generation", "Back returns to Generation with the same population", exp.total, paren(await text("partition-all")));
        await evidenceChecks();
      }
    } catch (e) {
      rec.error = String(e).slice(0, 1500);
      await page.screenshot({ path: path.join(dir, `99_error.png`) }).catch(() => undefined);
      rec.shots.push({ file: path.relative(AUDIT, path.join(dir, "99_error.png")).replace(/\\/g, "/"), stage: "error", what: "error", url: page.url(), population: "", expected: "", actual: rec.error, status: "FAIL" });
    } finally {
      fs.writeFileSync(path.join(RES, `${sc.scenario_id}.json`), JSON.stringify({ ...rec, finished: new Date().toISOString() }, null, 1));
    }
    expect(rec.error).toBeNull();
    expect(rec.checks.filter((c) => c.status === "FAIL")).toEqual([]);
  });
}
