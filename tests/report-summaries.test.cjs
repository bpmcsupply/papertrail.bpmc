const ROOT = require("path").resolve(__dirname, ".."), TMP = require("os").tmpdir();
const ts=require("typescript");const fs=require("fs");const assert=require("assert");
function load(p){const o=ts.transpileModule(fs.readFileSync(p,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function("module","exports","require",o)(m,m.exports,(x)=>x.startsWith("./")?load(""+ROOT+"/lib/reports/"+x.slice(2)+".ts"):require(x));return m.exports}
const T=load(""+ROOT+"/lib/reports/time.ts"),S=load(""+ROOT+"/lib/reports/summaries.ts");let n=0;const t=(a,f)=>{f();n++;console.log("ok",a)};
t("startOfDayUtc Taipei (UTC+8)",()=>assert.equal(T.startOfDayUtc("2026-12-11","Asia/Taipei"),"2026-12-10T16:00:00.000Z"));
t("endOfDayUtc exclusive next midnight",()=>assert.equal(T.endOfDayUtc("2026-12-11","Asia/Taipei"),"2026-12-11T16:00:00.000Z"));
t("DST zone New York summer/winter",()=>{assert.equal(T.startOfDayUtc("2026-07-01","America/New_York"),"2026-07-01T04:00:00.000Z");assert.equal(T.startOfDayUtc("2026-12-01","America/New_York"),"2026-12-01T05:00:00.000Z")});
t("DST changeover day (Mar 8 2026 NY) starts at 05:00Z, next day 04:00Z",()=>{assert.equal(T.startOfDayUtc("2026-03-08","America/New_York"),"2026-03-08T05:00:00.000Z");assert.equal(T.startOfDayUtc("2026-03-09","America/New_York"),"2026-03-09T04:00:00.000Z")});
t("dateKeyIn uses org timezone, not UTC",()=>{assert.equal(T.dateKeyIn("2026-12-10T17:00:00Z","Asia/Taipei"),"2026-12-11");assert.equal(T.dateKeyIn("2026-12-10T17:00:00Z","UTC"),"2026-12-10");assert.equal(T.dateKeyIn("2026-05-05","Asia/Taipei"),"2026-05-05")});
t("validators",()=>{assert(T.isDateStr("2026-02-28"));assert(!T.isDateStr("2026-02-30x"));assert(!T.isDateStr("2026-13-01"));assert(T.isUuid("123e4567-e89b-12d3-a456-426614174000"));assert(!T.isUuid("x' or 1=1"))});
t("periodText",()=>{assert.equal(T.periodText("a","b"),"a to b");assert.equal(T.periodText(),"all dates")});
t("bucket by month with fill and tz boundary",()=>{const ev=[{at:"2026-01-31T17:00:00Z",kind:"registered"},{at:"2026-02-10T00:00:00Z",kind:"registered"},{at:"2026-02-11T00:00:00Z",kind:"done"},{at:"2026-02-11T00:00:00Z",kind:"ignored"}];const b=S.bucketEvents(ev,["registered","done"],"month","Asia/Taipei",S.monthsOfYear(2026));assert.equal(b.length,12);assert.equal(b[0].registered,0);assert.equal(b[1].registered,2);assert.equal(b[1].done,1)});
t("bucket by year sorted",()=>{const b=S.bucketEvents([{at:"2025-06-01",kind:"a"},{at:"2024-06-01",kind:"a"},{at:"2025-07-01",kind:"a"}],["a"],"year","UTC");assert.deepEqual(b.map(x=>[x.period,x.a]),[["2024",1],["2025",2]])});
t("countBy",()=>assert.deepEqual(S.countBy([{s:"A"},{s:"B"},{s:"A"},{s:null}],r=>r.s),[{label:"A",value:2},{label:"B",value:1},{label:"Unassigned",value:1}]));
t("niceMax",()=>{assert.equal(S.niceMax(0),1);assert.equal(S.niceMax(7),10);assert.equal(S.niceMax(23),50);assert.equal(S.niceMax(100),100);assert.equal(S.niceMax(101),200)});
console.log(n+" passed");
