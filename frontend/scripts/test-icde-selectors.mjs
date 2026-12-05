// Unit tests for src/icde/selectors.ts (pure functions). Bundled with the installed esbuild, run with node:test.
//   node scripts/test-icde-selectors.mjs
import { build } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const out = join(mkdtempSync(join(tmpdir(), "icde-sel-")), "selectors.mjs");
await build({ entryPoints: ["src/icde/selectors.ts"], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "silent" });
const S = await import(pathToFileURL(out).href);

const key = (h, r, t) => JSON.stringify([h, r, t]);
const row = (h, r, t, m, a0, v1, extra = {}) => ({
  key: key(h, r, t), head: h, relation: r, tail: t, labels: { head: null, relation: null, tail: null },
  arms: { A0: a0 === null ? null : { in_topB: a0 > 0, topB_rank: a0 > 0 ? a0 : null, pool_rank: 1, rank_score: 1, sources: "L0_omnia" }, V1: v1 === null ? null : { in_topB: v1 > 0, topB_rank: v1 > 0 ? v1 : null, pool_rank: 1, rank_score: 1, sources: "L0_omnia|L1_rule" } },
  membership: m, source_support: { l0: true, l1: false, tokens: [] }, rule: null, rt_freq: null,
  structural: { state: "not_recorded", reason: "" }, semantic: { state: "not_recorded", reason: "" }, ...extra,
});
const nb = (id, hop = 0, seed = false) => ({ id, label: null, degree: 1, hop, is_seed: seed, omitted_neighbors: 0, boundary: false });
const ob = (h, r, t) => ({ id: key(h, r, t), source: h, target: t, relation: r, relation_label: null, kind: "observed" });
const base = { nodes: [nb("001", 0, true), nb("01", 1), nb("1", 1)], edges: [ob("001", "p", "01"), ob("01", "p", "001"), ob("001", "q", "01"), ob("1", "s", "1")], overlay: [], selected: null, mode: "candidates", session: null, focus: null, labels: {}, relationLabels: {}, totalCap: { nodes: 200, edges: 400 } };

test("ids that differ only by leading zeros stay distinct", () => {
  const m = S.buildGraphModel(base);
  assert.deepEqual(m.nodes.map((n) => n.id).sort(), ["001", "01", "1"]);
});

test("parallel and reverse edges keep exact directed identity; self loop flagged", () => {
  const m = S.buildGraphModel(base);
  assert.equal(m.edges.length, 4);
  const pair = m.edges.filter((e) => [e.source, e.target].sort().join() === ["001", "01"].sort().join());
  assert.equal(pair.length, 3);
  assert.deepEqual(new Set(pair.map((e) => e.parallelIndex)), new Set([0, 1, 2]));
  assert.ok(m.edges.find((e) => e.source === "1" && e.target === "1").selfLoop);
});

test("accepted candidate is one logical edge, not a dashed copy plus a green copy", () => {
  const r = row("001", "x", "1", "omniaPlus", null, 3);
  const session = { overlay: { added: [{ triple: ["001", "x", "1"], via: "accept" }], rejected: [], uncertain: [], corrections_already_observed: [], counts: { unique_added: 1, rejected: 0, uncertain: 0, decisions: 1 } } };
  const m = S.buildGraphModel({ ...base, overlay: [r], session, mode: "review" });
  const es = m.edges.filter((e) => e.id === key("001", "x", "1"));
  assert.equal(es.length, 1);
  assert.equal(es[0].kind, "added");
});

test("refined graph excludes rejected and uncertain predictions and keeps observed edges", () => {
  const rj = row("001", "rej", "1", "both", 1, 1);
  const un = row("01", "unc", "1", "omnia", 2, null);
  const ac = row("1", "acc", "01", "omniaPlus", null, 4);
  const session = { overlay: { added: [{ triple: ["1", "acc", "01"], via: "accept" }], rejected: [{ triple: ["001", "rej", "1"], via: "reject" }], uncertain: [{ triple: ["01", "unc", "1"], via: "uncertain" }], corrections_already_observed: [], counts: {} } };
  const m = S.buildGraphModel({ ...base, overlay: [rj, un, ac], session, mode: "refined" });
  const ids = new Set(m.edges.map((e) => e.id));
  assert.ok(ids.has(key("1", "acc", "01")));
  assert.ok(!ids.has(key("001", "rej", "1")));
  assert.ok(!ids.has(key("01", "unc", "1")));
  assert.ok(ids.has(key("001", "p", "01")));
});

