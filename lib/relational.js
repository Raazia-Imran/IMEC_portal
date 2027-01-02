import { isDeepStrictEqual } from "node:util";
import { PortalError, paperFields } from "./domain.js";

// This fixed mapping is the only source of SQL identifiers. All values are parameters.
const spec = (table, key, columns, rows) => ({table, key, columns, rows});
const record = (item, sort_order) => ({id: item.id, sort_order, code: item.code, title: item.title});
const assignments = (items, field, foreignKey) => items.flatMap(item =>
  (item[field] ?? []).map((user_id, sort_order) => ({[foreignKey]:item.id,user_id,sort_order})));
const evaluationRows = (state, kind) => state.scores.flatMap((score, sort_order) =>
  score.kind === kind ? [{id:score.id,sort_order,item_id:score.item_id,user_id:score.user_id,
    remarks:score.remarks,submitted_at:score.submitted_at,...(kind==="paper"?{total:score.marks.length===1?score.marks[0]:null}:{})}] : []);
const markRows = (state, kind) => state.scores.flatMap(score => score.kind === kind && !(kind==="paper" && score.marks.length===1)
  ? score.marks.map((marks,criterion_position) => ({evaluation_id:score.id,criterion_position,marks})) : []);
function attempts(state) {
  const counts = new Map();
  return state.attempts.map(({key,time}) => {
    const id = JSON.stringify([key,time]);
    const ordinal = counts.get(id) ?? 0;
    counts.set(id,ordinal+1);
    return {attempt_key:key,attempt_time:time,ordinal};
  });
}

const specs = [
  spec("settings",["id"],["id","staff_accounts_active"],d=>[{id:1,staff_accounts_active:d.staffAccountsActive===true}]),
  spec("users",["id"],["id","sort_order","name","username","role","password_hash"],d=>d.users.map((u,sort_order)=>({
    id:u.id,sort_order,name:u.name,username:u.username,role:u.role,password_hash:u.hash
  }))),
  spec("paper_sessions",["id"],["id","sort_order","code","title","venue","session_date","start_time","end_time"],d=>(d.paperSessions??[]).map((s,i)=>({
    ...record(s,i),venue:s.venue,session_date:s.date,start_time:s.startTime,end_time:s.endTime
  }))),
  spec("papers",["id"],["id","sort_order","code","title","session_id","extra",...paperFields],d=>d.papers.map((p,i)=>({...record(p,i),session_id:p.sessionId??null,extra:p.extra??{},...Object.fromEntries(paperFields.map(key=>[key,p[key]??""]))}))),
  spec("posters",["id"],["id","sort_order","code","title","extra"],d=>d.posters.map((p,i)=>({...record(p,i),extra:p.extra??{}}))),
  spec("session_handlers",["session_id","user_id"],["session_id","user_id","sort_order"],d=>assignments(d.paperSessions??[],"handlers","session_id")),
  spec("paper_assignments",["paper_id","user_id"],["paper_id","user_id","sort_order"],d=>assignments(d.papers,"chairs","paper_id")),
  spec("poster_assignments",["poster_id","user_id"],["poster_id","user_id","sort_order"],d=>assignments(d.posters,"evaluators","poster_id")),
  spec("rubrics",["stream","position"],["stream","position","name","maximum","descriptions"],d=>["paper","poster"].flatMap(stream=>
    d.rubrics[stream].map((c,position)=>({stream,position,name:c.name,maximum:c.max,descriptions:c.descriptions??null})))),
  ...["paper","poster"].flatMap(kind=>[
    spec(kind+"_evaluations",["id"],["id","sort_order","item_id","user_id","remarks","submitted_at",...(kind==="paper"?["total"]:[])],d=>evaluationRows(d,kind)),
    spec(kind+"_evaluation_marks",["evaluation_id","criterion_position"],["evaluation_id","criterion_position","marks"],d=>markRows(d,kind))
  ]),
  spec("auth_sessions",["hash"],["hash","user_id","csrf","expires"],d=>d.sessions.map(s=>({hash:s.hash,user_id:s.uid,csrf:s.csrf,expires:s.expires}))),
  spec("login_attempts",["attempt_key","attempt_time","ordinal"],["attempt_key","attempt_time","ordinal"],attempts),
];
const rowKey = (key,row) => JSON.stringify(key.map(k=>row[k]));
function changes(cfg, before, after) {
  const previous = cfg.rows(before), next = cfg.rows(after);
  if (cfg.table === "rubrics" && !isDeepStrictEqual(previous,next)) {
    // Names are unique per stream; replacing changed criteria atomically allows reordering.
    return {cfg,removed:previous,changed:next};
  }
  const oldRows = new Map(previous.map(row=>[rowKey(cfg.key,row),row]));
  const current = new Map(next.map(row=>[rowKey(cfg.key,row),row]));
  return {cfg,removed:previous.filter(row=>!current.has(rowKey(cfg.key,row))),
    changed:next.filter(row=>!isDeepStrictEqual(row,oldRows.get(rowKey(cfg.key,row))))};
}
async function removeRows(client,cfg,rows) {
  if (!rows.length) return;
  const match = cfg.key.map(k=>`t.${k}=r.${k}`).join(" AND ");
  await client.query(`DELETE FROM public.${cfg.table} t USING jsonb_populate_recordset(NULL::public.${cfg.table},$1::jsonb) r WHERE ${match}`,[JSON.stringify(rows)]);
}
async function upsertRows(client,cfg,rows,insertOnly=false) {
  if (!rows.length) return;
  const cols = cfg.columns.join(",");
  const setters = cfg.columns.filter(c=>!cfg.key.includes(c)).map(c=>`${c}=EXCLUDED.${c}`).join(",");
  const conflict = insertOnly ? "" : ` ON CONFLICT (${cfg.key.join(",")}) ${setters?"DO UPDATE SET "+setters:"DO NOTHING"}`;
  await client.query(`INSERT INTO public.${cfg.table} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::public.${cfg.table},$1::jsonb) WHERE true${conflict}`,[JSON.stringify(rows)]);
}
export async function persistDiff(client,before,after) {
  const delta = specs.map(cfg=>changes(cfg,before,after));
  // Children are removed before parents, then parents inserted before children.
  for (const {cfg,removed} of [...delta].reverse()) await removeRows(client,cfg,removed);
  for (const {cfg,changed} of delta) await upsertRows(client,cfg,changed);
}
export async function persistScore(client,before,after) {
  // Score submissions append only. Concurrent evaluators never rewrite other rows.
  const score = after.scores.at(-1);
  if (!score || after.scores.length !== before.scores.length+1 ||
      !isDeepStrictEqual(before.scores,after.scores.slice(0,-1))) throw new Error("INVALID_SCORE_MUTATION");
  const evaluation = specs.find(s=>s.table===score.kind+"_evaluations");
  const marks = specs.find(s=>s.table===score.kind+"_evaluation_marks");
  if (!evaluation || !marks) throw new Error("INVALID_SCORE_STREAM");
  try {
    const newEvaluation = evaluation.rows({scores:[score]})[0];
    newEvaluation.sort_order=before.scores.length;
    await upsertRows(client,evaluation,[newEvaluation],true);
    await upsertRows(client,marks,marks.rows({scores:[score]}),true);
  } catch (error) {
    if (error.code==="23505") throw new PortalError("Already evaluated. Duplicate submissions are not permitted.",409);
    throw error;
  }
}
