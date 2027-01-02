import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { handle } from "../api/portal.js";
import { freshState, publicState, savePaperSession, addItem, assignItem, submitScore } from "../lib/domain.js";

process.env.DEV_MEMORY = "true";
process.env.SETUP_TOKEN = "session-test-only";
const origin = "http://localhost:4180";
async function send(payload, auth = {}, status = 200) {
  const response = await handle(new Request(origin + "/api/portal", {
    method: payload ? "POST" : "GET",
    headers: { origin, "Content-Type": "application/json", cookie: auth.cookie || "", "X-CSRF-Token": auth.csrf || "" },
    body: payload ? JSON.stringify(payload) : undefined,
  }));
  const body = await response.json();
  assert.equal(response.status, status, body.error);
  return { ...body, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}
async function login(username, password) {
  const { cookie } = await send({ action: "login", username, password });
  return { ...await send(null, {cookie}), cookie };
}
async function batch(admin, type, data, expected = true) {
  const payload = {type, ...data};
  const preview = (await send({action: "preview_import", ...payload}, admin)).report;
  if (!expected) {
    assert.equal(preview.accepted, 0);
    assert.ok(preview.errors.length);
    assert.equal(preview.generatedWorkbook, undefined);
    return preview;
  }
  assert.equal(preview.errors.length, 0, preview.errors.join("; "));
  assert.equal(preview.generatedWorkbook, undefined);
  assert.ok(preview.receipt);
  const { report } = await send({action: "commit_import", ...payload, receipt: preview.receipt}, admin);
  assert.equal(report.errors.length, 0);
  return report;
}
const fixture = { code:"S-01", title:"Energy", venue:"Main Hall", date:"2027-01-15", startTime:"09:00", endTime:"10:00" };

test("live-shaped workflow: generate staff passwords, import sessions and assignment sheets, authorize and score by session", async () => {
  const adminPassword = "session-test-admin";
  await send({action:"setup", username:"admin", password:adminPassword, setupToken:process.env.SETUP_TOKEN});
  const admin = await login("admin", adminPassword);
  const generated = await batch(admin,"users",{csv:"name,username,role,password\nJudge A,a.judge,session_handler,\nJudge B,b.judge,session_handler,\nPoster Judge,poster.judge,poster_evaluator,poster-password-2027"});
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(generated.generatedWorkbook,"base64"));
  const sheet = book.worksheets[0];
  assert.equal(sheet.rowCount, 3);
  const passwordA = sheet.getCell("D2").value, passwordB = sheet.getCell("D3").value;
  assert.equal(typeof passwordA,"string");
  assert.equal(passwordA.length,32);
  assert.notEqual(passwordA,passwordB);
  await batch(admin,"users",{csv:"name,username,role,password\nDuplicate,a.judge,session_handler,\nNew,no.save,session_handler,"},false);
  assert.ok(!(await send(null,admin)).users.some(u => u.username === "no.save"));

  // Use the real downloadable Excel template for the session schedule.
  const template = await send({action:"excel_template", type:"sessions"},admin);
  const sessions = new ExcelJS.Workbook();
  await sessions.xlsx.load(Buffer.from(template.workbook,"base64"));
  sessions.worksheets[0].addRows([
    ["S-01","Energy","Main Hall","2027-01-15","09:00","10:00"],
    ["S-02","Materials","Lab B","2027-01-15","09:00","10:00"],
    ["S-03","Design","Main Hall","2027-01-15","10:00","11:00"],
  ]);
  const xlsx = Buffer.from(await sessions.xlsx.writeBuffer()).toString("base64");
  await batch(admin,"sessions",{workbook:xlsx});
  await batch(admin,"session_handlers",{csv:"session_code,handler_username\nS-01,a.judge\nS-03,a.judge\nS-02,b.judge"});
  await batch(admin,"session_handlers",{csv:"session_code,handler_username\nS-01,b.judge"},false);
  await batch(admin,"session_handlers",{csv:"session_code,handler_username\nS-01,poster.judge"},false);
  await batch(admin,"papers",{csv:"code,title\nP-01,Heat\nP-02,Wind\nP-03,Steel"});
  await batch(admin,"paper_sessions",{csv:"paper_code,session_code\nP-01,S-01\nP-02,S-01\nP-03,S-02"});
  await batch(admin,"paper_sessions",{csv:"paper_code,session_code\nP-01,S-03"},false);
  let state = await send(null,admin);
  await send({action:"edit_paper_details", id:state.papers[0].id, affiliation:"Example University", contact_phone:"03001234567"},admin);
  state = await send(null,admin);
  assert.equal(state.paperSessions.length,3);
  assert.equal(state.papers[0].chairs.length,1);
  await send({action:"save_session",...fixture,code:"s-01"},admin,409);
  await send({action:"save_session",...fixture,code:"S-04",startTime:"09:30",endTime:"10:30"},admin,409);
  await send({action:"save_session",...fixture,code:"S-05",venue:"Different Hall",date:"2027-02-30"},admin,400);
  const judge = state.users.find(u => u.username === "a.judge");
  const preview = (await send({action:"preview_staff",id:judge.id},admin)).view;
  assert.deepEqual(preview.paperSessions.map(s=>s.code),["S-01","S-03"]);
  assert.ok(!("handlers" in preview.paperSessions[0]));
  assert.deepEqual(preview.papers.map(p=>p.code),["P-01","P-02"]);
  assert.equal(preview.papers[0].contact_phone,"+923001234567");
  assert.equal(preview.papers[0].affiliation,"Example University");
  assert.ok(!("users" in preview));
  assert.ok(!("results" in preview));
  assert.ok(!("posters" in preview));
  await send({action:"activate_staff_accounts"},admin);
  const a = await login("a.judge",passwordA), b = await login("b.judge",passwordB);
  const poster = await login("poster.judge","poster-password-2027");
  assert.deepEqual(a.paperSessions.map(s=>s.code),["S-01","S-03"]);
  assert.deepEqual(b.paperSessions.map(s=>s.code),["S-02"]);
  assert.ok(!("paperSessions" in poster));
  const paper = state.papers[0], unrelated = state.papers[2];
  assert.equal(a.papers[0].contact_phone,"+923001234567");
  assert.ok(!b.papers.some(p=>p.id===paper.id));
  await send({action:"edit_paper_details",id:paper.id,affiliation:"Unauthorized"},a,403);
  const score = {action:"score",kind:"paper",id:paper.id,marks:[28.25,27,19.5,17.75],rubric:a.rubrics.paper};
  await send({...score,id:unrelated.id},a,403);
  await send(score,b,403);
  await send(score,poster,403);
  await send(score,admin,403);
  await send({action:"save_session",...fixture,code:"NOT-ADMIN"},a,403);
  await send({...score,marks:[31,20,20,20]},a,400);
  await send({...score,marks:[null,20,20,20]},a,400);
  await send({...score,marks:[1.001,20,20,20]},a,400);
  await send(score,a);
  await send(score,a,409);
  const updated = await send(null,a);
  assert.equal(updated.papers.length,2);
  assert.equal(updated.scores.length,1);
  const s1 = state.paperSessions[0];
  await send({action:"save_session",...s1,assigned:[]},admin,409);
  await send({action:"assign",kind:"paper",id:paper.id,sessionId:state.paperSessions[1].id},admin,409);
  await send({action:"assign",kind:"paper",id:paper.id,assigned:[judge.id]},admin,409);
  const results = (await send(null,admin)).results.paper;
  assert.equal(results[0].average,92.5);
  assert.equal(results[0].rank,1);
  assert.equal(results[0].session.venue,"Main Hall");
  assert.equal(results[1].rank,null);
  const exportResponse = await send({action:"excel_results"},admin);
  const resultBook = new ExcelJS.Workbook();
  await resultBook.xlsx.load(Buffer.from(exportResponse.workbook,"base64"));
  assert.deepEqual(resultBook.worksheets.map(s=>s.name),["Summary","Report guide","Papers","Posters","Sessions","Staff workload","Paper evaluations","Poster evaluations","Pending work","Rubrics"]);
  assert.equal(resultBook.getWorksheet("Papers").getCell("H2").value,"S-01");
  assert.equal(resultBook.getWorksheet("Papers").getCell("J2").value,"Main Hall");
  assert.equal(resultBook.getWorksheet("Papers").getCell("F2").value,92.5);
});
test("schedule existing scored papers without losing marks; derive expected judges and reject venue/handler conflicts",()=>{
  const d = freshState();
  delete d.paperSessions; // existing deployed state
  d.users = [{id:"a",role:"session_handler"},{id:"b",role:"session_handler"}];
  addItem(d,{kind:"paper",code:"P",title:"Legacy paper",assigned:["a"]});
  const paper = d.papers[0];
  submitScore(d,{kind:"paper",id:paper.id,levels:[4,4,4,4]},d.users[0]);
  const session = savePaperSession(d,{...fixture,assigned:["a","b"]});
  assignItem(d,{kind:"paper",id:paper.id,sessionId:session.id});
  const admin = {id:"admin",role:"admin"};
  let row=publicState(d,admin).results.paper[0];
  assert.equal(row.count,1);
  assert.equal(row.assigned,2);
  assert.equal(row.rank,null);
  submitScore(d,{kind:"paper",id:paper.id,marks:[25,25,15,15]},d.users[1]);
  row=publicState(d,admin).results.paper[0];
  assert.equal(row.average,90);
  assert.equal(row.rank,1);
  assert.throws(()=>savePaperSession(d,{...fixture,code:"S2",venue:"other",assigned:["a"]}),/overlapping session/);
  assert.throws(()=>savePaperSession(d,{...fixture,code:"S2",venue:" main  hall ",assigned:[]}),/already booked/);
  assert.throws(()=>assignItem(d,{kind:"paper",id:paper.id,sessionId:""}),/already scored/);
  assert.throws(()=>savePaperSession(d,{...session,assigned:["b"]}),/already scored/);
});
test("session UI renders schedules with all papers, keeps finished papers visible and escapes imported text",()=>{
  const d=freshState();
  const admin={id:"admin",role:"admin",name:"Admin",username:"admin"};
  const judge={id:"judge",role:"session_handler",name:"Judge",username:"judge"};
  d.users=[admin,judge];
  const s=savePaperSession(d,{...fixture,title:"<script>bad()</script>",assigned:[judge.id]});
  addItem(d,{kind:"paper",code:"P-1",title:"First paper",sessionId:s.id});
  addItem(d,{kind:"paper",code:"P-2",title:"Second paper",sessionId:s.id});
  submitScore(d,{kind:"paper",id:d.papers[0].id,marks:[20,20,20,20]},judge);
  const app={}, noop=()=>{};
  const ctx=vm.createContext({URL, location:{href:"https://example.test/"},window:{addEventListener:noop},document:{querySelector:()=>app,addEventListener:noop}});
  vm.runInContext(readFileSync("public/app.js","utf8"),ctx);
  ctx.view=publicState(d,judge);
  vm.runInContext("state=view;render()",ctx);
  assert.match(app.innerHTML,/Main Hall/);
  assert.match(app.innerHTML,/09:00–10:00 \(PKT\)/);
  assert.match(app.innerHTML,/First paper/);
  assert.match(app.innerHTML,/Second paper/);
  assert.match(app.innerHTML,/Submitted · 80 marks/);
  assert.match(app.innerHTML,/data-act="mark-paper"/);
  assert.doesNotMatch(app.innerHTML,/<script>/);
  ctx.view=publicState(d,admin);
  for (const page of ["sessions","papers","bulk","results"]) {
    ctx.pageName=page;
    vm.runInContext("state=view;page=pageName;render()",ctx);
    if(page==="results"){
      assert.match(app.innerHTML,/First paper/);
      assert.doesNotMatch(app.innerHTML,/S-01|Main Hall/);
    }else assert.match(app.innerHTML,/S-01|Paper sessions/);
    if(page==="sessions"){
      assert.match(app.innerHTML,/landscape-table session-schedule-list/);
      assert.match(app.innerHTML,/landscape-table session-paper-list/);
      assert.match(app.innerHTML,/View papers/);
      assert.match(app.innerHTML,/Edit session/);
    }
    if(page==="papers")assert.match(app.innerHTML,/landscape-table paper-management-list/);
    assert.doesNotMatch(app.innerHTML,/<script>/);
  }
});
