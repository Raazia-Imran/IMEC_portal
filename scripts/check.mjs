import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
for (const file of [
  "api/portal.js",
  "lib/domain.js",
  "lib/workbook.js",
  "lib/store.js",
  "lib/relational.js",
  "scripts/migrate-relational.mjs",
  "scripts/check-relational.mjs",
  "public/app.js",
  "server.mjs",
]) {
  const result = spawnSync(process.execPath, ["--check", file], {
    stdio: "inherit",
  });
  if (result.status) process.exit(result.status);
}
for (const file of ["package.json", "vercel.json"])
  JSON.parse(await readFile(file, "utf8"));
console.log("JavaScript syntax and deployment configuration passed.");
