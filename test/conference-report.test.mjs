import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {freshState, publicState, addItem, savePaperSession, submitScore} from "../lib/domain.js";
import {conferenceWorkbook} from "../lib/workbook.js";

const admin={id:"admin",name:"Administrator",username:"admin",role:"admin",hash:"SECRET-HASH"};
const handler={id:"a",name:"Handler A",username:"a.handler",role:"session_handler",hash:"SECRET-HASH"};
const handlerB={id:"b",name:"Handler B",username:"b.handler",role:"session_handler"};
const idle={id:"idle",name:"Idle Handler",username:"idle",role:"session_handler"};
const evaluator={id:"e",name:"Poster Judge",username:"poster",role:"poster_evaluator"};
const evaluatorB={id:"f",name:"Poster Judge B",username:"poster.b",role:"poster_evaluator"};
const staff=[handler,handlerB,idle,evaluator,evaluatorB];
async function load(state,scope){
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await conferenceWorkbook(state,scope),"base64"));
  return workbook;
}
function fixture(){
  const d=freshState();
  d.users=[admin,...staff];
  const session=savePaperSession(d,{code:"S-01",title:"Session 1",venue:"Hall",date:"2027-01-15",startTime:"09:00",endTime:"10:00",assigned:["a","b"]});
  savePaperSession(d,{code:"S-02",title:"Empty session",venue:"Hall",date:"2027-01-15",startTime:"10:00",endTime:"11:00",assigned:["idle"]});
  addItem(d,{kind:"paper",code:"001",title:"=Not a formula",sessionId:session.id,cnic:"1234567890123",authors:"Student",contact_phone:"03001234567"});
  addItem(d,{kind:"paper",code:"002",title:"Pending paper",sessionId:session.id});
  addItem(d,{kind:"paper",code:"003",title:"Unassigned paper"});
  addItem(d,{kind:"poster",code:"P1",title:"Poster",assigned:["e","f"]});
  addItem(d,{kind:"poster",code:"P2",title:"No judges"});
  submitScore(d,{kind:"paper",id:d.papers[0].id,total:0,remarks:"Zero is a valid score"},handler);
  submitScore(d,{kind:"paper",id:d.papers[0].id,total:80},handlerB);
  submitScore(d,{kind:"paper",id:d.papers[1].id,total:91.25},handler);
  submitScore(d,{kind:"poster",id:d.posters[0].id,levels:[4,3,2,1],remarks:"Detailed remarks"},evaluator);
  return publicState(d,admin);
}
const rows=sheet=>sheet.getRows(2,sheet.rowCount-1)?.map(r=>r.values.slice(1))??[];
test("master report reconciles assignment and submission totals, individual marks and missing work",async()=>{
  const book=await load(fixture());
  assert.deepEqual(book.worksheets.map(s=>s.name),["Summary","Report guide","Papers","Posters","Sessions","Staff workload","Paper evaluations","Poster evaluations","Pending work","Rubrics"]);
  const summary=rows(book.getWorksheet("Summary"));
  assert.deepEqual(summary[0],["Paper",3,1,1,1,4,3,1,0.75,100]);
  assert.deepEqual(summary[1],["Poster",2,0,1,1,2,1,1,0.5,100]);
  const workload=rows(book.getWorksheet("Staff workload"));
  assert.deepEqual(workload.find(r=>r[1]==="a.handler"),["Handler A","a.handler","Session Handler",1,2,2,0,1,"Complete"]);
  assert.deepEqual(workload.find(r=>r[1]==="idle").slice(3,7),[1,0,0,0]);
  assert.equal(workload.find(r=>r[1]==="idle")[7],undefined);
  const session=rows(book.getWorksheet("Sessions")).find(r=>r[0]==="S-01");
  assert.deepEqual(session.slice(7),[2,2,1,1,0,4,3,1,0.75]);
  assert.ok(rows(book.getWorksheet("Sessions")).some(r=>r[0]==="Unscheduled"));
  const paper=rows(book.getWorksheet("Paper evaluations"));
  assert.equal(paper.find(r=>r[0]==="001"&&r[4]==="a.handler")[7],0);
  assert.equal(paper.find(r=>r[0]==="002"&&r[4]==="b.handler")[6],"Pending");
  assert.equal(paper.find(r=>r[0]==="002"&&r[4]==="b.handler")[7],undefined);
  const poster=rows(book.getWorksheet("Poster evaluations")).find(r=>r[4]==="poster");
  assert.equal(poster[7],66.25);
  assert.deepEqual(poster.slice(12),[30,18.75,12.5,5]);
  assert.equal(poster[11],"Detailed remarks");
  const pending=rows(book.getWorksheet("Pending work"));
  assert.equal(pending.length,4);
  assert.equal(pending.filter(r=>r[6]==="Needs staff assignment").length,2);
  assert.equal(pending.filter(r=>r[6]==="Awaiting evaluation").length,2);
  const papers=book.getWorksheet("Papers");
  assert.equal(papers.getCell("F2").value,40);
  assert.equal(papers.getCell("B2").value,"001");
  assert.equal(papers.getCell("C2").value,"=Not a formula");
  assert.equal(papers.getCell("F3").value,null);
  assert.equal(papers.getCell("F4").value,null);
  for(const sheet of book.worksheets){
    assert.equal(sheet.views[0].state,"frozen");
    assert.ok(sheet.autoFilter);
    sheet.eachRow(row=>row.eachCell(cell=>{
      assert.notEqual(cell.value,"SECRET-HASH");
      assert.notEqual(cell.value,"1234567890123");
    }));
  }
});
test("focused reports contain requested streams and zero-data workbook works",async()=>{
  const state=fixture();
  for(const scope of ["paper","poster","sessions","staff","pending"]){
    const book=await load(state,scope);
    assert.ok(book.getWorksheet("Pending work"));
    if(scope==="paper"||scope==="sessions"){
      assert.equal(book.getWorksheet("Poster evaluations"),undefined);
      assert.ok(rows(book.getWorksheet("Staff workload")).every(r=>r[2]==="Session Handler"));
    }else if(scope==="poster"){
      assert.equal(book.getWorksheet("Paper evaluations"),undefined);
      assert.ok(rows(book.getWorksheet("Staff workload")).every(r=>r[2]==="Poster Evaluator"));
    }else if(scope==="pending"){
      assert.equal(book.getWorksheet("Paper evaluations"),undefined);
      assert.equal(book.getWorksheet("Staff workload"),undefined);
    }
  }
  const empty=await load(publicState(freshState(),admin));
  assert.equal(empty.getWorksheet("Staff workload").rowCount,1);
  assert.equal(empty.getWorksheet("Paper evaluations").rowCount,1);
  await assert.rejects(conferenceWorkbook(state,"EO"),/valid Excel report/);
});
