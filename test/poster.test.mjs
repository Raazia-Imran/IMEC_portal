import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { handle } from "../api/portal.js";

process.env.DEV_MEMORY = "true";
process.env.SETUP_TOKEN = "local-poster-test";
const origin = "http://localhost:4180";
const password = "test-password-only";

async function request(payload, session = {}) {
  const response = await handle(
    new Request(`${origin}/api/portal`, {
      method: payload ? "POST" : "GET",
      headers: {
        origin,
        "content-type": "application/json",
        cookie: session.cookie ?? "",
        "x-csrf-token": session.csrf ?? "",
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    }),
  );
  return {
    status: response.status,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
    body: await response.json(),
  };
}

async function ok(payload, session) {
  const result = await request(payload, session);
  assert.equal(result.status, 200, result.body.error);
  return result;
}

async function login(username) {
  const { cookie } = await ok({ action: "login", username, password });
  const { body } = await ok(null, { cookie });
  return { cookie, csrf: body.csrf, state: body };
}

test("dashboard, poster and legacy project Excel imports, roles and rankings stay independent", async () => {
  await ok({
    action: "setup",
    setupToken: process.env.SETUP_TOKEN,
    username: "admin",
    password,
  });
  const admin = await login("admin");
  async function importExcel(type, row) {
    const { body } = await ok({ action: "excel_template", type }, admin);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(body.workbook, "base64"));
    workbook.getWorksheet(type).addRow(row);
    const file = {
      type,
      workbook: Buffer.from(await workbook.xlsx.writeBuffer()).toString(
        "base64",
      ),
    };
    const preview = await ok({ ...file, action: "preview_import" }, admin);
    const result = await ok(
      {
        ...file,
        action: "commit_import",
        receipt: preview.body.report.receipt,
      },
      admin,
    );
    assert.deepEqual(result.body.report, { accepted: 1, errors: [] });
  }

  await ok(
    {
      action: "create_user",
      username: "dashboard",
      name: "Dashboard Judge",
      role: "poster_evaluator",
      password,
    },
    admin,
  );
  await importExcel("users", [
    "Project Judge",
    "projectjudge",
    "poster_evaluator",
    password,
  ]);
  await importExcel("users", [
    "Poster Judge",
    "posterjudge",
    "poster_evaluator",
    password,
  ]);
  await importExcel("posters", ["001", "Poster submission"]);
  await importExcel("poster_assignments", ["001", "posterjudge"]);
  await importExcel("poster_rubric", ["Scientific content", 80]);
  await importExcel("dashboards", ["001", "Dashboard submission"]);
  await importExcel("dashboard_assignments", ["001", "dashboard"]);
  await importExcel("dashboard_rubric", ["Dashboard usability", 100]);
  const { body: initial } = await ok(null, admin);
  const [poster] = initial.posters;
  const [dashboardItem] = initial.dashboards;
  const projectJudge = initial.users.find(
    (user) => user.username === "projectjudge",
  );
  const project = {
    action: "save_item",
    kind: "project",
    code: "001",
    title: "Legacy project submission",
  };
  await ok({ ...project, assigned: [projectJudge.id] }, admin);
  await ok(
    {
      action: "create_user",
      username: "unassigned",
      name: "Unassigned Dashboard Judge",
      role: "poster_evaluator",
      password,
    },
    admin,
  );
  await ok({ action: "activate_staff_accounts" }, admin);
  const { state: unassigned } = await login("unassigned");
  assert.deepEqual(unassigned.rubrics, {});
  assert.equal(unassigned.dashboards, undefined);
  const dashboard = await login("dashboard");
  const judge = await login("posterjudge");
  assert.deepEqual(Object.keys(dashboard.state.rubrics), ["dashboard"]);
  assert.deepEqual(Object.keys(judge.state.rubrics), ["poster"]);
  assert.deepEqual(dashboard.state.posters, []);
  assert.equal(judge.state.projects, undefined);
  assert.equal(dashboard.state.projects, undefined);
  assert.deepEqual(
    dashboard.state.dashboards.map((item) => item.id),
    [dashboardItem.id],
  );
  assert.equal(judge.state.dashboards, undefined);
  const legacy = await login("projectjudge");
  assert.deepEqual(Object.keys(legacy.state.rubrics), ["project"]);
  const [projectItem] = legacy.state.projects;
  assert.equal(legacy.state.dashboards, undefined);
  assert.deepEqual(
    judge.state.posters.map((item) => item.id),
    [poster.id],
  );

  const posterScore = {
    action: "score",
    kind: "poster",
    id: poster.id,
    levels: [4],
  };
  const dashboardScore = {
    action: "score",
    kind: "dashboard",
    id: dashboardItem.id,
    levels: [2],
  };
  assert.equal((await request(posterScore, dashboard)).status, 403);
  assert.equal((await request(dashboardScore, judge)).status, 403);
  await ok(posterScore, judge);
  assert.equal((await request(posterScore, judge)).status, 409);
  assert.equal(
    (
      await request(
        {
          action: "rubric",
          kind: "poster",
          criteria: [{ name: "New", max: 100 }],
        },
        admin,
      )
    ).status,
    409,
  );
  await ok(
    { action: "rubric", kind: "project", criteria: initial.rubrics.project },
    admin,
  );
  assert.equal((await request(dashboardScore, legacy)).status, 403);
  await ok(dashboardScore, dashboard);
  await ok(
    {
      action: "score",
      kind: "project",
      id: projectItem.id,
      levels: [3, 3, 3, 3],
    },
    legacy,
  );

  const { body: final } = await ok(null, admin);
  assert.deepEqual(
    final.results.project.map((row) => [row.id, row.average]),
    [[projectItem.id, 75]],
  );
  assert.deepEqual(
    final.results.dashboard.map((row) => [row.id, row.average]),
    [[dashboardItem.id, 50]],
  );
  assert.deepEqual(
    final.results.poster.map((row) => [row.id, row.average]),
    [[poster.id, 80]],
  );
  assert.deepEqual(final.paperRanking, []);
});
