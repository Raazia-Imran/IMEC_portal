import { freshState, defaultDashboardRubric } from "./domain.js";
let pool,
  initialized,
  memory = freshState(),
  tail = Promise.resolve();
export const isMemory = () =>
  process.env.DEV_MEMORY === "true" &&
  !process.env.VERCEL &&
  process.env.NODE_ENV !== "production";
export async function transaction(fn, readOnly = false) {
  if (isMemory()) {
    if (readOnly) return fn(structuredClone(memory));
    const result = tail.then(async () => {
      const copy = structuredClone(memory);
      const result = await fn(copy);
      memory = copy;
      return result;
    });
    tail = result.catch(() => {});
    return result;
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_NOT_CONFIGURED");
  if (!pool) {
    const { default: pg } = await import("pg");
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 4,
      statement_timeout: 20000,
      idleTimeoutMillis: 1000,
      connectionTimeoutMillis: 10000,
    });
    pool.on("error", () => console.error("Database pool connection failed"));
  }
  if (!initialized)
    initialized = (async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(20270115, 4180)");
        await client.query(
          "CREATE TABLE IF NOT EXISTS imec_2027_state (id integer PRIMARY KEY CHECK (id=1), data jsonb NOT NULL)",
        );
        await client.query(
          "INSERT INTO imec_2027_state(id,data) VALUES(1,$1::jsonb) ON CONFLICT (id) DO NOTHING",
          [JSON.stringify(freshState())],
        );
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    })().catch((e) => {
      initialized = undefined;
      throw e;
    });
  await initialized;
  if (readOnly) {
    const { rows } = await pool.query(
      "SELECT data FROM imec_2027_state WHERE id=1",
    );
    return fn(rows[0].data);
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '15s'");
    const { rows } = await client.query(
      "SELECT data FROM imec_2027_state WHERE id=1 FOR UPDATE",
    );
    const data = rows[0].data;
    data.posters ??= [];
    data.dashboards ??= [];
    data.rubrics.dashboard ??= defaultDashboardRubric();
    data.rubrics.poster ??= freshState().rubrics.poster;
    const result = await fn(data);
    await client.query("UPDATE imec_2027_state SET data=$1::jsonb WHERE id=1", [
      JSON.stringify(data),
    ]);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
