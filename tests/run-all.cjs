// Runs every tests/*.test.cjs file in its own process; exits non-zero if any fails. Used by `npm test`.
const { spawnSync } = require("child_process"), fs = require("fs"), path = require("path");
let failed = 0;
for (const f of fs.readdirSync(__dirname).filter((x) => x.endsWith(".test.cjs")).sort()) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" });
  const last = r.stdout.trim().split("\n").pop();
  console.log(`${r.status === 0 ? "PASS" : "FAIL"}  ${f}  (${last})`);
  if (r.status !== 0) { failed++; console.log(r.stdout + r.stderr); }
}
console.log(failed ? `\n${failed} test file(s) failed` : "\nAll test files passed");
process.exit(failed ? 1 : 0);