test("overlay draws each method's best archived ranks; membership is not inferred from what is drawn", () => {
  const rows = [row("a", "r", "b", "both", 1, 9), row("a", "r", "c", "omnia", 2, null), row("a", "r", "d", "omniaPlus", null, 1), row("a", "r", "e", "omniaPlus", null, 2)];
  const o = S.overlayRows(rows, "compare", 1);
  assert.deepEqual(o.map((r) => r.tail).sort(), ["b", "d"]);
  assert.equal(o.find((r) => r.tail === "b").membership, "both");
  assert.deepEqual(S.overlayRows(rows, "V1", 2).map((r) => r.tail), ["d", "e"]);
});

test("display caps count every drawn element and keep the selected candidate", () => {
  const many = Array.from({ length: 30 }, (_, i) => row("001", "r", `n${i}`, "omniaPlus", null, i + 1));
  const m = S.buildGraphModel({ ...base, overlay: many, selected: many[29], totalCap: { nodes: 10, edges: 12 } });
  assert.equal(m.nodes.length, 10);
  assert.ok(m.nodes.some((n) => n.id === "n29"));
  assert.ok(m.capped.nodes > 0);
  assert.equal(m.counts.totalNodes, m.nodes.length);
});

test("stable layout: existing positions never move; new nodes land near a placed neighbour", () => {
  const m = S.buildGraphModel(base);
  const first = S.placeNodes(m.nodes, m.edges, {});
  assert.equal(Object.keys(first).length, 3);
  const m2 = S.buildGraphModel({ ...base, nodes: [...base.nodes, nb("new", 2)], edges: [...base.edges, ob("01", "z", "new")] });
  const second = S.placeNodes(m2.nodes, m2.edges, first);
  assert.deepEqual(Object.keys(second), ["new"]);
  const d = Math.hypot(second.new.x - first["01"].x, second.new.y - first["01"].y);
  assert.ok(d > 100 && d < 1200);
});

test("nullable arithmetic: missing is never zero; recorded zero stays zero", () => {
  assert.equal(S.delta(null, 5), null);
  assert.equal(S.delta(7, 0), -7);
  assert.equal(S.fmtNum(null), "—");
  assert.equal(S.fmtNum(-0.0001, 2), "0.00");
  const v = S.pairViews([
    { dataset: "x", status: "matched", A0_hits: 7, V1_hits: 0 },
    { dataset: "y", status: "incompatible_or_missing", A0_hits: null, V1_hits: 3 },
  ]);
  assert.equal(v[0].direction, "declined");
  assert.equal(v[1].direction, "unavailable");
  assert.deepEqual(S.outcomeCounts(v), { matched: 1, improved: 0, tied: 0, declined: 1, unavailable: 1 });
});

test("stage summary never reports a missing track as recorded", () => {
  const sel = row("a", "r", "b", "both", 1, 1, { structural: { state: "not_recorded", reason: "" }, semantic: { state: "recorded" } });
  const st = S.deriveStageSummary({ hasScope: true, loading: false, error: false, total: 3, counts: null, structuralState: "missing", semanticState: "recorded", rowsLoaded: [], selected: sel, session: null, adaptationRecords: 0 });
  assert.equal(st.find((x) => x.key === "structural").state, "missing");
  assert.equal(st.find((x) => x.key === "semantic").state, "recorded");
  assert.equal(st.find((x) => x.key === "adaptation").state, "missing");
});

test("CSV cells are spreadsheet-safe", () => {
  assert.equal(S.csvCell("=1+1"), "'=1+1");
  assert.equal(S.csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(S.csvCell(null), "");
});
