import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {freshState,publicState,addItem,submitScore} from "../lib/domain.js";
test("render all admin pages and both judging queues with live-shaped data",()=>{
  const d=freshState(), admin={id:"1",role:"admin",name:"Admin",username:"admin"};
  d.users.push(admin);
  const app={},noop=()=>{};
  const ctx=vm.createContext({URL,location:{href:"https://example.test"},window:{addEventListener:noop},document:{querySelector:()=>app,addEventListener:noop}});
  vm.runInContext(readFileSync("public/app.js","utf8"),ctx);
  for(const kind of ["paper","poster"]){
    const user={id:kind,username:kind,name:kind,role:kind==="paper"?"session_handler":"poster_evaluator"};
    d.users.push(user);
    addItem(d,{kind,code:kind,title:"Test",assigned:[kind]});
    ctx.view=publicState(d,user);
    vm.runInContext("state=view;render()",ctx);
    assert.match(app.innerHTML,kind==="paper"?/Enter marks/:/Submit evaluation/);
    submitScore(d,{kind,id:d[kind+"s"][0].id,levels:[4,4,4,4]},user);
    assert.equal(publicState(d,admin).results[kind][0].average,100);
  }
  ctx.view=publicState(d,admin);
  for(const name of ["home","users","papers","posters","rubrics","bulk","results"]){
    ctx.name=name;
    vm.runInContext("state=view;page=name;render()",ctx);
    assert.doesNotMatch(app.innerHTML,/reviewer|project|reveal/i);
    if(name==="users") assert.match(app.innerHTML,/Change Admin Password/);
    if(name==="results") assert.equal(app.innerHTML.match(/100.00/g).length,2);
  }
});
