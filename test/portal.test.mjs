import test from "node:test";
import assert from "node:assert/strict";
process.env.DEV_MEMORY = "true";
process.env.SETUP_TOKEN = "test-only-setup-key";
const { handle } = await import("../api/portal.js");
const { freshState, csvRows, importCSV, exportCSV, digest } =
  await import("../lib/domain.js");
const origin = "http://localhost:4180";
let adminCookie,
  adminCSRF,
  chairCookie,
  chairCSRF,
  evaluatorCookie,
  evaluatorCSRF,
  paper,
  project;
async function call(payload, cookie = "", csrf = "", from = origin) {
  const response = await handle(
    new Request(origin + "/api/portal", {
      method: payload ? "POST" : "GET",
      headers: {
        origin: from,
        "content-type": "application/json",
        cookie,
        "x-csrf-token": csrf,
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    }),
  );
  const body = await response.json();
  return {
    status: response.status,
    body,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}
test("complete conference workflow with authorization and concurrent duplicate protection", async () => {
  assert.equal((await call()).body.needsSetup, true);
  assert.equal(
    (
      await call({
        action: "setup",
        username: "admin",
        password: "a-strong-test-password",
        setupToken: "wrong",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call({
        action: "setup",
        username: "admin",
        password: "a-strong-test-password",
        setupToken: process.env.SETUP_TOKEN,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call({
        action: "setup",
        username: "other",
        password: "a-strong-test-password",
        setupToken: process.env.SETUP_TOKEN,
      })
    ).status,
    409,
  );
  const login = await call({
    action: "login",
    username: "admin",
    password: "a-strong-test-password",
  });
  assert.equal(login.status, 200);
  assert.match(login.cookie, /imec_session=/);
  adminCookie = login.cookie;
  let s = (await call(null, adminCookie)).body;
  adminCSRF = s.csrf;
  assert.equal(s.user.role, "admin");
  assert.equal(JSON.stringify(s).includes("scrypt:"), false);
  assert.equal("sessions" in s, false);
  assert.equal(
    (
      await call(
        {
          action: "create_user",
          name: "Rejected",
          username: "rejected",
          password: "good-long-password",
          role: "session_handler",
        },
        adminCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        {
          action: "create_user",
          name: "Rejected",
          username: "rejected",
          password: "good-long-password",
          role: "session_handler",
        },
        adminCookie,
        adminCSRF,
        "https://attacker.example",
      )
    ).status,
    403,
  );
  for (const role of ["session_handler", "poster_evaluator"])
    assert.equal(
      (
        await call(
          {
            action: "create_user",
            name: role,
            username: role,
            password: "good-long-password",
            role,
          },
          adminCookie,
          adminCSRF,
        )
      ).status,
      200,
    );
  s = (await call(null, adminCookie)).body;
  const chair = s.users.find((u) => u.role === "session_handler"),
    evaluator = s.users.find((u) => u.role === "poster_evaluator");
  assert.equal(
    (
      await call(
        {
          action: "save_item",
          kind: "paper",
          title: "Research paper",
          code: "P-001",
          assigned: [evaluator.id],
        },
        adminCookie,
        adminCSRF,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        {
          action: "save_item",
          kind: "paper",
          title: "Research paper",
          code: "P-001",
          assigned: [chair.id],
        },
        adminCookie,
        adminCSRF,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        {
          action: "save_item",
          kind: "project",
          title: "IoT prototype",
          code: "PR-001",
          assigned: [evaluator.id],
        },
        adminCookie,
        adminCSRF,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        {
          action: "save_item",
          kind: "paper",
          title: "Duplicate",
          code: "p-001",
        },
        adminCookie,
        adminCSRF,
      )
    ).status,
    400,
  );
  s = (await call(null, adminCookie)).body;
  paper = s.papers[0];
  project = s.projects[0];
  const { transaction } = await import("../lib/store.js");
  const staleCookie = "imec_session=pre-activation-session";
  await transaction((d) => {
    delete d.staffAccountsActive;
    d.sessions.push({
      hash: digest("pre-activation-session"),
      uid: chair.id,
      csrf: "old-token",
      expires: Date.now() + 60000,
    });
  });
  assert.equal((await call(null, adminCookie)).body.staffAccountsActive, false);
  assert.equal((await call(null, staleCookie)).body.user, null);
  assert.equal((await call(null, staleCookie)).body.csrf, undefined);
  assert.equal(
    (
      await call(
        { action: "score", kind: "paper", id: paper.id, levels: [4, 4, 4, 4] },
        staleCookie,
        "old-token",
      )
    ).status,
    401,
  );
  for (const username of ["session_handler", "poster_evaluator"]) {
    const held = await call({
      action: "login",
      username,
      password: "good-long-password",
    });
    assert.equal(held.status, 403);
    assert.equal(held.cookie, undefined);
    assert.match(held.body.error, /inactive/);
  }
  const activation = { action: "activate_staff_accounts" };
  assert.equal((await call(activation, adminCookie)).status, 403);
  assert.equal(
    (await call(activation, adminCookie, adminCSRF, "https://attacker.example"))
      .status,
    403,
  );
  assert.equal((await call(activation, adminCookie, adminCSRF)).status, 200);
  assert.equal((await call(null, adminCookie)).body.staffAccountsActive, true);
  assert.equal((await call(null, staleCookie)).body.user, null);
  chairCookie = (
    await call({
      action: "login",
      username: "session_handler",
      password: "good-long-password",
    })
  ).cookie;
  const c = (await call(null, chairCookie)).body;
  chairCSRF = c.csrf;
  assert.equal(c.papers.length, 1);
  assert.equal("projects" in c, false);
  assert.equal("users" in c, false);
  assert.equal(
    (
      await call(
        { action: "create_user", name: "Not allowed" },
        chairCookie,
        chairCSRF,
      )
    ).status,
    403,
  );
  assert.equal((await call(activation, chairCookie, chairCSRF)).status, 403);
  assert.equal((await call(activation, adminCookie, adminCSRF)).status, 200);
  assert.equal(
    (await call(null, chairCookie)).body.user.role,
    "session_handler",
  );
  assert.equal(
    (
      await call(
        {
          action: "score",
          kind: "project",
          id: project.id,
          levels: [4, 4, 4, 4],
        },
        chairCookie,
        chairCSRF,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        { action: "score", kind: "paper", id: paper.id, levels: [5, 4, 4, 4] },
        chairCookie,
        chairCSRF,
      )
    ).status,
    400,
  );
  const submissions = await Promise.all(
    [1, 2].map(() =>
      call(
        {
          action: "score",
          kind: "paper",
          id: paper.id,
          levels: [4, 3, 2, 1],
          remarks: "Good presentation",
        },
        chairCookie,
        chairCSRF,
      ),
    ),
  );
  assert.deepEqual(submissions.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (
      await call(
        {
          action: "rubric",
          kind: "paper",
          criteria: [{ name: "Changed", max: 1 }],
        },
        adminCookie,
        adminCSRF,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await call(
        { action: "assign", kind: "paper", id: paper.id, assigned: [] },
        adminCookie,
        adminCSRF,
      )
    ).status,
    400,
  );
  evaluatorCookie = (
    await call({
      action: "login",
      username: "poster_evaluator",
      password: "good-long-password",
    })
  ).cookie;
  evaluatorCSRF = (await call(null, evaluatorCookie)).body.csrf;
  assert.equal(
    (
      await call(
        {
          action: "score",
          kind: "project",
          id: project.id,
          levels: [4, 4, 3, 2],
        },
        evaluatorCookie,
        evaluatorCSRF,
      )
    ).status,
    200,
  );
  s = (await call(null, adminCookie)).body;
  assert.equal(s.results.paper[0].average, 67.5);
  assert.equal(s.results.project[0].average, 81.25);
  assert.equal(s.scores.length, 2);
  const deactivation = { action: "deactivate_staff_accounts" };
  assert.equal(
    (await call(deactivation, evaluatorCookie, evaluatorCSRF)).status,
    403,
  );
  assert.equal((await call(deactivation, adminCookie)).status, 403);
  assert.equal(
    (
      await call(
        deactivation,
        adminCookie,
        adminCSRF,
        "https://attacker.example",
      )
    ).status,
    403,
  );
  assert.equal((await call(deactivation, adminCookie, adminCSRF)).status, 200);
  assert.equal((await call(deactivation, adminCookie, adminCSRF)).status, 200);
  const inactive = (await call(null, adminCookie)).body;
  assert.equal(inactive.staffAccountsActive, false);
  assert.equal(inactive.user.role, "admin");
  for (const key of ["users", "papers", "projects", "scores", "rubrics"])
    assert.deepEqual(inactive[key], s[key]);
  const oldChair = chairCookie,
    oldEvaluator = evaluatorCookie;
  assert.equal((await call(null, oldChair)).body.user, null);
  assert.equal((await call(null, oldEvaluator)).body.user, null);
  assert.equal(
    (
      await call(
        {
          action: "score",
          kind: "project",
          id: project.id,
          levels: [4, 4, 4, 4],
        },
        oldEvaluator,
        evaluatorCSRF,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await call({
        action: "login",
        username: "session_handler",
        password: "good-long-password",
      })
    ).status,
    403,
  );
  assert.equal((await call(activation, adminCookie, adminCSRF)).status, 200);
  assert.equal((await call(null, oldChair)).body.user, null);
  assert.equal((await call(null, oldEvaluator)).body.user, null);
  chairCookie = (
    await call({
      action: "login",
      username: "session_handler",
      password: "good-long-password",
    })
  ).cookie;
  const reopenedChair = (await call(null, chairCookie)).body;
  chairCSRF = reopenedChair.csrf;
  assert.equal(reopenedChair.papers[0].id, paper.id);
  assert.equal(reopenedChair.scores.length, 1);
  evaluatorCookie = (
    await call({
      action: "login",
      username: "poster_evaluator",
      password: "good-long-password",
    })
  ).cookie;
  evaluatorCSRF = (await call(null, evaluatorCookie)).body.csrf;
  assert.equal(
    (await call({ action: "logout" }, chairCookie, chairCSRF)).status,
    200,
  );
  assert.equal((await call(null, chairCookie)).body.user, null);
});
test("CSV supports quoted commas, newlines, partial errors, duplicate checks, rubric locking and formula escaping", () => {
  const d = freshState();
  assert.deepEqual(csvRows('code,title\r\nP1,"A, B"\r\nP2,"Line 1\nLine 2"'), [
    ["code", "title"],
    ["P1", "A, B"],
    ["P2", "Line 1\nLine 2"],
  ]);
  assert.throws(() => csvRows('code,title\nP1,"bad'));
  const report = importCSV(d, {
    type: "papers",
    csv: 'code,title\nP1,"A, B"\nP1,Duplicate\nP2,Second\n,Missing code',
  });
  assert.equal(report.accepted, 2);
  assert.equal(report.errors.length, 2);
  assert.equal(d.papers.length, 2);
  assert.throws(() =>
    importCSV(d, { type: "paper_rubric", csv: "wrong,header\na,1" }),
  );
  assert.equal(
    importCSV(d, {
      type: "paper_rubric",
      csv: "criterion,maximum\nQuality,50\nInvalid,-1\nCommunication,50",
    }).accepted,
    2,
  );
  assert.equal(d.rubrics.paper.length, 2);
  d.scores.push({ kind: "paper" });
  const before = JSON.stringify(d.rubrics.paper);
  assert.equal(
    importCSV(d, {
      type: "paper_rubric",
      csv: "criterion,maximum\nChanged,100",
    }).accepted,
    0,
  );
  assert.equal(JSON.stringify(d.rubrics.paper), before);
  assert.match(exportCSV([['=HYPERLINK("bad")', "Normal"]]), /^"'=HYPERLINK/);
});
test("login throttles repeated invalid credentials without returning account details", async () => {
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await call({
          action: "login",
          username: "unknown",
          password: "invalid-password",
        })
      ).status,
      401,
    );
  assert.equal(
    (
      await call({
        action: "login",
        username: "unknown",
        password: "invalid-password",
      })
    ).status,
    429,
  );
});

test("Excel download and imports preserve the administrator workflow", async () => {
  const { default: ExcelJS } = await import("exceljs");
  const { templates } = await import("../lib/domain.js");
  const { excelRows } = await import("../lib/workbook.js");
  const send = (p) => call(p, adminCookie, adminCSRF);
  const open = async (type) => {
    const response = await send({ action: "excel_template", type });
    assert.equal(response.status, 200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(response.body.workbook, "base64"));
    assert.equal(book.worksheets.length, 1);
    const sheet = book.getWorksheet(type);
    assert.deepEqual(sheet.getRow(1).values.slice(1), templates[type]);
    return { book, sheet };
  };
  const pack = async (book) =>
    Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
  const upload = async (type, book) => {
    const input = { type, workbook: await pack(book) };
    const preview = await send({ ...input, action: "preview_import" });
    if (!preview.body.report?.receipt) return preview;
    return send({
      ...input,
      action: "commit_import",
      receipt: preview.body.report.receipt,
    });
  };
  assert.equal(
    (await call({ action: "excel_template", type: "papers" })).status,
    401,
  );
  assert.equal(
    (
      await call(
        { action: "excel_template", type: "papers" },
        evaluatorCookie,
        evaluatorCSRF,
      )
    ).status,
    403,
  );
  assert.equal(
    (await call({ action: "preview_import", type: "papers" }, adminCookie))
      .status,
    403,
  );
  assert.equal(
    (
      await call(
        { action: "preview_import", type: "papers" },
        adminCookie,
        adminCSRF,
        "https://attacker.example",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        { action: "preview_import", type: "papers" },
        evaluatorCookie,
        evaluatorCSRF,
      )
    ).status,
    403,
  );
  assert.equal(
    (await send({ action: "excel_template", type: "constructor" })).status,
    400,
  );
  assert.equal(
    (await send({ action: "preview_import", type: "papers", workbook: "AAAA" }))
      .status,
    400,
  );
  await assert.rejects(
    excelRows("papers", Buffer.alloc(1048577).toString("base64")),
    /Invalid Excel upload|1 MB/,
  );

  const { default: JSZip } = await import("jszip");
  const oversized = await JSZip.loadAsync(
    Buffer.from(
      (await send({ action: "excel_template", type: "papers" })).body.workbook,
      "base64",
    ),
  );
  oversized.file("xl/oversized.xml", Buffer.alloc(8 * 1048576, 65));
  const compressed = await oversized.generateAsync({
    type: "base64",
    compression: "DEFLATE",
  });
  await assert.rejects(
    excelRows("papers", compressed),
    /Could not read this workbook/,
  );
  oversized.remove("xl/oversized.xml");
  oversized.file("xl/vbaProject.bin", "blocked");
  await assert.rejects(
    excelRows("papers", await oversized.generateAsync({ type: "base64" })),
    /Could not read this workbook/,
  );

  const papers = await open("papers");
  assert.equal(papers.sheet.getColumn(1).numFmt, "@");
  assert.equal((await upload("papers", papers.book)).status, 400);
  papers.sheet.getRow(2).values = ["0007", "A, B\nSecond line"];
  papers.sheet.getRow(4).values = ["0007", "Duplicate"];
  papers.sheet.getRow(5).values = [
    "EXCEL-FORMULA",
    { formula: "1+1", result: 2 },
  ];
  papers.sheet.getRow(6).values = ["EXCEL-EXTRA", "Extra column", "Unexpected"];
  papers.sheet.getRow(7).values = [
    "EXCEL-OK",
    { richText: [{ text: "Rich " }, { text: "text" }] },
  ];
  assert.equal((await upload("projects", papers.book)).status, 400);
  const paperResult = await upload("papers", papers.book);
  assert.equal(paperResult.status, 200, JSON.stringify(paperResult.body));
  assert.equal(paperResult.body.report.accepted, 0);
  assert.deepEqual(
    paperResult.body.report.errors.map((error) => error.split(":")[0]),
    ["Row 4", "Row 5", "Row 6"],
  );
  let current = (await call(null, adminCookie)).body;
  assert.equal(
    current.papers.some((item) => item.code === "0007"),
    false,
  );
  for (const n of [4, 5, 6]) papers.sheet.getRow(n).values = [];
  assert.equal((await upload("papers", papers.book)).body.report.accepted, 2);
  current = (await call(null, adminCookie)).body;
  assert.equal(
    current.papers.find((item) => item.code === "0007").title,
    "A, B\nSecond line",
  );
  assert.equal(
    current.papers.find((item) => item.code === "EXCEL-OK").title,
    "Rich text",
  );
  papers.sheet.getCell("A1").value = "bad header";
  assert.equal((await upload("papers", papers.book)).status, 400);
  for (let number = 10; number <= 2011; number++)
    papers.sheet.getRow(number).values = ["overflow", "title"];
  papers.sheet.getCell("A1").value = "code";
  assert.match((await upload("papers", papers.book)).body.error, /2,000/);

  const examples = {
    users: [
      "New Chair",
      "excel_chair",
      "session_handler",
      "strong-excel-password",
    ],
    projects: ["EXCEL-PROJ", "Excel project", "course"],
    paper_assignments: ["0007", "excel_chair"],
    project_assignments: ["EXCEL-PROJ", "poster_evaluator"],
    paper_rubric: ["Quality", 12.5],
    project_rubric: ["Quality", 12.5],
  };
  for (const [type, values] of Object.entries(examples)) {
    const { book, sheet } = await open(type);
    sheet.addRow(values);
    const response = await upload(type, book);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    if (type.endsWith("_rubric"))
      assert.match(response.body.report.errors[0], /locked/);
    else assert.deepEqual(response.body.report, { accepted: 1, errors: [] });
  }
  for (const [type, category] of [
    ["lab_projects", "lab"],
    ["course_projects", "course"],
  ]) {
    const { book, sheet } = await open(type);
    sheet.addRow(["EXCEL-" + category, "Category-specific Excel project"]);
    assert.deepEqual((await upload(type, book)).body.report, {
      accepted: 1,
      errors: [],
    });
    const view = (await call(null, adminCookie)).body;
    assert.equal(
      view.projects.find((item) => item.code === "EXCEL-" + category).category,
      category,
    );
  }
  const { book: legacyProjects, sheet: legacySheet } = await open("projects");
  legacySheet.getCell("C1").value = null;
  legacySheet.addRow(["OLD-TEMPLATE", "Legacy Excel project"]);
  assert.deepEqual((await upload("projects", legacyProjects)).body.report, {
    accepted: 1,
    errors: [],
  });
  const courseRubric = await open("course_project_rubric");
  courseRubric.sheet.addRow(["Course outcomes", 35]);
  assert.deepEqual(
    (await upload("course_project_rubric", courseRubric.book)).body.report,
    { accepted: 1, errors: [] },
  );
  current = (await call(null, adminCookie)).body;
  assert.equal(
    current.projects.find((item) => item.code === "EXCEL-PROJ").category,
    "course",
  );
  assert.equal(
    current.projects.find((item) => item.code === "OLD-TEMPLATE").category,
    "lab",
  );
  assert.equal(current.rubrics.course_project[0].name, "Course outcomes");
  assert.equal(
    current.papers.find((item) => item.code === "0007").chairs[0],
    current.users.find((user) => user.username === "excel_chair").id,
  );
  assert.equal(
    current.projects.find((item) => item.code === "EXCEL-PROJ").evaluators
      .length,
    1,
  );
  const users = await open("users");
  for (let number = 2; number <= 52; number++)
    users.sheet.getRow(number).values = examples.users;
  assert.match((await upload("users", users.book)).body.error, /at most 50/);
  const rubric = await open("paper_rubric");
  rubric.sheet.addRow(["Quality", 12.5]);
  const { importRows } = await import("../lib/domain.js");
  const d = freshState();
  assert.equal(
    importRows(
      d,
      "paper_rubric",
      await excelRows("paper_rubric", await pack(rubric.book)),
    ).accepted,
    1,
  );
  assert.equal(d.rubrics.paper[0].max, 12.5);
});

test("handover still requires the admin password and retains the current administrator", async () => {
  const reset = {
    action: "prepare_handover",
    confirmation: "PREPARE FOR HANDOVER",
    password: "a-strong-test-password",
  };
  assert.equal((await call(reset, evaluatorCookie, evaluatorCSRF)).status, 403);
  assert.equal((await call(reset, adminCookie)).status, 403);
  assert.equal(
    (await call({ ...reset, confirmation: "prepare" }, adminCookie, adminCSRF))
      .status,
    400,
  );
  assert.equal(
    (
      await call(
        { ...reset, password: "incorrect-password" },
        adminCookie,
        adminCSRF,
      )
    ).status,
    403,
  );
  assert.ok((await call(null, adminCookie)).body.papers.length);
  assert.equal((await call(reset, adminCookie, adminCSRF)).status, 200);
  const state = (await call(null, adminCookie)).body;
  assert.equal(state.user.username, "admin");
  assert.equal(state.users.length, 1);
  assert.equal(state.staffAccountsActive, false);
  for (const collection of ["papers", "projects", "scores"])
    assert.equal(state[collection].length, 0);
  assert.deepEqual(state.rubrics, freshState().rubrics);
  assert.equal((await call(null, evaluatorCookie)).body.user, null);
});

test("lab and course scoring, rubric locks and award reveals are independent", async () => {
  const { addItem, assignItem, publicState, saveRubric, submitScore } =
    await import("../lib/domain.js");
  const { readFile } = await import("node:fs/promises");
  const { createContext, runInContext } = await import("node:vm");
  const d = freshState();
  const admin = { id: "admin", role: "admin" };
  const judge = { id: "judge", role: "poster_evaluator" };
  d.users.push(admin, judge);
  delete d.rubrics.course_project;
  saveRubric(d, {
    kind: "project",
    criteria: [{ name: "Lab prototype", max: 60 }],
  });
  assert.equal(
    importCSV(d, { type: "projects", csv: "code,title\nL1,Lab entry" })
      .accepted,
    1,
  );
  const lab = d.projects[0];
  delete lab.category;
  assignItem(d, { kind: "project", id: lab.id, assigned: [judge.id] });
  submitScore(d, { kind: "project", id: lab.id, levels: [3] }, judge);
  assert.throws(
    () =>
      saveRubric(d, { kind: "project", criteria: [{ name: "New", max: 90 }] }),
    /locked/,
  );
  assert.equal(
    importCSV(d, {
      type: "course_project_rubric",
      csv: "criterion,maximum\nCourse outcomes,80\nDocumentation,20",
    }).accepted,
    2,
  );
  assert.equal(
    importCSV(d, {
      type: "projects",
      csv: "code,title,category\nC1,Course entry,course\nC2,Bad entry,wrong",
    }).accepted,
    1,
  );
  const course = d.projects[1];
  assignItem(d, {
    kind: "project",
    id: course.id,
    assigned: [judge.id],
    category: "lab",
  });
  assignItem(d, {
    kind: "project",
    id: course.id,
    assigned: [judge.id],
    category: "course",
  });
  assert.throws(
    () =>
      addItem(d, {
        kind: "project",
        code: "X",
        title: "Bad",
        category: "unknown",
      }),
    /Choose Lab/,
  );
  assert.throws(
    () =>
      submitScore(
        d,
        { kind: "project", id: course.id, category: "lab", levels: [4] },
        judge,
      ),
    /changed/,
  );
  assert.throws(
    () =>
      submitScore(
        d,
        { kind: "project", id: course.id, category: "course", levels: [4] },
        judge,
      ),
    /every criterion/,
  );
  submitScore(
    d,
    { kind: "project", id: course.id, category: "course", levels: [4, 2] },
    judge,
  );
  assert.throws(
    () =>
      assignItem(d, {
        kind: "project",
        id: course.id,
        assigned: [judge.id],
        category: "lab",
      }),
    /after this project has been evaluated/,
  );
  assert.throws(
    () =>
      saveRubric(d, {
        kind: "course_project",
        criteria: [{ name: "New", max: 90 }],
      }),
    /locked/,
  );
  const view = publicState(d, admin);
  assert.deepEqual(
    view.results.project.map((r) => [r.category, r.average]),
    [
      ["course", 90],
      ["lab", 45],
    ],
  );

  const ui = await readFile(
    new URL("../public/app.js", import.meta.url),
    "utf8",
  );
  const context = createContext({
    URL,
    location: { href: "http://localhost/" },
    view,
    document: { querySelector: () => null, addEventListener() {} },
    window: { addEventListener() {} },
    fetch: () => new Promise(() => {}),
  });
  runInContext(ui, context);
  for (const [type, category] of [
    ["lab_projects", "lab"],
    ["course_projects", "course"],
  ]) {
    const report = importCSV(d, {
      type,
      csv: "code,title\nCSV-" + category + ",Category-specific CSV project",
    });
    assert.deepEqual(report, { accepted: 1, errors: [] });
    assert.equal(
      d.projects.find((item) => item.code === "CSV-" + category).category,
      category,
    );
    context.importType = type;
    context.categoryKey = category;
    const bulkPage = runInContext("bulkType=importType; bulk()", context);
    const categoryName = runInContext(
      "projectCategories[categoryKey]",
      context,
    );
    assert.ok(bulkPage.includes("Every row goes into " + categoryName + "."));
    assert.ok(bulkPage.includes("Columns: code, title."));
    assert.ok(bulkPage.includes(categoryName + " rubric"));
  }

  const labReveal = runInContext(
    "state=view; awardKind='project'; revealed.project=1; results()",
    context,
  );
  assert.match(labReveal, /Lab entry/);
  assert.match(labReveal, /45\.00<small> \/ 60/);
  assert.doesNotMatch(labReveal, /Course entry/);
  const courseReveal = runInContext(
    "awardKind='course_project'; revealed.course_project=1; results()",
    context,
  );
  assert.match(courseReveal, /Course entry/);
  assert.match(courseReveal, /90\.00<small> \/ 100/);
  assert.doesNotMatch(courseReveal, /Lab entry/);
  const judgeView = publicState({ ...d, scores: [] }, judge);
  context.judgeView = judgeView;
  const courseForm = runInContext(
    "state=judgeView; location.href='http://localhost/?item='+state.projects[1].id; evaluation()",
    context,
  );
  assert.match(courseForm, /Course outcomes/);
  assert.match(courseForm, /Documentation/);
  assert.doesNotMatch(courseForm, /Lab prototype/);
});
