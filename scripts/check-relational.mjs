import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { prepareHash } from "../lib/domain.js";
import { transaction } from "../lib/store.js";
import { handle } from "../api/portal.js";
import ExcelJS from "exceljs";

// This intentionally modifies a disposable, migrated Neon branch. The restricted
// rehearsal role must have been created on that branch, never in production.
const url=new URL(process.env.DATABASE_URL);
if (url.username!=="imec_rehearsal" || url.hostname!==process.env.REHEARSAL_HOST)
  throw new Error("Use the restricted rehearsal connection only.");
const token=randomBytes(6).toString("hex"), password=randomBytes(24).toString("base64url");
const origin="https://imec-rehearsal.invalid";
process.env.APP_ORIGIN=origin;
delete process.env.DEV_MEMORY;
const before=await transaction(d=>({users:d.users.length,papers:d.papers.length,posters:d.posters.length,scores:d.scores.length}),true);
const hash=await prepareHash(password);
const adminName=await transaction(d=>{
  const admin=d.users.find(u=>u.role==="admin");
  assert.ok(admin);
  admin.hash=hash;
  d.sessions=d.sessions.filter(s=>s.uid!==admin.id);
  return admin.username;
});
async function call(payload,auth={}) {
  const response=await handle(new Request(origin+"/api/portal",{
    method:payload?"POST":"GET",headers:{origin,"Content-Type":"application/json",cookie:auth.cookie??"","X-CSRF-Token":auth.csrf??""},
    body:payload?JSON.stringify(payload):undefined
  }));
  return {status:response.status,body:await response.json(),cookie:response.headers.get("set-cookie")?.split(";")[0]};
}
async function send(payload,auth={},status=200) {
  const response=await call(payload,auth);
  assert.equal(response.status,status,response.body.error);
  return {...response.body,cookie:response.cookie};
}
async function login(username) {
  const {cookie}=await send({action:"login",username,password});
  return {...await send(null,{cookie}),cookie};
}
const admin=await login(adminName);
const names=[token+".judge-a",token+".judge-b",token+".poster"];
const roles=["session_handler","session_handler","poster_evaluator"];
const csv="name,username,role,password\n"+names.map((u,i)=>["Rehearsal "+i,u,roles[i],password].join(",")).join("\n");
const preview=(await send({action:"preview_import",type:"users",csv},admin)).report;
assert.equal(preview.errors.length,0);
await send({action:"commit_import",type:"users",csv,receipt:preview.receipt},admin);
const users=(await send(null,admin)).users;
const ids=names.map(n=>users.find(u=>u.username===n).id);
await send({action:"save_session",code:token,title:"Rehearsal",venue:"Isolated QA "+token,date:"2027-01-15",startTime:"08:00",endTime:"08:30",assigned:ids.slice(0,2)},admin);
const session=(await send(null,admin)).paperSessions.find(s=>s.code===token);
await send({action:"save_item",kind:"paper",code:token,title:"Rehearsal paper",sessionId:session.id},admin);
await send({action:"save_item",kind:"poster",code:token,title:"Rehearsal poster",assigned:[ids[2]]},admin);
await send({action:"activate_staff_accounts"},admin);
const [a,b,poster]=await Promise.all(names.map(login));
const paper=a.papers.find(p=>p.code===token);
const post=poster.posters.find(p=>p.code===token);
const score=(kind,item,rubric)=>({action:"score",kind,id:item.id,rubric,
  ...(kind==="paper"?{marks:rubric.map(c=>c.max)}:{levels:rubric.map(()=>3)})});
const pscore=score("paper",paper,a.rubrics.paper), oscore=score("poster",post,poster.rubrics.poster);
await send(pscore,poster,403);
const submissions=await Promise.all([call(pscore,a),call(pscore,a),call(pscore,b),call(oscore,poster)]);
assert.deepEqual(submissions.map(r=>r.status).sort((left,right)=>left-right),[200,200,200,409]);
const after=await send(null,admin);
assert.equal(after.users.length,before.users+3);
assert.equal(after.papers.length,before.papers+1);
assert.equal(after.posters.length,before.posters+1);
assert.equal(after.scores.length,before.scores+3);
assert.equal(after.results.paper.find(r=>r.code===token).count,2);
assert.equal(after.results.paper.find(r=>r.code===token).complete,true);
assert.equal(after.results.poster.find(r=>r.code===token).count,1);
const exportData=await send({action:"excel_results"},admin);
const workbook=new ExcelJS.Workbook();
await workbook.xlsx.load(Buffer.from(exportData.workbook,"base64"));
assert.deepEqual(workbook.worksheets.map(s=>s.name),["Summary","Report guide","Papers","Posters","Sessions","Staff workload","Paper evaluations","Poster evaluations","Pending work","Rubrics"]);
const fresh=randomBytes(24).toString("base64url");
await send({action:"change_admin_password",password,newPassword:fresh,confirmPassword:fresh},admin);
await send({action:"excel_results"},admin,401);
console.log("PASS migrated PostgreSQL API: bulk upload, role isolation, concurrent scoring, duplicate rejection, Excel results, password change and session invalidation.");
