const ROOT = require("path").resolve(__dirname, ".."), TMP = require("os").tmpdir();
const ts=require("typescript");const fs=require("fs");const assert=require("assert");const cp=require("child_process");
function load(p){const o=ts.transpileModule(fs.readFileSync(p,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function("module","exports","require","Buffer",o)(m,m.exports,require,Buffer);return m.exports}
const P=load(""+ROOT+"/lib/reports/pdf.ts");const HAVE=!cp.spawnSync("pdftotext",["-v"]).error&&!cp.spawnSync("qpdf",["--version"]).error;if(!HAVE)console.log("NOTE: qpdf/pdftotext not installed; structure and text read-back checks are skipped");let n=0;const t=(a,f)=>{f();n++;console.log("ok",a)};
const rows=Array.from({length:120},(_,i)=>({a:"DOC-"+i,b:"Letter (urgent) \\ back “quoted” – dash "+"word ".repeat(i%30),c:i}));
const buf=P.buildPdf({orgName:"BPMC Hospital",title:"Pending Documents",period:"2026-01-01 to 2026-12-11",generatedAt:"11 Dec 2026 09:30",columns:[{key:"a",label:"Tracking"},{key:"b",label:"Title"},{key:"c",label:"Days",align:"right"}],rows,summary:[["Total",120],["Overdue",3]]});
fs.writeFileSync(""+TMP+"/t.pdf",buf);
t("starts/ends as pdf",()=>{assert(buf.slice(0,5).toString()==="%PDF-");assert(buf.slice(-6).toString().includes("%%EOF"))});
HAVE&&t("qpdf accepts structure",()=>{const r=cp.spawnSync("qpdf",["--check",""+TMP+"/t.pdf"]);assert.equal(r.status,0,String(r.stdout)+String(r.stderr))});
const txt=HAVE?cp.spawnSync("pdftotext",["-layout",""+TMP+"/t.pdf","-"]).stdout.toString():"";
HAVE&&t("text round trip: org, title, period, summary",()=>{for(const s of["BPMC Hospital","Pending Documents","2026-01-01 to 2026-12-11","Generated: 11 Dec 2026 09:30","Total: 120","Overdue: 3"])assert(txt.includes(s),s)});
HAVE&&t("all 120 rows present, paginated with repeated header",()=>{for(const i of[0,59,119])assert(txt.includes("DOC-"+i),"DOC-"+i);const pages=+/Page \d+ of (\d+)/.exec(txt)[1];assert(pages>1);assert((txt.match(/Tracking/g)||[]).length===pages)});
HAVE&&t("escapes and substitutions",()=>{assert(txt.includes("(urgent)"));assert(txt.includes("quoted"))});
t("non-latin becomes ?",()=>assert.equal(P.pdfSafe("Ana 王 Müller"),"Ana ? Müller"));
HAVE&&t("empty report renders message",()=>{const b=P.buildPdf({orgName:"O",title:"T",period:"p",generatedAt:"g",columns:[{key:"a",label:"A"}],rows:[]});fs.writeFileSync(""+TMP+"/e.pdf",b);assert.equal(cp.spawnSync("qpdf",["--check",""+TMP+"/e.pdf"]).status,0);assert(cp.spawnSync("pdftotext",[""+TMP+"/e.pdf","-"]).stdout.toString().includes("No records"))});
t("wrap caps lines",()=>{const l=P.wrap("word ".repeat(200),100,8,4);assert.equal(l.length,4);assert(l[3].endsWith("..."))});
console.log(n+" passed");
