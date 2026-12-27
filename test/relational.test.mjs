import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {freshState} from "../lib/domain.js";
import {persistDiff,persistScore} from "../lib/relational.js";
const client=()=>({calls:[],async query(sql,args){this.calls.push({sql,args});}});
test("relational persistence updates only changed records and parameterizes values",async()=>{
  const before=freshState(),after=structuredClone(before),db=client();
  const id=randomUUID(),name="Judge <test> '";
  after.users.push({id,name,username:"qa.judge",role:"session_handler",hash:"test-digest"});
  await persistDiff(db,before,after);
  assert.equal(db.calls.length,1);
  assert.match(db.calls[0].sql,/INSERT INTO public.users/);
  assert.ok(!db.calls[0].sql.includes(name));
  assert.equal(JSON.parse(db.calls[0].args[0])[0].id,id);
  assert.equal(JSON.parse(db.calls[0].args[0])[0].name,name);
});
test("score persistence inserts only the new evaluation and its marks",async()=>{
  const before=freshState(),after=structuredClone(before),db=client();
  const id=randomUUID();
  after.scores.push({id,kind:"paper",item_id:randomUUID(),user_id:randomUUID(),marks:[10,20,15,10],remarks:"",submitted_at:new Date().toISOString()});
  await persistScore(db,before,after);
  assert.equal(db.calls.length,2);
  assert.match(db.calls[0].sql,/INSERT INTO public.paper_evaluations/);
  assert.match(db.calls[1].sql,/INSERT INTO public.paper_evaluation_marks/);
  assert.equal(JSON.parse(db.calls[1].args[0]).length,4);
  assert.ok(db.calls.every(c=>!c.sql.includes("ON CONFLICT")));
});
test("migration retains rollback archive and enforces relational uniqueness",async()=>{
  const sql=await readFile(new URL("../migrations/001-relational.sql",import.meta.url),"utf8");
  assert.match(sql,/ALTER TABLE public.imec_2027_state SET SCHEMA imec_archive/);
  assert.match(sql,/CREATE VIEW public.imec_2027_state/);
  assert.match(sql,/UNIQUE \(item_id,user_id\)/);
  assert.match(sql,/FOREIGN KEY \(user_id,required_role\)/);
  assert.match(sql,/Migration verification failed/);
});
