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
// the model takes the canonical observed selection (same selector as the "Displayed" scope)
const model = (g) => {
  const { nodes, edges, hidden, pinned, ...rest } = g;
  return S.buildGraphModel({ ...rest, hidden, pinned, observed: S.selectObserved({ nodes, edges }, { hidden, protectedIds: pinned }) });
};

test("ids that differ only by leading zeros stay distinct", () => {
  const m = model(base);
  assert.deepEqual(m.nodes.map((n) => n.id).sort(), ["001", "01", "1"]);
});

test("parallel and reverse edges keep exact directed identity; self loop flagged", () => {
  const m = model(base);
  assert.equal(m.edges.length, 4);
  const pair = m.edges.filter((e) => [e.source, e.target].sort().join() === ["001", "01"].sort().join());
  assert.equal(pair.length, 3);
  assert.deepEqual(new Set(pair.map((e) => e.parallelIndex)), new Set([0, 1, 2]));
  assert.ok(m.edges.find((e) => e.source === "1" && e.target === "1").selfLoop);
});

test("accepted candidate is one logical edge, not a dashed copy plus a green copy", () => {
  const r = row("001", "x", "1", "omniaPlus", null, 3);
  const session = { overlay: { added: [{ triple: ["001", "x", "1"], via: "accept" }], rejected: [], uncertain: [], corrections_already_observed: [], counts: { unique_added: 1, rejected: 0, uncertain: 0, decisions: 1 } } };
  const m = model({ ...base, overlay: [r], session, mode: "review" });
  const es = m.edges.filter((e) => e.id === key("001", "x", "1"));
  assert.equal(es.length, 1);
  assert.equal(es[0].kind, "added");
});

test("refined graph excludes rejected and uncertain predictions and keeps observed edges", () => {
  const rj = row("001", "rej", "1", "both", 1, 1);
  const un = row("01", "unc", "1", "omnia", 2, null);
  const ac = row("1", "acc", "01", "omniaPlus", null, 4);
  const session = { overlay: { added: [{ triple: ["1", "acc", "01"], via: "accept" }], rejected: [{ triple: ["001", "rej", "1"], via: "reject" }], uncertain: [{ triple: ["01", "unc", "1"], via: "uncertain" }], corrections_already_observed: [], counts: {} } };
  const m = model({ ...base, overlay: [rj, un, ac], session, mode: "refined" });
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
  const m = model({ ...base, overlay: many, selected: many[29], totalCap: { nodes: 10, edges: 12 } });
  assert.equal(m.nodes.length, 10);
  assert.ok(m.nodes.some((n) => n.id === "n29"));
  assert.ok(m.capped.overlayRowsSkipped > 0); // optional overlay rows are skipped whole, never half-drawn
  assert.equal(m.counts.totalNodes, m.nodes.length);
  assert.ok(m.edges.every((e) => m.nodes.some((n) => n.id === e.source) && m.nodes.some((n) => n.id === e.target)));
});

