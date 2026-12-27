import test from "node:test";
import assert from "node:assert/strict";
import {freshState, publicState, addItem, importCSV} from "../lib/domain.js";
import {resultsWorkbook} from "../lib/workbook.js";
import ExcelJS from "exceljs";

test("judge averages ignore previous reviews, round half up, share ranks and leave pending rows blank in Excel", async ()=>{
  const d=freshState();
  d.reviewerScores=[{item_id:"01",score:0,maximum:100}];
  d.requiredReviews=5;
  for(const id of ["01","02","03","04"]){
    d.papers.push({id,code:id,title:"=test",chairs:["a","b"]});
    d.scores.push({kind:"paper",item_id:id,user_id:"a",marks:[80]});
    if(id!=="04") d.scores.push({kind:"paper",item_id:id,user_id:"b",marks:[id==="03"?60:80.01]});
  }
  const {results}=publicState(d,{role:"admin"});
  assert.deepEqual(results.paper.map(r=>r.rank),[1,1,3,null]);
  assert.equal(results.paper[0].average,80.01);
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await resultsWorkbook(results),"base64"));
  assert.deepEqual(book.worksheets.map(s=>s.name),["Papers","Posters"]);
  const sheet=book.worksheets[0];
  assert.equal(sheet.getCell("F2").value,80.01);
  assert.equal(sheet.getCell("B2").value,"01");
  assert.equal(sheet.getCell("C2").value,"=test");
  assert.equal(sheet.getCell("F5").value,null);
  assert.equal(sheet.getCell("G5").value,"Pending");
});
test("retired streams and imports are rejected",()=>{
  for(const kind of ["project","dashboard","course_project"])
    assert.throws(()=>addItem(freshState(),{kind,code:"1",title:"Test"}),/Invalid/);
  for(const type of ["projects","dashboards","reviewer_scores"])
    assert.throws(()=>importCSV(freshState(),{type,csv:"code,title"}),/Invalid/);
});
