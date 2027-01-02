import { readFile } from "node:fs/promises";
import pg from "pg";

const url=process.env.DATABASE_URL_UNPOOLED;
if (!url || new URL(url).hostname.includes("-pooler")) {
  throw new Error("Set DATABASE_URL_UNPOOLED to the intended direct Postgres connection before running this migration.");
}
const sql=await readFile(new URL("../migrations/001-relational.sql",import.meta.url),"utf8");
const steps=sql.split("\n-- migration-step\n").filter(s=>s.trim());
const detailsSteps=(await readFile(new URL("../migrations/002-paper-details.sql",import.meta.url),"utf8")).split("\n-- migration-step\n").filter(s=>s.trim());
const client=new pg.Client({connectionString:url,statement_timeout:60000,connectionTimeoutMillis:15000});
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query(steps[0]);
  const {rows:[{applied}]}=await client.query("SELECT to_regclass('public.imec_schema_migrations') IS NOT NULL AS applied");
  if (!applied) {
    for (const step of steps.slice(1)) await client.query(step);
  }
  const {rows:[{detailsApplied}]}=await client.query('SELECT EXISTS(SELECT 1 FROM public.imec_schema_migrations WHERE version=2) AS "detailsApplied"');
  if (!detailsApplied) for (const step of detailsSteps) await client.query(step);
  if (!(await client.query("SELECT 1 FROM public.imec_schema_migrations WHERE version=3")).rowCount)
    for(const step of (await readFile(new URL("../migrations/003-teams.sql",import.meta.url),"utf8")).split("-- migration-step")) await client.query(step);
  await client.query("COMMIT");
  console.log(applied && detailsApplied?"All migrations already applied.":"Relational migrations applied.");
} catch (error) {
  await client.query("ROLLBACK").catch(()=>{});
  console.error("Migration failed. Changes rolled back.",error.code??error.name);
  process.exitCode=1;
} finally { await client.end(); }
