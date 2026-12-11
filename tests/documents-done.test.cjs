const ROOT = require("path").resolve(__dirname, ".."), TMP = require("os").tmpdir();
const ts=require("typescript");const fs=require("fs");const assert=require("assert");
function load(p){const o=ts.transpileModule(fs.readFileSync(p,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function("module","exports","require",o)(m,m.exports,(x)=>{if(x.startsWith("@/"))return load(""+ROOT+"/"+x.slice(2)+".ts");return require(x)});return m.exports}
const T=load("lib/documents/trail.ts"),R=load("lib/permissions/roles.ts"),C=load("lib/documents/constants.ts");
let n=0;const t=(name,f)=>{f();n++;console.log("ok",name)};
const row=(o)=>({id:"x",tracking_number:"T",title:"t",reference_number:null,description:null,document_type_id:null,province_office:"P",provincial_contact:null,status:"Forwarded",priority:"Normal",confidentiality:"Internal",date_received:"2026-01-01",date_forwarded:"2026-01-02",date_returned:null,remarks:null,is_active:true,days_outstanding:5,turnaround_days:null,open_issues:0,next_follow_up:null,last_action:null,last_action_at:"2026-01-02",...o});
t("only super_admin and admin are document admins",()=>{assert(R.isDocumentAdmin("super_admin"));assert(R.isDocumentAdmin("admin"));for(const k of ["staff","department_head","records_officer","viewer","",null,undefined,"Admin","superadmin"])assert(!R.isDocumentAdmin(k),String(k))});
t("DONE is a status option",()=>assert(C.STATUSES.includes("DONE")));
t("action labels for marked_done/deleted/restored",()=>{for(const a of["marked_done","deleted","restored"])assert(C.ACTION_LABELS[a],a)});
t("DONE label",()=>assert.equal(T.trailLabel("DONE"),"DONE"));
t("isDone",()=>{assert(T.isDone(row({status:"DONE"})));assert(!T.isDone(row({})))});
t("DONE excluded from with-province and not-forwarded",()=>{const d=row({status:"DONE"});assert(!T.isWithProvince(d));assert(!T.isNotForwarded(row({status:"DONE",date_forwarded:null})))});
t("summarize counts done, excludes it from waiting/oldest",()=>{const s=T.summarize([row({}),row({status:"DONE",days_outstanding:99}),row({status:"DONE",days_outstanding:50})],"2026-01-10");assert.equal(s.done,2);assert.equal(s.withProvince,1);assert.equal(s.oldestOutstandingDays,5);assert.equal(s.total,3)});
console.log(n+" tests passed");
