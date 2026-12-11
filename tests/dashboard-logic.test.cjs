const ROOT = require("path").resolve(__dirname, "..");
const ts = require("typescript"), fs = require("fs"), assert = require("assert");
const cache = {};
function load(p) { if (cache[p]) return cache[p]; const o = ts.transpileModule(fs.readFileSync(p, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText; const m = { exports: {} }; cache[p] = m.exports;
  const req = (x) => { if (x.startsWith("@/")) return load(ROOT + "/" + x.slice(2) + ".ts"); if (x.startsWith("./")) return load(ROOT + "/lib/dashboard/" + x.slice(2) + ".ts"); return require(x); };
  new Function("module", "exports", "require", o)(m, m.exports, req); cache[p] = m.exports; return m.exports; }
const G = load(ROOT + "/lib/dashboard/groups.ts"), D = load(ROOT + "/lib/dashboard/chart-data.ts");

let n = 0; const t = (a, f) => { f(); n++; console.log("ok", a); };
const TODAY = "2026-12-11";
const row = (o) => ({ status: "Forwarded", is_active: true, awaiting: true, category_key: "newly_received", open_issues: 0, next_follow_up: null, ...o });
// recording fake that also EVALUATES the filter so the database rule can be compared with the row rule
function fake(rows) { const f = []; const q = {
  in(c, v) { f.push((r) => v.includes(r[c])); return q; }, eq(c, v) { f.push((r) => r[c] === v); return q; }, neq(c, v) { f.push((r) => r[c] !== v); return q; },
  gt(c, v) { f.push((r) => r[c] > v); return q; }, lte(c, v) { f.push((r) => r[c] !== null && r[c] <= v); return q; },
  or(s) { const parts = s.split(",").map((p) => { const [c, op, val] = p.split("."); return (r) => op === "eq" ? String(r[c]) === val : op === "gt" ? r[c] > Number(val) : false; }); f.push((r) => parts.some((p) => p(r))); return q; },
  run() { return rows.filter((r) => f.every((x) => x(r))); } }; return q; }
const SAMPLE = [
  row({ status: "Registered", awaiting: false }), row({ status: "Received", awaiting: false }), row({}), row({ status: "Pending", category_key: "approaching_delay" }),
  row({ status: "Under Review", category_key: "delayed" }), row({ status: "Under Review", category_key: "overdue" }), row({ category_key: "critical", open_issues: 2, next_follow_up: "2026-12-01" }),
  row({ status: "Returned", awaiting: false, category_key: null }), row({ status: "DONE", awaiting: false, category_key: null, open_issues: 1, next_follow_up: "2026-12-01" }),
  row({ status: "Completed", awaiting: false, is_active: false, category_key: null }), row({ status: "Archived", awaiting: false, is_active: false, category_key: null }),
  row({ status: "Forwarded", open_issues: 1, next_follow_up: "2027-01-01" }),
];
for (const g of G.GROUPS) t(`group "${g}": database filter and row rule select exactly the same rows`, () => {
  const viaDb = fake(SAMPLE); G.applyGroup(viaDb, g, TODAY);
  const a = viaDb.run(), b = SAMPLE.filter((r) => G.inGroup(r, g, TODAY));
  assert.deepEqual(a, b, g); assert(b.length > 0, "sample must exercise " + g);
});
t("expected counts on the sample", () => {
  const c = (g) => SAMPLE.filter((r) => G.inGroup(r, g, TODAY)).length;
  assert.equal(c("pending"), 6); assert.equal(c("progress"), 2); assert.equal(c("done"), 2); assert.equal(c("overdue"), 2);
  assert.equal(c("approaching"), 2); assert.equal(c("followup"), 1); // the DONE paper with an old open issue is not a follow-up
});
t("issues excludes DONE even when an issue is open; includes Returned and open problems", () => {
  const ids = SAMPLE.filter((r) => G.inGroup(r, "issues", TODAY));
  assert(!ids.some((r) => r.status === "DONE")); assert(ids.some((r) => r.status === "Returned")); assert.equal(ids.length, 3);
});
t("parseGroup rejects junk", () => { assert.equal(G.parseGroup("overdue"), "overdue"); assert.equal(G.parseGroup("x;drop"), ""); assert.equal(G.parseGroup(undefined), ""); });
t("every group has a label and hint", () => { for (const g of G.GROUPS) assert(G.GROUP_INFO[g].label && G.GROUP_INFO[g].hint); });
t("statusSlices merges labels, sorts, drops zeros", () => {
  const s = D.statusSlices([{ status: "Registered" }, { status: "Received" }, { status: "DONE" }, { status: "DONE" }, { status: "DONE" }]);
  assert.deepEqual(s, [{ label: "DONE", value: 3 }, { label: "Recorded — not yet forwarded", value: 2 }]);
});
t("lastMonths crosses a year", () => { const m = D.lastMonths("2026-02-10", 4); assert.deepEqual(m, ["2025-11", "2025-12", "2026-01", "2026-02"]); });
t("forwardedPerMonth counts only the window", () => {
  const months = D.lastMonths("2026-12-11", 3);
  const r = D.forwardedPerMonth([{ date_forwarded: "2026-12-02" }, { date_forwarded: "2026-12-30" }, { date_forwarded: "2026-10-05" }, { date_forwarded: "2025-01-01" }, { date_forwarded: null }], months);
  assert.deepEqual(r.map((x) => x.value), [1, 0, 2]);
});
t("pendingVsCompleted by month received, org timezone", () => {
  const months = ["2026-11", "2026-12"];
  const r = D.pendingVsCompleted([
    { status: "Forwarded", date_received: "2026-11-30T17:00:00Z" }, // 1 Dec in Taipei
    { status: "Under Review", date_received: "2026-12-05T00:00:00Z" }, { status: "DONE", date_received: "2026-12-06T00:00:00Z" },
    { status: "Completed", date_received: "2026-11-02T00:00:00Z" }, { status: "Archived", date_received: "2026-12-06T00:00:00Z" }], months, "Asia/Taipei");
  assert.deepEqual(r, [{ period: "2026-11", pending: 0, completed: 1 }, { period: "2026-12", pending: 2, completed: 1 }]);
});
t("byDepartment names, unknowns, and Other roll-up", () => {
  const names = new Map([["a", "Records"], ["b", "Finance"]]);
  const rows = [..."aaab"].map((d) => ({ originating_department_id: d })).concat([{ originating_department_id: null }, { originating_department_id: "zzz" }]);
  const s = D.byDepartment(rows, names);
  assert.deepEqual(s[0], { label: "Records", value: 3 }); assert(s.some((x) => x.label === "No department")); assert(s.some((x) => x.label === "(not visible)"));
  const many = Array.from({ length: 12 }, (_, i) => ({ originating_department_id: "d" + i }));
  const m = D.byDepartment(many, new Map(many.map((r, i) => ["d" + i, "D" + i])), 8);
  assert.equal(m.length, 9); assert.deepEqual(m[8], { label: "Other departments", value: 4 });
});
// ---- monitoring table parameters ----
const stub = (x) => x;
cache[ROOT + "/lib/validations/common.ts"] = { sanitizeSearch: (q) => (q ?? "").replace(/[,()%*\\:"'`;]/g, " ").trim().slice(0, 80), parsePage: (v) => { const k = Number.parseInt(v ?? "1", 10); return Number.isFinite(k) && k > 0 ? Math.min(k, 10000) : 1; } };
const M = load(ROOT + "/lib/dashboard/monitor.ts");
t("monitor params: defaults", () => { const p = M.parseMonitor({}); assert.deepEqual(p, { q: "", dept: "", status: "", from: "", to: "", group: "", sort: "updated", dir: "desc", page: 1 }); });
t("monitor params: junk is dropped", () => { const p = M.parseMonitor({ q: "a,b)(%x", dept: "1 or 1=1", status: "Hacked", from: "yesterday", group: "all", sort: "password", dir: "sideways", page: "-4" }); assert.equal(p.q.replace(/ +/g, " "), "a b x"); assert.equal(p.dept, ""); assert.equal(p.status, ""); assert.equal(p.from, ""); assert.equal(p.group, ""); assert.equal(p.sort, "updated"); assert.equal(p.page, 1); });
t("monitor params: valid values kept; text sorts default ascending", () => { const p = M.parseMonitor({ status: "DONE", dept: "123e4567-e89b-12d3-a456-426614174000", from: "2026-01-01", group: "overdue", sort: "title", page: "3" }); assert.equal(p.status, "DONE"); assert.equal(p.group, "overdue"); assert.equal(p.dir, "asc"); assert.equal(p.page, 3); });
t("monitorQuery keeps filters, resets nothing it should not, omits defaults", () => { const p = M.parseMonitor({ group: "overdue", status: "Forwarded" }); assert.equal(M.monitorQuery(p), "status=Forwarded&group=overdue"); assert.equal(M.monitorQuery(p, { page: 2 }), "status=Forwarded&group=overdue&page=2"); assert.equal(M.monitorQuery(p, { sort: "age", dir: "asc" }), "status=Forwarded&group=overdue&sort=age&dir=asc"); });
console.log(n + " passed");
