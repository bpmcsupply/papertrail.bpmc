const ROOT = require("path").resolve(__dirname, "..");
const ts = require("typescript"), fs = require("fs"), assert = require("assert");
const cache = {};
function load(p) { if (cache[p]) return cache[p]; const o = ts.transpileModule(fs.readFileSync(p, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText; const m = { exports: {} }; cache[p] = m.exports;
  const req = (x) => {
    if (x === "@/lib/settings") return { formatDateTimeExact: (v) => "T:" + v };
    if (x === "@/lib/validations/common") return { sanitizeSearch: (q) => (q ?? "").replace(/[,()%*\\:"'`;]/g, " ").trim().slice(0, 80), parsePage: (v) => Math.max(1, parseInt(v ?? "1", 10) || 1) };
    if (x.startsWith("@/")) { const b = ROOT + "/" + x.slice(2); return load(fs.existsSync(b + ".ts") ? b + ".ts" : b + "/index.ts"); }
    if (x.startsWith("./")) return load(p.replace(/[^/]+$/, "") + x.slice(2) + ".ts");
    return require(x); };
  new Function("module", "exports", "require", o)(m, m.exports, req); cache[p] = m.exports; return m.exports; }
const L = load(ROOT + "/lib/dashboard/load.ts"), M = load(ROOT + "/lib/dashboard/monitor.ts");
let n = 0; const t = async (a, f) => { await f(); n++; console.log("ok", a); };

function fake(tables) { const calls = []; return { calls, from(name) {
  const st = { f: [], head: false, rng: null, lim: null, ord: [] };
  const q = {
    select(c, o) { st.head = !!o?.head; st.count = !!o?.count; calls.push(["select", name, c]); return q; },
    in(c, v) { st.f.push((r) => v.includes(r[c])); return q; }, eq(c, v) { st.f.push((r) => r[c] === v); return q; }, neq(c, v) { st.f.push((r) => r[c] !== v); return q; },
    gt(c, v) { st.f.push((r) => r[c] > v); return q; }, gte(c, v) { st.f.push((r) => r[c] !== null && String(r[c]) >= v); return q; }, lte(c, v) { st.f.push((r) => r[c] !== null && r[c] !== undefined && String(r[c]) <= v); return q; },
    or(s) { const ps = s.split(",").map((p) => { const m = /^(\w+)\.(eq|gt|ilike)\.(.*)$/.exec(p); return (r) => m[2] === "eq" ? String(r[m[1]]) === m[3] : m[2] === "gt" ? r[m[1]] > Number(m[3]) : String(r[m[1]]).toLowerCase().includes(m[3].replaceAll("%", "").toLowerCase()); }); st.f.push((r) => ps.some((x) => x(r))); return q; },
    order(c, o) { st.ord.push([c, o?.ascending !== false]); return q; }, limit(k) { st.lim = k; return q; }, range(a, b) { st.rng = [a, b]; return q; },
    then(res, rej) { let rows = (tables[name] || []).filter((r) => st.f.every((x) => x(r)));
      const total = rows.length; for (const [c, asc] of [...st.ord].reverse()) rows = [...rows].sort((a, b) => (a[c] == null) - (b[c] == null) || (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      if (st.rng) rows = rows.slice(st.rng[0], st.rng[1] + 1); if (st.lim != null) rows = rows.slice(0, st.lim);
      return Promise.resolve(st.head ? { count: total, error: null } : { data: rows, count: total, error: null }).then(res, rej); } };
  return q; } }; }

const TODAY = "2026-12-11";
const d = (i, o) => ({ id: "d" + i, tracking_number: "T-" + String(i).padStart(3, "0"), title: "Paper " + i, status: "Forwarded", priority: "Normal", is_active: true, awaiting: true, category_key: "newly_received", category_label: "Newly Received", category_color: "#16a34a",
  outstanding_days: 1, total_age: 1, open_issues: 0, next_follow_up: null, province_office: "PHO", originating_department_id: "A", date_received: "2026-12-01T01:00:00Z", date_forwarded: "2026-12-10", last_action: "Forwarded", last_action_at: "2026-12-10T01:00:00Z", ...o });
const rows = [d(1, { status: "Registered", awaiting: false, date_forwarded: null, category_key: null }), d(2), d(3, { category_key: "approaching_delay", outstanding_days: 4 }),
  ...Array.from({ length: 7 }, (_, i) => d(10 + i, { category_key: "overdue", outstanding_days: 9 + i, status: "Under Review", originating_department_id: "B" })),
  d(20, { category_key: "critical", outstanding_days: 30, open_issues: 1, next_follow_up: "2026-12-01" }), d(21, { status: "Returned", awaiting: false, category_key: null, date_returned: "2026-12-08" }),
  d(22, { status: "DONE", awaiting: false, category_key: null }), d(23, { status: "Completed", awaiting: false, is_active: false, category_key: null })];
const tables = { document_aging_v: rows, departments: [{ id: "A", name: "Records" }, { id: "B", name: "Finance" }],
  document_transactions: [{ id: "x1", document_id: "d2", action: "forwarded", to_status: "Forwarded", performed_by_name: "Ana Cruz", created_at: "2026-12-10T01:00:00Z" }, { id: "x2", document_id: "hidden", action: "marked_done", to_status: "DONE", performed_by_name: "Ben", created_at: "2026-12-09T01:00:00Z" }, { id: "x3", document_id: "d22", action: "marked_done", to_status: "DONE", performed_by_name: null, created_at: "2026-12-08T01:00:00Z" }],
  documents: rows.map((r) => ({ id: r.id, tracking_number: r.tracking_number })) };

(async () => {
  const data = await L.loadDashboard(fake(tables), "Asia/Taipei", TODAY);
  await t("no errors on a healthy database", () => assert.deepEqual(data.errors, []));
  await t("card counts come from the data", () => { const c = data.counts; assert.equal(c.total, 14); assert.equal(c.pending, 4); assert.equal(c.progress, 7); assert.equal(c.done, 2); assert.equal(c.overdue, 8); assert.equal(c.approaching, 1); assert.equal(c.followup, 1); assert.equal(c.issues, 2); });
  await t("attention lists: at most 5 rows, worst first, with the full count", () => { const o = data.attention.overdue; assert.equal(o.rows.length, 5); assert.equal(o.count, 8); assert.equal(o.rows[0].tracking_number, "T-020"); assert(o.rows[0].outstanding_days >= o.rows[1].outstanding_days); });
  await t("follow-up and issues lists", () => { assert.equal(data.attention.followup.rows[0].tracking_number, "T-020"); assert.equal(data.attention.issues.count, 2); });
  await t("charts are built from rows, not samples", () => { assert.equal(data.slices.reduce((s, x) => s + x.value, 0), 14); assert.equal(data.forwarded.at(-1).label, "2026-12"); assert.equal(data.forwarded.at(-1).value, 13); assert.equal(data.vs.length, 6); assert.deepEqual(data.departments, [{ label: "Finance", value: 7 }, { label: "Records", value: 7 }]); });
  await t("activity: labels, who, and papers the user cannot see are dropped", () => { assert.equal(data.activity.length, 2); assert.equal(data.activity[0].by, "Ana Cruz"); assert.equal(data.activity[0].tracking_number, "T-002"); assert.equal(data.activity[1].by, "—"); assert(!data.activity.some((a) => a.document_id === "hidden")); });
  await t("a failing query is reported, not hidden, and the rest still loads", async () => {
    const t2 = { ...tables }; const f = fake(t2); const orig = f.from; f.from = (name) => { const q = orig(name); if (name === "departments") q.then = (res) => Promise.resolve({ data: null, error: { code: "42501", message: "permission denied" } }).then(res); return q; };
    const bad = await L.loadDashboard(f, "UTC", TODAY); assert(bad.errors.some((e) => e.includes("permission denied"))); assert.equal(bad.counts.total, 14);
  });
  await t("empty database gives zeros and empty lists", async () => { const e = await L.loadDashboard(fake({ document_aging_v: [], departments: [], document_transactions: [], documents: [] }), "UTC", TODAY); assert.equal(e.counts.total, 0); assert.equal(e.slices.length, 0); assert.equal(e.activity.length, 0); assert.deepEqual(e.errors, []); });
  const mon = (sp) => L.loadMonitor(fake(tables), M.parseMonitor(sp), "UTC", TODAY);
  await t("monitor: pagination of 10 and total", async () => { const a = await mon({}); assert.equal(a.rows.length, 10); assert.equal(a.total, 14); const b = await mon({ page: "2" }); assert.equal(b.rows.length, 4); });
  await t("monitor: search by tracking number and by title, case-insensitive", async () => { assert.equal((await mon({ q: "t-020" })).rows[0].id, "d20"); assert.equal((await mon({ q: "paper 3" })).total, 1); });
  await t("monitor: department, status, forwarded date range", async () => { assert.equal((await mon({ dept: "123e4567-e89b-12d3-a456-426614174000" })).total, 0); assert.equal((await mon({ status: "DONE" })).total, 1); assert.equal((await mon({ from: "2026-12-11" })).total, 0); assert.equal((await mon({ from: "2026-12-10", to: "2026-12-10" })).total, 13); });
  await t("monitor: a card's link and its list agree", async () => { for (const g of ["pending", "progress", "done", "issues", "overdue", "approaching", "followup"]) assert.equal((await mon({ group: g })).total, data.counts[g], g); });
  await t("monitor: sorting by age puts the oldest first; descending default for dates", async () => { const a = await mon({ sort: "age", dir: "desc" }); assert.equal(a.rows[0].id, "d20"); const b = await mon({ sort: "tracking" }); assert.equal(b.rows[0].tracking_number, "T-001"); });
  await t("monitor: a database error comes back as a message, not a crash", async () => { const f = fake(tables); const o = f.from; f.from = (nm) => { const q = o(nm); q.then = (r) => Promise.resolve({ data: null, count: null, error: { code: "42P01", message: "relation missing" } }).then(r); return q; }; const r = await L.loadMonitor(f, M.parseMonitor({}), "UTC", TODAY); assert.equal(r.error, "relation missing"); assert.equal(r.rows.length, 0); });
  console.log(n + " passed");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
