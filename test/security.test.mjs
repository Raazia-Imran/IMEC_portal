import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle } from "../api/portal.js";
process.env.DEV_MEMORY = "true";
const url = "http://localhost:4180/api/portal";

test("account sign-in throttling works across network addresses and API responses cannot be cached", async () => {
  const login = { action: "login", username: "Account-A", password: "incorrect-password" };
  const send = (payload, ip) => handle(new Request(url, {
    method: "POST",
    headers: {origin: "http://localhost:4180", "content-type": "application/json", "x-forwarded-for": ip},
    body: JSON.stringify(payload),
  }));
  for (let i = 0; i < 10; i++) {
    const response = await send(login, "192.0.2." + (i + 1));
    assert.equal(response.status, 401);
    assert.match(response.headers.get("cache-control"), /no-store/);
  }
  assert.equal((await send({...login, username: " account-a "}, "192.0.2.20")).status, 429);
  assert.equal((await send({...login, username: "different-account"}, "192.0.2.20")).status, 401);
  const response = await handle(new Request(url));
  assert.match(response.headers.get("cache-control"), /private, no-store/);
});
test("deployment prohibits inline scripts, plugins, frames and cross-origin connections; branding remains local", () => {
  const config = JSON.parse(readFileSync("vercel.json","utf8"));
  const headers = Object.fromEntries(config.headers[0].headers.map(h=>[h.key,h.value]));
  const csp = headers["Content-Security-Policy"];
  for (const directive of ["default-src 'none'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "connect-src 'self'"])
    assert.ok(csp.includes(directive));
  assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.match(headers["Strict-Transport-Security"], /max-age=31536000/);
  const html = readFileSync("public/index.html","utf8");
  assert.match(html,/og:image.*https:\/\/imecportal\.vercel\.app\/brand\/og-banner\.png/);
  assert.match(html,/rel="icon".*\/brand\/favicon\.ico/);
  assert.equal(readFileSync("public/brand/og-banner.png").readUInt32BE(16),1200);
  assert.equal(readFileSync("public/brand/og-banner.png").readUInt32BE(20),630);
});
