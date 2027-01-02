import pg from "pg";
import { freshState } from "./domain.js";
import { persistDiff, persistScore } from "./relational.js";
let pool, initialized, memory = freshState(), tail = Promise.resolve();
export const isMemory = () =>
  process.env.DEV_MEMORY === "true" && !process.env.VERCEL && process.env.NODE_ENV !== "production";
async function initialize() {
  const {rows:[existing]}=await pool.query("SELECT to_regclass('public.imec_2027_state') IS NOT NULL AS exists");
  if (existing.exists) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(20270115,4180)");
    const {rows:[row]} = await client.query("SELECT to_regclass('public.imec_2027_state') IS NOT NULL AS exists");
    if (!row.exists) {
      await client.query("CREATE TABLE public.imec_2027_state (id integer PRIMARY KEY CHECK (id=1), data jsonb NOT NULL)");
      await client.query("INSERT INTO public.imec_2027_state(id,data) VALUES(1,$1::jsonb)",[JSON.stringify(freshState())]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
async function memoryTransaction(fn,readOnly) {
  if (readOnly) return fn(structuredClone(memory));
  const result = tail.then(async () => {
    const copy=structuredClone(memory);
    const value=await fn(copy);
    memory=copy;
    return value;
  });
  tail=result.catch(()=>{});
  return result;
}
async function databaseTransaction(fn, readOnly, score) {
  if(readOnly) {
    const {rows:[row]}=await pool.query("SELECT data FROM public.imec_2027_state WHERE id=1");
    const data=row.data;
    data.posters??=[]; data.paperSessions??=[]; data.rubrics.poster??=freshState().rubrics.poster;
    return fn(data);
  }
  const client=await pool.connect();
  try {
    await client.query("BEGIN; SET LOCAL lock_timeout = '15s'");
    // Exclusive administrative mutations cannot race scoring or a schema migration.
    // Independent evaluators share this lock and write only their own evaluation.
    const shared=readOnly || score;
    await client.query(shared
      ?"SELECT pg_advisory_xact_lock_shared(20270115,4180)"
      :"SELECT pg_advisory_xact_lock(20270115,4180)");
    const {rows:[version]}=await client.query("SELECT to_regclass('public.imec_schema_migrations') IS NOT NULL AS relational");
    const relational=version.relational;
    const {rows:[row]}=await client.query(!relational&&!readOnly
      ?"SELECT data FROM public.imec_2027_state WHERE id=1 FOR UPDATE"
      :"SELECT data FROM public.imec_2027_state WHERE id=1");
    if (!row) throw new Error("DATABASE_STATE_MISSING");
    const data=row.data;
    data.posters??=[];
    data.paperSessions??=[];
    data.rubrics.poster??=freshState().rubrics.poster;
    const before=relational&&!readOnly?structuredClone(data):null;
    const result=await fn(data);
    if (!readOnly) {
      if (!relational) await client.query("UPDATE public.imec_2027_state SET data=$1::jsonb WHERE id=1",[JSON.stringify(data)]);
      else if (score) await persistScore(client,before,data);
      else await persistDiff(client,before,data);
    }
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
export async function transaction(fn,readOnly=false,{score=false}={}) {
  if (isMemory()) return memoryTransaction(fn,readOnly);
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_NOT_CONFIGURED");
  if (!pool) {
    pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4,statement_timeout:20000,
      idleTimeoutMillis:30000,connectionTimeoutMillis:10000});
    pool.on("error",()=>console.error("Database pool connection failed"));
  }
  initialized??=initialize().catch(error=>{initialized=undefined;throw error});
  await initialized;
  return databaseTransaction(fn,readOnly,score);
}