test("stable layout: existing positions never move; new nodes land near a placed neighbour", () => {
  const m = model(base);
  const first = S.placeNodes(m.nodes, m.edges, {});
  assert.equal(Object.keys(first).length, 3);
  const m2 = model({ ...base, nodes: [...base.nodes, nb("new", 2)], edges: [...base.edges, ob("01", "z", "new")] });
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
  // a signed change keeps the direction of a small recorded value; only an exact zero is unsigned
  assert.equal(S.fmtSigned(-0.0006, 2), "-0.00");
  assert.equal(S.fmtSigned(0.0004, 2, " pp"), "+0.00 pp");
  assert.equal(S.fmtSigned(0, 2), "0.00");
  assert.equal(S.fmtSigned(1.0527, 2), "+1.05");
  assert.equal(S.fmtSigned(-1.7149, 2), "-1.71");
  assert.equal(S.fmtSigned(null), "—");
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

// ------------------------------------------------------------------ graph exploration release (G06–G11)
const page = (fp, offset, edges, next = null, total = 99) => ({
  query_fingerprint: fp, offset, next_cursor: next, total_matching_triples: total,
  edges: edges.map(([h, r, t]) => ({ source: h, target: t, relation: r, relation_label: null })),
  nodes: [...new Set(edges.flatMap(([h, , t]) => [h, t]))].map((id) => ({ id, label: null, degree: 1 })),
});
const ids = (xs) => xs.map((x) => x.id).sort();
const baseNb = { nodes: [nb("S", 0, true), nb("A", 1), nb("B", 1)], edges: [ob("S", "r", "A"), ob("S", "r", "B")] };

test("G06 pages accumulate per owner; re-applying a page is idempotent; selections coexist", () => {
  let br = S.mergeExpansionPage([], "A", page("q1", 0, [["A", "p", "x1"], ["A", "p", "x2"]], "c1"));
  br = S.mergeExpansionPage(br, "A", page("q1", 2, [["A", "p", "x3"]]));
  br = S.mergeExpansionPage(br, "A", page("q2", 0, [["y1", "q", "A"]])); // another group selection
  const once = S.loadedObserved(baseNb, br);
  const again = S.loadedObserved(baseNb, S.mergeExpansionPage(br, "A", page("q1", 0, [["A", "p", "x1"], ["A", "p", "x2"]], "c1")));
  assert.deepEqual(ids(once.nodes), ["A", "B", "S", "x1", "x2", "x3", "y1"]);
  assert.equal(once.edges.length, 2 + 4);
  assert.deepEqual(ids(again.nodes), ids(once.nodes));
  assert.equal(again.edges.length, once.edges.length);
  assert.equal(br.length, 1);
  assert.equal(br[0].pages.length, 3);
});

test("G06 a page whose endpoint is already drawn adds the new observed edge", () => {
  const br = S.mergeExpansionPage([], "A", page("q", 0, [["A", "z", "B"]]));
  const g = S.loadedObserved(baseNb, br);
  assert.equal(g.nodes.length, 3);
  assert.ok(g.edges.some((e) => e.id === key("A", "z", "B")));
  assert.ok(g.edges.every((e) => g.nodes.some((n) => n.id === e.source) && g.nodes.some((n) => n.id === e.target)));
});

test("G06 accept limits a page to confirmed triples", () => {
  const pg = page("q", 0, [["A", "p", "x1"], ["A", "p", "x2"]]);
  const br = S.mergeExpansionPage([], "A", pg, new Set([key("A", "p", "x2")]));
  assert.deepEqual(ids(S.loadedObserved(baseNb, br).nodes), ["A", "B", "S", "x2"]);
});

test("G07 orphaned branches in a cycle do not keep each other alive", () => {
  let br = S.mergeExpansionPage([], "A", page("qa", 0, [["A", "p", "X"]]));
  br = S.mergeExpansionPage(br, "X", page("qx", 0, [["X", "p", "Y"]]));
  br = S.mergeExpansionPage(br, "Y", page("qy", 0, [["Y", "p", "X"]]));
  const r = S.collapseOwner(new Set(baseNb.nodes.map((n) => n.id)), br, "A", new Set());
  assert.deepEqual(r.branches, []);
});

test("G07 collapse keeps nodes another owner reaches, prunes orphan descendants, retains pins", () => {
  let br = S.mergeExpansionPage([], "A", page("qa", 0, [["A", "p", "X"], ["A", "p", "Y"]]));
  br = S.mergeExpansionPage(br, "B", page("qb", 0, [["B", "p", "X"]]));
  br = S.mergeExpansionPage(br, "Y", page("qy", 0, [["Y", "p", "Z"], ["Y", "p", "W"]]));
  const baseIds = new Set(baseNb.nodes.map((n) => n.id));
  const r = S.collapseOwner(baseIds, br, "A", new Set(["Z"]));
  assert.deepEqual(r.branches.map((b) => b.owner), ["B"]); // Y's branch is orphaned (Y came only from A)
  assert.deepEqual(r.removedOwners.sort(), ["A", "Y"]);
  const g = S.loadedObserved(baseNb, r.branches, r.retained);
  assert.ok(g.nodes.some((n) => n.id === "X")); // shared with B
  assert.ok(!g.nodes.some((n) => n.id === "Y") && !g.nodes.some((n) => n.id === "W"));
  assert.deepEqual(r.retained.map((n) => n.id), ["Z"]); // pinned: kept as an isolated node
  assert.ok(g.nodes.some((n) => n.id === "Z"));
});

test("G08/G09 observed selection: protected first, caps, hidden excluded, no dangling edge, honest accounting", () => {
  const nodes = [nb("S", 0, true), ...Array.from({ length: 12 }, (_, i) => nb(`n${i}`, 1)), nb("P", 2)];
  const edges = [...Array.from({ length: 12 }, (_, i) => ob("S", "r", `n${i}`)), ob("n11", "r", "P")];
  const sel = S.selectObserved({ nodes, edges }, { protectedIds: new Set(["P"]), hidden: new Set(["n0"]), cap: { nodes: 6, edges: 3 } });
  assert.equal(sel.nodes.length, 6);
  assert.deepEqual(sel.nodes.slice(0, 2).map((n) => n.id), ["S", "P"]); // seed and pin never evicted
  assert.ok(!sel.nodes.some((n) => n.id === "n0"));
  assert.equal(sel.hidden.nodes, 1);
  assert.ok(sel.edges.length <= 3);
  assert.ok(sel.edges.every((e) => sel.nodes.some((n) => n.id === e.source) && sel.nodes.some((n) => n.id === e.target)));
  assert.ok(sel.capped.edgesByEndpoint > 0); // edges whose endpoint was capped are counted, not lost
  assert.ok(sel.orphaned.includes("P")); // drawn without its edge: reported
});

test("G09 displayed scope equals the drawn observed nodes; candidate and evidence nodes are excluded", () => {
  const g = { ...base, overlay: [row("001", "x", "cand", "omniaPlus", null, 1)], selected: null, focus: { nodes: ["ev"], edges: [["01", "e", "ev"]] } };
  const obs = S.selectObserved({ nodes: g.nodes, edges: g.edges });
  const m = S.buildGraphModel({ ...g, observed: obs });
  assert.ok(m.nodes.some((n) => n.id === "cand") && m.nodes.some((n) => n.id === "ev"));
  assert.deepEqual(S.displayedScopeIds(obs), m.nodes.filter((n) => n.role === "observed").map((n) => n.id).sort());
  assert.ok(!S.displayedScopeIds(obs).includes("cand") && !S.displayedScopeIds(obs).includes("ev"));
});

test("G08 page plan: deterministic, bounded by room, already-shown triples not re-added", () => {
  const obs = S.selectObserved(baseNb);
  const pg = page("q", 0, [["S", "r", "A"], ["A", "p", "x1"], ["A", "p", "x2"], ["A", "p", "x3"]]);
  const plan = S.planPageAdd(obs, pg, null, { nodes: 5, edges: 10 });
  assert.equal(plan.alreadyShown, 1);
  assert.deepEqual(plan.addEdgeKeys, [key("A", "p", "x1"), key("A", "p", "x2")]);
  assert.deepEqual(plan.skippedEdgeKeys, [key("A", "p", "x3")]);
  assert.equal(plan.newNodes, 2);
});

test("G08 protected items that cannot fit are a reported conflict, never a partial path", () => {
  const sel = row("001", "x", "far", "omniaPlus", null, 1);
  const m = model({ ...base, selected: sel, focus: { nodes: ["e1", "e2"], edges: [["001", "a", "e1"], ["e1", "b", "e2"]] }, totalCap: { nodes: 4, edges: 10 } });
  assert.ok(m.conflict && m.conflict.kind === "protected-overflow");
  assert.ok(!m.nodes.some((n) => n.id === "e1" || n.id === "e2" || n.id === "far"));
  assert.ok(!m.edges.some((e) => e.evidence));
});

test("G11 hidden evidence node is shown temporarily, labelled, without changing the hidden list", () => {
  const hidden = new Set(["01"]);
  const m = model({ ...base, hidden, focus: { nodes: ["001", "01"], edges: [["001", "p", "01"]] } });
  const n = m.nodes.find((x) => x.id === "01");
  assert.ok(n && n.temporarilyShown);
  assert.ok(m.edges.find((e) => e.id === key("001", "p", "01")).evidence);
  assert.ok(hidden.has("01"));
});

test("an observed triple stays observed when an overlay refers to the same key", () => {
  const r = row("001", "p", "01", "both", 1, 1);
  const m = model({ ...base, overlay: [r] });
  const e = m.edges.find((x) => x.id === key("001", "p", "01"));
  assert.equal(e.kind, "observed");
  assert.ok(e.observed);
  assert.equal(m.edges.filter((x) => x.id === key("001", "p", "01")).length, 1);
});

test("exact union of chosen groups counts a self-loop once", () => {
  const groups = [
    { relation: "r1", direction: "out", total_triples: 3, self_loops: 1 },
    { relation: "r1", direction: "in", total_triples: 4, self_loops: 1 },
    { relation: "r2", direction: "in", total_triples: 2, self_loops: 0 },
  ];
  assert.equal(S.unionTriples(groups, new Set(["out|r1", "in|r1"])), 6);
  assert.equal(S.unionTriples(groups, new Set(["out|r1", "in|r2"])), 5);
});

test("layout: parent-anchored placement is bounded and collision-free at max size", () => {
  const nodes = [nb("S", 0, true), ...Array.from({ length: 199 }, (_, i) => nb(`n${String(i).padStart(3, "0")}`, 1))];
  const edges = nodes.slice(1).map((n) => ob("S", `r${n.id.charCodeAt(3) % 4}`, n.id));
  const m = model({ ...base, nodes, edges });
  const t0 = performance.now();
  const pos = S.placeNodes(m.nodes, m.edges, {});
  const ms = performance.now() - t0;
  assert.equal(m.nodes.length, 192); // observed layer cap (200 minus the protected reserve)
  assert.equal(Object.keys(pos).length, m.nodes.length);
  const pts = Object.values(pos);
  let overlaps = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.abs(pts[i].x - pts[j].x) < 178 && Math.abs(pts[i].y - pts[j].y) < 58) overlaps++;
  assert.equal(overlaps, 0);
  assert.ok(ms < 500, `placement took ${ms} ms`);
  const again = S.placeNodes(m.nodes, m.edges, pos);
  assert.deepEqual(again, {}); // nothing moves on a re-render
});

// ---------------------------------------------------------------- completion summary accounting (synthetic fixture, never demo data)
test("compareSets: A=6, B=10, shared 4 → OMNIA-only 2, OMNIA+-only 6, union 12; identities hold", () => {
  const A = ["a1", "a2", "s1", "s2", "s3", "s4"];
  const B = ["s1", "s2", "s3", "s4", "b1", "b2", "b3", "b4", "b5", "b6"];
  const c = S.compareSets(A, B);
  assert.deepEqual(c.sizes, { A: 6, B: 10, both: 4, omniaOnly: 2, plusOnly: 6, union: 12 });
  assert.equal(c.sizes.A, c.sizes.both + c.sizes.omniaOnly);
  assert.equal(c.sizes.B, c.sizes.both + c.sizes.plusOnly);
  assert.equal(c.sizes.union, c.sizes.both + c.sizes.omniaOnly + c.sizes.plusOnly);
  // duplicates in the input are canonical keys counted once
  assert.equal(S.compareSets([...A, "a1"], B).sizes.A, 6);
});

test("compareSets: a genuine zero stays 0 (not unavailable)", () => {
  const c = S.compareSets([], ["x"]);
  assert.deepEqual(c.sizes, { A: 0, B: 1, both: 0, omniaOnly: 0, plusOnly: 1, union: 1 });
  assert.equal(S.countText(c.sizes.A), "0");
  assert.equal(S.countText(null), "not available");
  assert.equal(S.countText(undefined), "not available");
});

const T = (h, r, t) => [h, r, t];
const obsKeys = new Set([key("o", "r", "o2")]);
const isObs = (k) => obsKeys.has(k);

test("sessionAdditions: two accepts + a correction to an absent triple → 3 unique additions; reject removes nothing", () => {
  const h = [
    { triple: T("a", "r", "b"), decision: "accept", corrected: null },
    { triple: T("c", "r", "d"), decision: "accept", corrected: null },
    { triple: T("e", "r", "f"), decision: "correct", corrected: T("e", "r2", "f") },
    { triple: T("g", "r", "h"), decision: "reject", corrected: null },
    { triple: T("i", "r", "j"), decision: "uncertain", corrected: null },
  ];
  const x = S.sessionAdditions(h, isObs);
  assert.equal(x.added.length, 3);
  assert.equal(x.viaAccept, 2);
  assert.equal(x.viaCorrection, 1);
  assert.equal(x.duplicatesMerged, 0);
  assert.equal(x.rejected, 1);
  assert.equal(x.uncertain, 1);
  assert.ok(!x.added.includes(key("e", "r", "f")), "the corrected original stays out");
});

test("sessionAdditions: a correction duplicating an accepted triple → 2 unique additions", () => {
  const h = [
    { triple: T("a", "r", "b"), decision: "accept", corrected: null },
    { triple: T("c", "r", "d"), decision: "accept", corrected: null },
    { triple: T("e", "r", "f"), decision: "correct", corrected: T("a", "r", "b") },
  ];
  const x = S.sessionAdditions(h, isObs);
  assert.equal(x.added.length, 2);
  assert.equal(x.duplicatesMerged, 1);
});

test("sessionAdditions: a correction to an observed triple adds nothing; a changed decision is not double counted", () => {
  const h = [
    { triple: T("a", "r", "b"), decision: "accept", corrected: null },
    { triple: T("a", "r", "b"), decision: "reject", corrected: null },
    { triple: T("e", "r", "f"), decision: "correct", corrected: T("o", "r", "o2") },
    { triple: T("c", "r", "d"), decision: "uncertain", corrected: null },
    { triple: T("c", "r", "d"), decision: "accept", corrected: null },
  ];
  const x = S.sessionAdditions(h, isObs);
  assert.deepEqual(x.added, [key("c", "r", "d")]);
  assert.equal(x.correctionsObserved, 1);
  assert.equal(x.rejected, 1);
  assert.equal(x.final.length, 3);
});

test("inScope: head / either / both policies and the relation filter (same predicate as the server)", () => {
  const E = new Set(["h"]);
  const none = new Set();
  assert.equal(S.inScope("head", E, none, ["h", "r", "x"]), true);
  assert.equal(S.inScope("head", E, none, ["x", "r", "h"]), false);
  assert.equal(S.inScope("either", E, none, ["x", "r", "h"]), true);
  assert.equal(S.inScope("both", E, none, ["h", "r", "x"]), false);
  assert.equal(S.inScope("both", new Set(["h", "x"]), none, ["h", "r", "x"]), true);
  assert.equal(S.inScope("head", E, new Set(["r2"]), ["h", "r", "x"]), false);
  assert.equal(S.inScope("head", E, new Set(["r"]), ["h", "r", "x"]), true);
});

test("diffHighlight: original vs refined marks only session additions; method view marks method-only proposals; a revealed row is always marked", () => {
  const ac = row("1", "acc", "01", "omniaPlus", null, 4);
  const sh = row("001", "sh", "1", "both", 1, 1);
  const om = row("01", "om", "1", "omnia", 2, null);
  const session = { overlay: { added: [{ triple: ["1", "acc", "01"], via: "accept" }], rejected: [], uncertain: [], corrections_already_observed: [], counts: {} } };
  const refined = model({ ...base, overlay: [ac, sh, om], session, mode: "refined" });
  const d1 = S.diffHighlight(refined, "original-vs-refined");
  assert.deepEqual([...d1.edges], [key("1", "acc", "01")]);
  const methods = model({ ...base, overlay: [ac, sh, om], session: null, mode: "candidates" });
  const d2 = S.diffHighlight(methods, "omnia-vs-plus");
  assert.ok(d2.edges.has(key("01", "om", "1")) && d2.edges.has(key("1", "acc", "01")));
  assert.ok(!d2.edges.has(key("001", "sh", "1")), "shared proposals are context");
  assert.ok(![...d2.edges].some((k) => methods.edges.find((e) => e.id === k)?.kind === "observed"));
  const revealed = model({ ...base, overlay: [sh], session: null, mode: "candidates", reveal: { h: "001", r: "sh", t: "1", kind: "both" } });
  assert.ok(S.diffHighlight(revealed, "omnia-vs-plus").edges.has(key("001", "sh", "1")));
});

test("reveal: a row beyond the drawn overlay is drawn with its endpoints; context nodes are not observed entities", () => {
  const m = model({ ...base, overlay: [], mode: "candidates", reveal: { h: "001", r: "far", t: "zz9", kind: "omniaPlus", labels: { head: null, relation: null, tail: "Far" } }, context: [{ id: "ctx1", label: "C" }] });
  const e = m.edges.find((x) => x.id === key("001", "far", "zz9"));
  assert.ok(e && e.selected && e.kind === "omniaPlus");
  assert.ok(m.nodes.find((n) => n.id === "zz9"));
  assert.equal(m.nodes.find((n) => n.id === "ctx1")?.role, "context");
  assert.ok(!m.nodes.find((n) => n.id === "zz9" && n.role === "observed"));
});

test("rankText: plain rank wording, no top-200 jargon", () => {
  assert.equal(S.rankText(row("a", "r", "b", "both", 7, null), "A0"), "#7");
  assert.equal(S.rankText(row("a", "r", "b", "both", 0, null), "A0"), "stored #1 (not top-ranked)");
  assert.equal(S.rankText(row("a", "r", "b", "both", 7, null), "V1"), "not stored");
});

const visOut = join(mkdtempSync(join(tmpdir(), "icde-vis-")), "visibility.mjs");
await build({ entryPoints: ["src/icde/visibility.ts"], bundle: true, format: "esm", platform: "node", outfile: visOut, logLevel: "silent" });
const V = await import(pathToFileURL(visOut).href);

// ------------------------------------------------------------------ workflow state machine (visibility.ts)
const F0 = {
  dataset: null, datasetReady: false, entityCount: 0, graphRead: "idle", graphHasValue: false,
  committed: false, scopeDirty: false, candidateRead: "idle", candidateTotal: null,
  selectedKey: null, selectedValid: false, detailRead: "idle", structural: "idle", semantic: "idle",
  stage: "generation", decisions: 0,
};
const DS = { ...F0, dataset: "WD-singer", datasetReady: true };
const OBS = { ...DS, entityCount: 1, graphRead: "ready", graphHasValue: true };
const CANDS = { ...OBS, committed: true, candidateRead: "ready", candidateTotal: 3 };
const SEL = { ...CANDS, selectedKey: "k", selectedValid: true, detailRead: "ready" };

test("workflow: a clean entry shows only the dataset selector", () => {
  const u = V.deriveUI(F0);
  assert.equal(u.phase, "no-dataset");
  for (const k of ["showStepper", "showEntitySearch", "showGraph", "showRegionControls", "showCandidateSection", "showCandidateList", "showStagePanel", "canNext"]) assert.equal(u[k], false, k);
  assert.deepEqual(u.reachable, { generation: false, structural: false, semantic: false, refinement: false });
});

test("workflow: dataset, then entity, then region, then candidates — nothing is auto-selected", () => {
  let u = V.deriveUI({ ...F0, dataset: "WD-singer" });
  assert.equal(u.phase, "dataset-loading");
  u = V.deriveUI(DS);
  assert.equal(u.phase, "dataset-ready");
  assert.equal(u.showStepper, true);
  assert.equal(u.showEntitySearch, true);
  assert.equal(u.showGraph, false);
  u = V.deriveUI({ ...DS, entityCount: 1, graphRead: "loading" });
  assert.equal(u.phase, "graph-loading");
  assert.equal(u.showGraph, false);
  u = V.deriveUI(OBS);
  assert.equal(u.phase, "observed-ready");
  assert.equal(u.showGraph, true);
  assert.equal(u.showRegionControls, true);
  assert.equal(u.showCandidateSection, false);
  assert.equal(u.reachable.structural, false);
  u = V.deriveUI({ ...OBS, committed: true, candidateRead: "loading" });
  assert.equal(u.phase, "candidates-loading");
  assert.equal(u.showCandidateList, false);
  u = V.deriveUI(CANDS);
  assert.equal(u.phase, "candidates-ready");
  assert.equal(u.showCandidateList, true);
  assert.equal(u.selected, false);
  assert.equal(u.showStagePanel, false, "no inspector before an explicit selection");
  assert.equal(u.canNext, false);
});

test("workflow: an empty or failed retrieval is not a scientific zero and offers no review", () => {
  const empty = V.deriveUI({ ...CANDS, candidateTotal: 0 });
  assert.equal(empty.phase, "candidates-empty");
  assert.equal(empty.showCandidateSection, true);
  assert.equal(empty.hasCandidates, false);
  assert.equal(empty.reachable.refinement, false);
  assert.equal(V.deriveUI({ ...CANDS, candidateRead: "error" }).phase, "candidates-error");
  assert.equal(V.deriveUI({ ...DS, entityCount: 1, graphRead: "error" }).phase, "graph-error");
});

test("workflow: a reload of the graph keeps the previous graph mounted", () => {
  const u = V.deriveUI({ ...OBS, graphRead: "loading", graphHasValue: true });
  assert.equal(u.showGraph, true);
});

test("workflow: selection opens the inspector; the next stage needs the evidence read", () => {
  let u = V.deriveUI({ ...SEL, detailRead: "loading" });
  assert.equal(u.phase, "candidate-selected");
  assert.equal(u.showGenerationInspector, true);
  assert.equal(u.reachable.structural, false);
  assert.equal(u.canNext, false);
  u = V.deriveUI(SEL);
  assert.equal(u.reachable.structural, true);
  assert.equal(u.reachable.semantic, false);
  assert.equal(u.canNext, true);
  assert.equal(u.status.generation, "current");
});

test("workflow: a stale or out-of-region selection is not a selection", () => {
  const stale = V.deriveUI({ ...SEL, selectedValid: false });
  assert.equal(stale.selected, false);
  assert.equal(stale.showStagePanel, false);
  assert.equal(stale.reachable.structural, false);
  const dirty = V.deriveUI({ ...SEL, scopeDirty: true });
  assert.equal(dirty.phase, "observed-ready");
  assert.equal(dirty.hasCandidates, false);
  assert.equal(dirty.selected, false);
  assert.equal(dirty.showCandidateList, false);
  assert.equal(dirty.showCandidateSection, false, "a changed region hides the previous region's candidates");
});

test("workflow: visiting a stage does not complete it; unavailable must be skipped explicitly", () => {
  let u = V.deriveUI({ ...SEL, stage: "structural" });
  assert.equal(u.phase, "structural-ready");
  assert.equal(u.status.generation, "completed");
  assert.equal(u.status.structural, "current");
  assert.equal(u.reachable.semantic, false);
  u = V.deriveUI({ ...SEL, stage: "structural", structural: "unavailable" });
  assert.equal(u.phase, "structural-resolved");
  assert.equal(u.reachable.semantic, false, "no record is not a pass");
  assert.equal(u.canNext, false);
  u = V.deriveUI({ ...SEL, stage: "structural", structural: "skipped" });
  assert.equal(u.reachable.semantic, true);
  u = V.deriveUI({ ...SEL, stage: "semantic", structural: "skipped" });
  assert.equal(u.status.structural, "skipped");
  u = V.deriveUI({ ...SEL, stage: "semantic", structural: "available", semantic: "available" });
  assert.equal(u.status.structural, "completed");
  assert.equal(u.reachable.refinement, true);
  assert.equal(u.status.refinement, "upcoming");
});

test("workflow: the semantic stage follows the same rules as the structural one", () => {
  let u = V.deriveUI({ ...SEL, stage: "semantic", structural: "available" });
  assert.equal(u.phase, "semantic-ready");
  assert.equal(u.showSemantic, true);
  assert.equal(u.status.semantic, "current");
  assert.equal(u.reachable.refinement, false, "visiting the stage does not complete it");
  u = V.deriveUI({ ...SEL, stage: "semantic", structural: "available", semantic: "unavailable" });
  assert.equal(u.phase, "semantic-resolved");
  assert.equal(u.reachable.refinement, false, "no record is not a pass");
  assert.equal(u.canNext, false);
  u = V.deriveUI({ ...SEL, stage: "semantic", structural: "available", semantic: "skipped" });
  assert.equal(u.phase, "semantic-resolved");
  assert.equal(u.reachable.refinement, true);
  assert.equal(u.canNext, true);
  assert.equal(V.deriveUI({ ...SEL, stage: "refinement", structural: "available", semantic: "skipped" }).status.semantic, "skipped");
});

test("workflow: an entity without any relationship is an empty graph, not a loading one", () => {
  const u = V.deriveUI({ ...DS, entityCount: 1, graphRead: "empty" });
  assert.equal(u.phase, "graph-empty");
  assert.equal(u.showGraph, false);
  assert.equal(u.showRegionControls, false);
  assert.equal(u.showCandidateSection, false);
});

test("workflow: review state and the summary action follow confirmed decisions only", () => {
  const ready = V.deriveUI({ ...SEL, stage: "refinement", structural: "available", semantic: "available" });
  assert.equal(ready.phase, "review-ready");
  assert.equal(ready.showReview, true);
  assert.equal(ready.showSummaryAction, false);
  const done = V.deriveUI({ ...SEL, stage: "refinement", structural: "available", semantic: "available", decisions: 1 });
  assert.equal(done.phase, "review-resolved");
  assert.equal(done.showSummaryAction, true);
  assert.equal(V.deriveUI({ ...SEL, stage: "generation", decisions: 1 }).status.refinement, "completed");
});

test("workflow: canNavigate allows earlier stages and reachable later ones only", () => {
  const u = V.deriveUI({ ...SEL, stage: "structural" });
  assert.equal(V.canNavigate(u, "structural", "generation"), true);
  assert.equal(V.canNavigate(u, "structural", "structural"), false);
  assert.equal(V.canNavigate(u, "structural", "semantic"), false);
  assert.equal(V.canNavigate(u, "structural", "refinement"), false);
});

test("structuralView: shows the recorded numbers and never infers a filtering decision", () => {
  const v = V.structuralView({ state: "recorded", transe_l2: 6.0, threshold: 5.34, distance_below_threshold: false, keep_decision_recorded: false });
  assert.equal(v.kind, "available");
  assert.equal(v.distance, 6.0);
  assert.equal(v.threshold, 5.34);
  assert.equal(v.decisionRecorded, false);
  assert.equal(V.structuralView({ state: "recorded", transe_l2: Number.NaN }).kind, "unavailable");
  assert.equal(V.structuralView({ state: "not_recorded", reason: "no score" }).kind, "unavailable");
  assert.equal(V.structuralView(null).kind, "unavailable");
  assert.equal(V.structuralView({ state: "recorded", transe_l2: 4.36, threshold: null }).threshold, null);
});

test("semanticView and shortQuote: the recorded verdict and a verbatim excerpt only", () => {
  const v = V.semanticView({ state: "recorded", verdict: "plausible", raw: "  Yes.   The   relation holds.  " });
  assert.equal(v.kind, "available");
  assert.equal(v.verdict, "plausible");
  assert.equal(v.answer, "Yes. The relation holds.");
  const f = V.semanticView({ state: "failed", verdict: null, raw: "timeout" });
  assert.equal(f.kind, "available");
  assert.equal(f.failed, true);
  assert.equal(f.answer, null);
  assert.equal(V.semanticView({ state: "not_recorded" }).kind, "unavailable");
  const long = "word ".repeat(80).trim();
  const q = V.shortQuote(long, 50);
  assert.ok(q.endsWith("…"));
  assert.ok(long.startsWith(q.slice(0, -1).trim()));
  assert.equal(V.shortQuote("   "), null);
});

test("promptIdentifierNote: a prompt that wrote other identifiers is disclosed, never hidden or guessed", () => {
  // WN18RR: the run's prompt lost the leading zeros of the synset ids
  const w = V.semanticView({ state: "recorded", verdict: "plausible", raw: "Score: 1", identifier_mismatch: true, prompt_triple: ["7940552", "_synset_domain_topic_of", "6037666"] });
  assert.equal(w.mismatch, true);
  assert.deepEqual(w.prompt, ["7940552", "_synset_domain_topic_of", "6037666"]);
  assert.equal(V.promptIdentifierNote(["07940552", "_synset_domain_topic_of", "06037666"], w.prompt), "The recorded prompt wrote 7940552 and 6037666 without the leading zeros.");
  assert.equal(V.promptIdentifierNote(["07940552", "r", "6037666"], ["7940552", "r", "6037666"]), "The recorded prompt wrote 7940552 without the leading zeros.");
  assert.equal(V.promptIdentifierNote(["Q1", "P2", "Q3"], ["Q1", "P2", "Q9"]), "The recorded prompt wrote this triple as (Q1, P2, Q9).");
  assert.equal(V.promptIdentifierNote(["a", "r", "b"], ["a", "r", "b"]), null);
  assert.equal(V.promptIdentifierNote(["a", "r", "b"], null), null);
  assert.equal(V.semanticView({ state: "recorded", verdict: "plausible", raw: "x" }).prompt, null);
});

test("graph model: a uniform candidate layer draws every proposal as one candidate style", () => {
  const a = row("001", "u1", "1", "both", 1, 1);
  const b = row("01", "u2", "1", "omnia", 2, null);
  const m = model({ ...base, overlay: [a, b], session: null, mode: "candidates", uniform: true });
  const kinds = m.edges.filter((e) => e.candidateKey).map((e) => e.kind);
  assert.deepEqual([...new Set(kinds)], ["candidate"]);
  const methods = model({ ...base, overlay: [a, b], session: null, mode: "candidates" });
  assert.ok(methods.edges.some((e) => e.kind === "both"));
});

test("graph model: rejected and uncertain triples are drawn in review only on request", () => {
  const session = { overlay: { added: [], rejected: [{ triple: ["001", "p2", "1"], via: "reject" }], uncertain: [{ triple: ["01", "p3", "1"], via: "uncertain" }], corrections_already_observed: [], counts: {} } };
  const hiddenByDefault = model({ ...base, overlay: [], session, mode: "review", showDiscarded: false });
  assert.ok(!hiddenByDefault.edges.some((e) => e.kind === "rejected" || e.kind === "uncertain"));
  const shown = model({ ...base, overlay: [], session, mode: "review", showDiscarded: true });
  assert.equal(shown.edges.find((e) => e.id === key("001", "p2", "1"))?.kind, "rejected");
  assert.equal(shown.edges.find((e) => e.id === key("01", "p3", "1"))?.kind, "uncertain");
});

test("graph model: the stage annotation is attached to the selected candidate only", () => {
  const a = row("001", "u1", "1", "omniaPlus", null, 1);
  const b = row("01", "u2", "1", "omniaPlus", null, 2);
  const m = model({ ...base, overlay: [a, b], selected: a, session: null, mode: "candidates", uniform: true, annotation: "TransE distance 4.36 · threshold 5.84" });
  assert.equal(m.edges.find((e) => e.id === a.key)?.note, "TransE distance 4.36 · threshold 5.84");
  assert.equal(m.edges.find((e) => e.id === b.key)?.note, null);
});
