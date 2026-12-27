import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../api/portal.js";
process.env.DEV_MEMORY = "true";
process.env.SETUP_TOKEN = "only-used-in-unit-test";
const origin = "http://localhost:4180";
async function send(body, auth = {}, status = 200) {
  const response = await handle(
    new Request(origin + "/api/portal", {
      method: body ? "POST" : "GET",
      headers: {
        origin,
        "Content-Type": "application/json",
        cookie: auth.cookie || "",
        "X-CSRF-Token": auth.csrf || "",
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  const result = await response.json();
  assert.equal(response.status, status, result.error);
  return {
    ...result,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}
const password = "unit-test-fixture";
async function login(username) {
  const { cookie } = await send({ action: "login", username, password });
  return { ...(await send(null, { cookie })), cookie };
}
test("three roles, atomic preview, account isolation and password revocation", async () => {
  await send({
    action: "setup",
    username: "admin",
    password,
    setupToken: process.env.SETUP_TOKEN,
  });
  const admin = await login("admin");
  const staff = {
    action: "create_user",
    username: "staff",
    password,
    name: "Team member",
  };
  for (const role of ["admin", "evaluator", "dashboard_evaluator", "chair"])
    await send({ ...staff, role }, admin, 400);
  await send({ ...staff, role: "poster_evaluator" }, admin);
  const batch = {
    action: "preview_import",
    type: "posters",
    csv: "code,title\n001,Demo",
  };
  const preview = await send(batch, admin);
  assert.equal((await send(null, admin)).posters.length, 0);
  const commit = {
    ...batch,
    action: "commit_import",
    receipt: preview.report.receipt,
  };
  await send({ ...commit, csv: batch.csv + "\n002,Another" }, admin, 409);
  await send(commit, admin);
  const duplicate = await send(
    { ...batch, csv: batch.csv + "\n002,New" },
    admin,
  );
  assert.equal(duplicate.report.errors.length, 1);
  assert.equal(duplicate.report.receipt, undefined);
  const { posters, users } = await send(null, admin);
  assert.equal(posters.length, 1);
  const id = users[1].id;
  await send(
    { action: "assign", kind: "poster", id: posters[0].id, assigned: [id] },
    admin,
  );
  const previewAction = { action: "preview_staff", id };
  const { view } = await send(previewAction, admin);
  assert.equal(view.posters.length, 1);
  assert.equal(view.posters[0].evaluators, undefined);
  assert.equal(view.user.hash, undefined);
  await send({ action: "activate_staff_accounts" }, admin);
  const evaluator = await login("staff");
  await send(previewAction, evaluator, 403);
  await send(
    {
      action: "score",
      kind: "poster",
      id: posters[0].id,
      levels: [4, 4, 4, 4],
    },
    admin,
    403,
  );
  await send(
    { action: "reset_password", id, password: "another-fixture" },
    admin,
  );
  assert.equal((await send(null, evaluator)).user, null);
  await send({ action: "login", username: "staff", password }, {}, 401);
  await send({
    action: "login",
    username: "staff",
    password: "another-fixture",
  });
});
