// Static security audit. Reads the source tree and migrations; changes nothing; needs no network or database.
// Usage: node scripts/audit-security.mjs        (exit code 1 if any check fails)
// It finds structural mistakes (a Server Action with no authorization check, a secret reachable from browser code, a table
// without Row Level Security). It does NOT replace testing the running system.
import fs from "node:fs"; import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (["node_modules", ".next", ".git"].includes(e.name)) continue; const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const rel = (p) => path.relative(root, p).replaceAll("\\", "/");
const files = walk(root);
const src = files.filter((f) => /\.(ts|tsx)$/.test(f));
const read = (f) => fs.readFileSync(f, "utf8");
const problems = []; let checks = 0;
const check = (ok, msg) => { checks++; if (!ok) problems.push(msg); };

const GUARD = /(requirePermission|assertPermission|authorizeAction|getSessionUser|requireUser|loadSession|getSessionState|isDocumentAdmin|auth\.getUser)\s*\(/;
// Actions that are meant to work before sign-in, with the reason. Everything else must call a guard.
const PUBLIC_ACTIONS = {
  "loginAction": "sign-in itself",
  "requestPasswordResetAction": "forgot-password: answers identically for every address and is throttled",
  "logoutAction": "signing out needs no permission",
};

// 1. every exported Server Action authorizes
for (const f of src.filter((f) => /^\s*["']use server["']/.test(read(f).slice(0, 200)))) {
  const text = read(f);
  const parts = text.split(/\n(?=export\s+async\s+function\s)/);
  // private helper functions in the same file that perform the authorization (e.g. a shared gate())
  const helpers = [...parts[0].matchAll(/(?:^|\n)(?:async\s+)?function\s+(\w+)[\s\S]*?(?=\n(?:async\s+)?function\s|\n\/\*\*|$)/g)].filter((h) => GUARD.test(h[0])).map((h) => h[1]);
  const viaHelper = (body) => helpers.some((h) => new RegExp(`\\b${h}\\s*\\(`).test(body));
  for (const part of parts.slice(1)) {
    const name = /export\s+async\s+function\s+(\w+)/.exec(part)[1];
    if (PUBLIC_ACTIONS[name]) { check(true, ""); continue; }
    const body = part.split(/\nexport\s/)[0];
    check(GUARD.test(body) || viaHelper(body), `Server Action ${name} (${rel(f)}) has no authorization call`);
  }
}

// 2. every API route authenticates
const PUBLIC_ROUTES = { "app/api/cron/aging/route.ts": /verifyCron|authorizeCron|CRON_SECRET|cronAuth/ };
for (const f of src.filter((f) => /\/app\/api\/.*route\.ts$/.test(f.replaceAll("\\", "/")))) {
  const text = read(f), r = rel(f);
  const ok = PUBLIC_ROUTES[r] ? PUBLIC_ROUTES[r].test(text) : GUARD.test(text);
  check(ok, `API route ${r} has no authentication check`);
}

// 3. service-role / privileged code never reachable from browser code
const clientFiles = src.filter((f) => /^\s*["']use client["']/.test(read(f).slice(0, 200)));
const SERVER_ONLY_IMPORT = /from\s+["']@\/lib\/(supabase\/admin|audit|auth\/throttle|cron\/|email|env)["']/;
for (const f of clientFiles) {
  const t = read(f);
  check(!SERVER_ONLY_IMPORT.test(t) && !/getServiceRoleKey|SUPABASE_SERVICE_ROLE_KEY/.test(t), `Client component ${rel(f)} imports server-only code or the service-role key`);
}
check(/import\s+["']server-only["']/.test(read(path.join(root, "lib/supabase/admin.ts"))), "lib/supabase/admin.ts must import 'server-only'");
for (const f of src.filter((f) => rel(f).startsWith("components/"))) check(!/createAdminClient/.test(read(f)), `${rel(f)}: components must not create the admin client`);

// 4. no secret in a NEXT_PUBLIC_ variable
for (const f of [...src, ...files.filter((f) => /\.env|\.mjs$|vercel\.json$/.test(f))]) {
  const m = read(f).match(/NEXT_PUBLIC_[A-Z0-9_]*(SERVICE|SECRET|CRON|PASSWORD|PRIVATE)[A-Z0-9_]*/g);
  check(!m, `${rel(f)} defines a public variable that looks secret: ${m}`);
}

// 5. secrets not committed, and ignored
check(files.filter((f) => /(^|\/)\.env(\.|$)/.test(rel(f)) && !rel(f).endsWith(".example")).length === 0, "A real .env file is present in the project folder (remove it before sharing the code)");
check(fs.existsSync(path.join(root, ".gitignore")) && /\.env\.local/.test(read(path.join(root, ".gitignore"))), ".gitignore must exclude .env.local");
check(fs.existsSync(path.join(root, ".env.example")), ".env.example is missing");
const sample = fs.existsSync(path.join(root, ".env.example")) ? read(path.join(root, ".env.example")) : "";
check(!/eyJ[A-Za-z0-9_-]{20,}/.test(sample) && !/sk_live|re_[A-Za-z0-9]{20,}/.test(sample), ".env.example appears to contain a real key");
for (const f of src) check(!/eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}/.test(read(f)), `${rel(f)} contains something that looks like a JWT/key`);

// 6. dangerous constructs
for (const f of src) { const t = read(f); check(!/dangerouslySetInnerHTML|\beval\s*\(|new Function\s*\(/.test(t), `${rel(f)} uses dangerouslySetInnerHTML/eval/new Function`); }

// 7. database: RLS on every table, search_path on every SECURITY DEFINER function
const sql = files.filter((f) => /supabase\/migrations\/.*\.sql$/.test(f.replaceAll("\\", "/"))).sort().map(read).join("\n");
const clean = sql.replace(/--.*$/gm, "");
for (const m of clean.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)) {
  const t = m[1];
  const on = new RegExp(`alter\\s+table\\s+(?:only\\s+)?public\\.${t}\\s+enable\\s+row\\s+level\\s+security`, "i").test(clean) ||
             new RegExp(`public\\.${t}\\b[^;]*?(?:,|\\s)`, "i").test("") ;
  // bulk form: "alter table public.a, public.b enable row level security" and the loop form used in migration 3
  const bulk = [...clean.matchAll(/alter\s+table\s+([\s\S]*?)\s+enable\s+row\s+level\s+security/gi)].some((x) => new RegExp(`public\\.${t}\\b`).test(x[1]));
  const loop = /foreach\s+\w+\s+in\s+array[\s\S]{0,400}enable\s+row\s+level\s+security/i.test(clean) && new RegExp(`['"]${t}['"]`).test(clean);
  check(on || bulk || loop, `Table public.${t} has no ALTER TABLE ... ENABLE ROW LEVEL SECURITY`);
}
for (const m of clean.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)[\s\S]*?\$\$/gi)) {
  const head = m[0];
  if (/security\s+definer/i.test(head)) check(/set\s+search_path/i.test(head), `SECURITY DEFINER function public.${m[1]} does not set search_path`);
}
check(!/disable\s+row\s+level\s+security/i.test(clean) , "A migration disables Row Level Security");
check(!/grant\s+(all|insert|update|delete)[^;]*\bto\s+(anon|public)\b/i.test(clean), "A migration grants write access to anon/public");


// 6. MySQL data layer (conversion in progress). Static checks only.
const mysqlLib = (f) => /(^|\/)lib\/db\//.test(f.replaceAll("\\", "/")) || /lib\/auth\/mysql-/.test(f.replaceAll("\\", "/"));
const poolPath = path.join(root, "lib/db/pool.ts");
try {
  const pool = read(poolPath);
  check(/import\s+["']server-only["']/.test(pool), "lib/db/pool.ts must import 'server-only'");
  check(/multipleStatements:\s*false/.test(pool), "lib/db/pool.ts must keep multipleStatements:false (no stacked queries)");
  check(!/NEXT_PUBLIC_[A-Z_]*DATABASE/.test(pool), "the database URL must never be a NEXT_PUBLIC_ variable");
  const auth = read(path.join(root, "lib/auth/mysql-auth.ts"));
  check(/httpOnly:\s*true/.test(auth) && /sameSite:\s*["']lax["']/.test(auth) && /secure:\s*cookieSecure\(\)/.test(auth), "the session cookie must be httpOnly, SameSite and Secure-by-policy");
  check(/hashToken\(token\)/.test(auth) && !/INSERT INTO auth_sessions \(id[^)]*\)\s*VALUES\s*\(\?,[^)]*\)[^;]*\[token/.test(auth), "sessions must be stored by hash, never by raw token");
  for (const f of src.filter(mysqlLib)) {
    const t = read(f);
    // user input must reach SQL through ? placeholders. Template literals are allowed only for fixed fragments (marked sql-ok).
    for (const m of t.matchAll(/\b(select|selectOne|run)(?:<[^>]*>)?\(\s*`([^`]*)`/g)) {
      if (/\$\{/.test(m[2]) && !/sql-ok/.test(t.slice(Math.max(0, m.index - 200), m.index + m[0].length + 200)) && !/where\.join|f\.sql|vis\.sql/.test(m[2]))
        check(false, `${rel(f)}: SQL built with \${} interpolation (use ? placeholders): ${m[2].slice(0, 70)}`);
    }
  }
} catch (e) { if (e.code !== "ENOENT") throw e; }

console.log(`${checks} checks, ${problems.length} problem(s)`);
problems.forEach((p) => console.log("  ✖ " + p));
process.exit(problems.length ? 1 : 0);
