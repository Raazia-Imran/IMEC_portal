import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { handle } from "../api/portal.js";
import { freshState, paperRanking } from "../lib/domain.js";

process.env.DEV_MEMORY = "true";
process.env.SETUP_TOKEN = "local-ranking-test-only";
const origin = "http://127.0.0.1:4180";
async function request(body, session = {}) {
  const response = await handle(
    new Request(origin + "/api/portal", {
      method: body ? "POST" : "GET",
      headers: {
        origin,
        "content-type": "application/json",
        cookie: session.cookie ?? "",
        "x-csrf-token": session.csrf ?? "",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return {
    status: response.status,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
    body: await response.json(),
  };
}
const password = "local-test-password-only";
async function login(username) {
  const { status, cookie } = await request({
    action: "login",
    username,
    password,
  });
  assert.equal(status, 200);
  return { cookie, csrf: (await request(null, { cookie })).body.csrf };
}

test("legacy papers use the locked rubric and mean of chair submissions", () => {
  const state = freshState();
  delete state.reviewerScores;
  state.rubrics.paper = [{ name: "Presentation", max: 20 }];
  state.papers = [{ id: "a", code: "007", title: "Paper" }];
  state.scores = [
    { kind: "paper", item_id: "a", user_id: "chair1", marks: [20] },
    { kind: "paper", item_id: "a", user_id: "chair2", marks: [10] },
  ];
  const [row] = paperRanking(state);
  assert.equal(row.presentationPct, 75);
  assert.equal(row.presentationWeighted, 3.75);
  assert.equal(row.reviewerPct, null);
  assert.equal(row.rank, null);
  state.reviewerScores = [{ item_id: "a", score: 80 }];
  assert.equal(paperRanking(state)[0].reviewerPct, 80);
});

test("admin manual entry and workbook preview/import produce an atomic combined ranking", async () => {
  assert.equal(
    (
      await request({
        action: "setup",
        username: "admin",
        password,
        setupToken: process.env.SETUP_TOKEN,
      })
    ).status,
    200,
  );
  const admin = await login("admin");
  const send = (body) => request(body, admin);
  const state = async () => (await request(null, admin)).body;
  const save = async (body) => assert.equal((await send(body)).status, 200);
  await save({
    action: "create_user",
    username: "session_handler",
    name: "Test Chair",
    role: "session_handler",
    password,
  });
  await save({ action: "activate_staff_accounts" });
  await save({
    action: "rubric",
    kind: "paper",
    criteria: [{ name: "Presentation", max: 40 }],
  });
  const chair = await login("session_handler");
  const chairId = (await state()).users.find(
    (user) => user.role === "session_handler",
  ).id;
  for (const code of ["007", "P2", "P3", "P4"])
    await save({
      action: "save_item",
      kind: "paper",
      title: code,
      code,
      assigned: [chairId],
    });
  for (const [code, level] of [
    ["007", 4],
    ["P2", 3],
    ["P4", 0],
  ]) {
    const id = (await state()).papers.find((paper) => paper.code === code).id;
    assert.equal(
      (
        await request(
          { action: "score", kind: "paper", id, levels: [level] },
          chair,
        )
      ).status,
      200,
    );
  }
  const before = (await state()).scores;
  const manual = {
    action: "save_reviewer_score",
    paper_code: "007",
    reviewer_score: "1",
    reviewer_maximum: "5",
  };
  assert.equal((await request(manual, chair)).status, 403);
  assert.equal((await send({ ...manual, reviewer_score: "" })).status, 400);
  assert.equal((await send({ ...manual, reviewer_score: "101" })).status, 400);
  assert.equal((await send({ ...manual, reviewer_maximum: "0" })).status, 400);
  await save(manual);
  assert.equal((await send(manual)).status, 409);
  assert.equal((await request(null, chair)).body.paperRanking, undefined);

  const type = "reviewer_scores";
  const template = await send({ action: "excel_template", type });
  assert.equal(template.status, 200);
  async function workbook(rows) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(template.body.workbook, "base64"));
    book.getWorksheet(type).addRows(rows);
    return Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  }
  const invalid = await workbook([
    ["P2", 90],
    ["p2", 60],
    ["missing", 40],
    ["P3", { formula: "1+1", result: 2 }],
  ]);
  const failed = await send({
    action: "preview_import",
    type,
    workbook: invalid,
  });
  assert.equal(failed.body.report.accepted, 0);
  assert.equal(failed.body.report.errors.length, 3);
  assert.equal(
    (await state()).paperRanking.find((row) => row.code === "P2").reviewerPct,
    null,
  );

  const valid = await workbook([
    ["p2", 9, 10],
    ["P3", 18, 20],
    ["P4", 0],
  ]);
  const preview = await send({
    action: "preview_import",
    type: "reviewer_scores",
    workbook: valid,
  });
  assert.deepEqual(
    preview.body.report.entries.map((row) => row.maximum),
    [10, 20, 100],
  );
  const legacy = new ExcelJS.Workbook();
  legacy.addWorksheet(type).addRows([
    ["paper_code", "reviewer_score"],
    ["P3", 90],
  ]);
  const legacyPreview = await send({
    action: "preview_import",
    type: "reviewer_scores",
    workbook: Buffer.from(await legacy.xlsx.writeBuffer()).toString("base64"),
  });
  assert.equal(legacyPreview.body.report.entries[0].maximum, 100);
  assert.equal(
    (await state()).paperRanking.find((row) => row.code === "P2").reviewerPct,
    null,
  );
  const importAction = {
    action: "commit_import",
    receipt: preview.body.report.receipt,
    type,
    workbook: valid,
  };
  assert.equal((await request(importAction, chair)).status, 403);
  const imports = await Promise.all([send(importAction), send(importAction)]);
  assert.deepEqual(
    imports.map((result) => result.body.report.accepted).sort(),
    [0, 3],
  );
  const after = await state();
  assert.deepEqual(
    after.paperRanking.map((row) => [row.code, row.rank, row.finalScore]),
    [
      ["P2", 1, 8.25],
      ["007", 2, 6],
      ["P4", 3, 0],
      ["P3", null, null],
    ],
  );
  assert.deepEqual(after.scores, before);
  assert.equal(after.paperRanking[0].presentationWeighted, 3.75);
  assert.equal(after.paperRanking[0].reviewerWeighted, 4.5);
  assert.equal(after.paperRanking[0].reviewerMaximum, 10);
});
