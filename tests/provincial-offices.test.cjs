// The dropdown is a convenience; this rule is the real control (the browser can be bypassed).
const assert = require("assert"), fs = require("fs"), ts = require("typescript");
const src = fs.readFileSync(require("path").join(__dirname, "..", "lib/documents/offices.ts"), "utf8");
const m = { exports: {} };
new Function("module", "exports", ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(m, m.exports);
const { resolveOffice, withCurrent, loadOfficeNames } = m.exports;
let n = 0; const t = async (name, f) => { await f(); n++; console.log("ok", name); };

// minimal stand-in for the Supabase query builder: from().select().eq("is_active",true).ilike("name",x).limit()/order()
function fake(rows, fail = false) {
  return { from: () => { const st = { active: false, like: null };
    const q = { select: () => q, eq: (c, v) => { if (c === "is_active") st.active = v; return q; }, order: () => q,
      ilike: (c, v) => { st.like = v.replace(/\\(.)/g, "$1").toLowerCase(); return q; },
      limit: () => Promise.resolve(fail ? { data: null, error: { code: "X", message: "boom" } } : { data: rows.filter((r) => (!st.active || r.is_active) && (st.like === null || r.name.toLowerCase() === st.like)).map((r) => ({ name: r.name })), error: null }) };
    return q; } };
}
const rows = [{ name: "Provincial Health Office", is_active: true }, { name: "Old Office", is_active: false }, { name: "Budget & Finance 50%_Dept", is_active: true }];

(async () => {
  await t("an active department is accepted and returned with the list's own spelling", async () => {
    assert.deepStrictEqual(await resolveOffice(fake(rows), "  provincial HEALTH office "), { ok: true, name: "Provincial Health Office" });
  });
  await t("free text that is not in the list is refused", async () => { assert.strictEqual((await resolveOffice(fake(rows), "Some Random Office")).ok, false); });
  await t("an inactive department is refused for new use", async () => { assert.strictEqual((await resolveOffice(fake(rows), "Old Office")).ok, false); });
  await t("...but a paper that already has that office may keep it (so editing other fields works)", async () => {
    assert.deepStrictEqual(await resolveOffice(fake(rows), "old office", "Old Office"), { ok: true, name: "Old Office" });
  });
  await t("blank is refused", async () => { assert.strictEqual((await resolveOffice(fake(rows), "   ")).ok, false); });
  await t("LIKE wildcards in the input are not wildcards (no partial or pattern matches)", async () => {
    assert.strictEqual((await resolveOffice(fake(rows), "%")).ok, false); assert.strictEqual((await resolveOffice(fake(rows), "Provincial%")).ok, false); assert.strictEqual((await resolveOffice(fake(rows), "_")).ok, false);
    assert.strictEqual((await resolveOffice(fake(rows), "Budget & Finance 50%_Dept")).ok, true);
  });
  await t("a lookup failure is reported as an error, not as 'allowed'", async () => { const r = await resolveOffice(fake(rows, true), "Provincial Health Office"); assert.strictEqual(r.ok, false); });
  await t("withCurrent keeps a legacy value as the first option and never duplicates", async () => {
    assert.deepStrictEqual(withCurrent(["A", "B"], "Legacy"), ["Legacy", "A", "B"]); assert.deepStrictEqual(withCurrent(["A", "B"], " a "), ["A", "B"]);
    assert.deepStrictEqual(withCurrent(["A"], null), ["A"]); assert.deepStrictEqual(withCurrent(["A"], ""), ["A"]);
  });
  await t("loadOfficeNames returns only active names", async () => { assert.deepStrictEqual(await loadOfficeNames(fake(rows)), ["Provincial Health Office", "Budget & Finance 50%_Dept"]); });
  await t("migration 13 is additive, secured and numbered after 12", async () => {
    const dir = require("path").join(__dirname, "..", "supabase", "migrations"); const all = fs.readdirSync(dir).sort(); const f = "20261201001300_provincial_departments.sql";
    assert.strictEqual(all[all.indexOf(f) - 1], "20261201001200_grant_service_role.sql"); const sql = fs.readFileSync(require("path").join(dir, f), "utf8").toLowerCase();
    assert(sql.includes("enable row level security")); assert(sql.includes("grant execute on function public.admin_save_provincial_department")); assert(!/\bdrop\s+(table|column|policy|function)\b/.test(sql)); assert(!/\bdelete\s+from\b/.test(sql)); assert(!/\btruncate\b/.test(sql));
    assert(sql.includes("revoke all on function public.admin_save_provincial_department"));
  });
  console.log(n + " tests");
})().catch((e) => { console.error(e); process.exit(1); });
