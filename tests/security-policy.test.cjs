const ROOT = require("path").resolve(__dirname, "..");
const ts = require("typescript"), fs = require("fs"), assert = require("assert");
function load(p) { const o = ts.transpileModule(fs.readFileSync(p, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText; const m = { exports: {} }; new Function("module", "exports", "require", o)(m, m.exports, require); return m.exports; }
const C = load(ROOT + "/lib/security/csp.ts"), T = load(ROOT + "/lib/auth/throttle-policy.ts");
let n = 0; const t = (a, f) => { f(); n++; console.log("ok", a); };
t("nonce: 16 random bytes, differs every call", () => { const a = C.newNonce(), b = C.newNonce(); assert.notEqual(a, b); assert.equal(Buffer.from(a, "base64").length, 16); });
const csp = C.buildCsp({ nonce: "NONCE123", supabaseUrl: "https://abc.supabase.co", dev: false });
t("CSP production: nonce, strict-dynamic, no unsafe-eval, no unsafe-inline scripts", () => {
  const script = /script-src ([^;]*)/.exec(csp)[1];
  assert(script.includes("'nonce-NONCE123'") && script.includes("'strict-dynamic'")); assert(!script.includes("unsafe-eval") && !script.includes("unsafe-inline"));
});
t("CSP production: clickjacking, plugins, base and form locked; HTTPS upgrade", () => { for (const s of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "upgrade-insecure-requests"]) assert(csp.includes(s), s); });
t("CSP allows exactly the Supabase origin and its websocket, camera blobs", () => { assert(/connect-src 'self' https:\/\/abc\.supabase\.co wss:\/\/abc\.supabase\.co/.test(csp)); assert(/img-src [^;]*https:\/\/abc\.supabase\.co/.test(csp)); assert(/media-src 'self' blob:/.test(csp)); assert(!/\*\s*;|\* /.test(csp.replace("localhost:*", ""))); });
t("CSP development allows eval and local websockets but not the HTTPS upgrade", () => { const d = C.buildCsp({ nonce: "n", supabaseUrl: "https://abc.supabase.co", dev: true }); assert(d.includes("'unsafe-eval'") && d.includes("ws://localhost:*") && !d.includes("upgrade-insecure")); });
t("CSP with no Supabase URL falls back to self only", () => assert(!C.buildCsp({ nonce: "n" }).includes("undefined")));
t("mode defaults to report-only; only 'enforce' enforces", () => { assert.equal(C.cspMode(undefined), "report-only"); assert.equal(C.cspMode("ENFORCE "), "enforce"); assert.equal(C.cspMode("yes"), "report-only"); assert.equal(C.cspHeaderName("enforce"), "Content-Security-Policy"); assert.equal(C.cspHeaderName("report-only"), "Content-Security-Policy-Report-Only"); });
t("login throttle: 4 failures allowed, 5th blocks, IP limit separate", () => {
  assert(!T.decide(4, 0, T.LOGIN_MAX_PER_EMAIL, T.LOGIN_MAX_PER_IP).blocked);
  assert.deepEqual(T.decide(5, 0, 5, 20), { blocked: true, reason: "email" });
  assert.deepEqual(T.decide(0, 20, 5, 20), { blocked: true, reason: "ip" });
  assert(!T.decide(0, null, 5, 20).blocked);
});
t("limits are the documented ones", () => { assert.equal(T.LOGIN_MAX_PER_EMAIL, 5); assert.equal(T.LOGIN_WINDOW_MIN, 15); assert.equal(T.RESET_MAX_PER_EMAIL, 3); assert.equal(T.RESET_WINDOW_MIN, 60); });
t("sinceIso", () => assert.equal(T.sinceIso(15, Date.parse("2026-12-11T01:00:00Z")), "2026-12-11T00:45:00.000Z"));
console.log(n + " passed");
