import { readFile } from "node:fs/promises";
import pg from "pg";

const url=process.env.DATABASE_URL_UNPOOLED;
if (!url || new URL(url).hostname.includes("-pooler")) {
  throw new Error("Set DATABASE_URL_UNPOOLED to the intended direct Postgres connection before running this migration.");
}
const sql=await readFile(new URL("../migrations/001-relational.sql",import.meta.url),"utf8");
const steps=sql.split("\n-- migration-step\n").filter(s=>s.trim());
const client=new pg.Client({connectionString:url,statement_timeout:60000,connectionTimeoutMillis:15000});
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query(steps[0]);
  const {rows:[{applied}]}=await client.query("SELECT to_regclass('public.imec_schema_migrations') IS NOT NULL AS applied");
  if (!applied) {
    for (const step of steps.slice(1)) await client.query(step);
  }
  await client.query("COMMIT");
  console.log(applied?"Relational migration already applied.":"Relational migration applied and data verified.");
} catch (error) {
  await client.query("ROLLBACK").catch(()=>{});
  console.error("Migration failed. Changes rolled back.",error.code??error.name);
  process.exitCode=1;
} finally { await client.end(); }
