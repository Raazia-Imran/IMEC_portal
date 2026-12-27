const app = document.querySelector("#app"),
  account = document.querySelector("#account");
let bulkType = "users",
  queue = "poster",
  offset = 0,
  query = "";
let state = null,
  page = new URL(location.href).searchParams.get("page") || "home",
  awardKind = "poster",
  revealed = {
    paper: 0,
    project: 0,
    course_project: 0,
    dashboard: 0,
    poster: 0,
  },
  editor = {};
const levels = ["Poor", "Average", "Good", "Very Good", "Excellent"],
  defaults = [
    "Does not demonstrate the criterion",
    "Limited evidence of the criterion",
    "Meets basic expectations",
    "Strong performance with minor gaps",
    "Exceptional, thorough performance",
  ];
const htmlText = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
const plural = (k) => k + "s",
  target = (k) => (k === "paper" ? "chairs" : "evaluators"),
  staffRole = (k) => (k === "paper" ? "session_handler" : "poster_evaluator"),
  roleName = (r) =>
    ({
      admin: "Administrator",
      session_handler: "Session Handler",
      poster_evaluator: "Poster Evaluator",
    })[r];
const projectCategories = {
  lab: "Lab projects",
  course: "Exhibition projects",
};
const awardLabels = {
  project: projectCategories.lab,
  course_project: projectCategories.course,
  dashboard: "Dashboard",
  poster: "Poster",
  paper: "Combined paper ranking",
};
const projectRubric = (item) =>
  item.category === "course" ? "course_project" : "project";
const categorySelect = (category = "") =>
  `<label>Category<select name="category" required><option value="">Select a category</option>${Object.entries(
    projectCategories,
  )
    .map(([key, label]) => categoryOption(key, category, label))
    .join("")}</select></label>`;
function awardRows(kind) {
  if (kind === "paper") return state.paperRanking;
  const rows =
    kind === "project" || kind === "course_project"
      ? state.results.project.filter((item) => projectRubric(item) === kind)
      : state.results[kind];
  let rank = 0;
  return rows.map((row, index) => {
    if (row.average !== rows[index - 1]?.average) rank = index + 1;
    return {
      ...row,
      rank: row.complete ? rank : null,
    };
  });
}
const templates = {
  dashboards: ["code", "title"],
  dashboard_assignments: ["dashboard_code", "evaluator_username"],
  dashboard_rubric: ["criterion", "maximum"],
  posters: ["code", "title"],
  poster_assignments: ["poster_code", "evaluator_username"],
  poster_rubric: ["criterion", "maximum"],
  reviewer_scores: [
    "paper_code",
    "reviewer_score",
    "reviewer_maximum",
    "reviewer_id",
  ],
  users: ["name", "username", "role", "password"],
  papers: ["code", "title"],
  projects: ["code", "title", "category"],
  lab_projects: ["code", "title"],
  course_projects: ["code", "title"],
  paper_assignments: ["paper_code", "chair_username"],
  project_assignments: ["project_code", "evaluator_username"],
  paper_rubric: ["criterion", "maximum"],
  project_rubric: ["criterion", "maximum"],
  course_project_rubric: ["criterion", "maximum"],
};
const input = (name, label, type = "text", extra = "") =>
  `<label>${label}<input name="${name}" type="${type}" required ${extra}></label>`;
const heading = (title, sub) =>
  `<div class="page-heading"><div><span class="eyebrow">CONFERENCE WORKSPACE</span><h1>${title}</h1><p>${sub}</p></div><span class="live-tag">15–16 Jan 2027</span></div>`;
const empty = (text) =>
  `<div class="empty"><h3>Nothing here yet</h3><p>${text}</p></div>`;
function notify(message, error = false) {
  const n = document.querySelector("#notice");
  n.textContent = message;
  n.className = error ? "visible error" : "visible";
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => (n.className = ""), 3500);
}
async function api(payload) {
  const response = await fetch("/api/portal", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": state?.csrf || "",
    },
    body: JSON.stringify(payload),
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(
      "The server returned an unexpected response. Please retry.",
    );
  }
  if (response.status === 401 && state?.user) await load();
  if (!response.ok) throw new Error(body.error || "Request failed.");
  return body;
}
async function load() {
  try {
    const res = await fetch("/api/portal", {
        cache: "no-store",
      }),
      body = await res.json();
    if (!res.ok) throw new Error(body.error);
    state = body;
    editor = {};
    render();
  } catch (e) {
    app.innerHTML = `<section class="panel narrow"><span class="eyebrow">CONNECTION NEEDED</span><h1>Let's connect your portal</h1><p>${htmlText(e.message)}</p><p>Your conference workspace needs its database connection before sign-in can open.</p><button data-act="retry">Try again</button></section>`;
  } finally {
    app.setAttribute("aria-busy", "false");
  }
}
function welcome() {
  const blades = Array.from(
    {
      length: 30,
    },
    (_, i) =>
      `<path transform="rotate(${12 * i} 200 200)" d="M200 148 Q219 82 295 64 Q242 91 219 151Z"/>`,
  ).join("");
  return `<section class="blueprint">
 <div class="edition">16th International Mechanical<br>Engineering Conference</div>
 <svg viewBox="0 0 400 400" aria-hidden="true" fill="none" stroke="currentColor">
 <circle cx="200" cy="200" r="188" stroke-dasharray="1 5" stroke-width="9"/><circle cx="200" cy="200" r="175"/>
 <path d="M0 200h400M200 0v400" stroke-dasharray="3 5"/><circle cx="200" cy="200" r="52"/>
 <g class="rotor">${blades}</g><circle cx="200" cy="200" r="39" stroke-width="6" stroke-dasharray="1 3"/><circle cx="200" cy="200" r="26"/></svg>
 <div class="caption"><span>15–16 January 2027</span><h1>IMEC <em>2027</em></h1><p>Engineering the Intelligent Energy Transition</p></div></section>`;
}
function render() {
  account.innerHTML = state.user
    ? `<div class="account"><div><b>${htmlText(state.user.name)}</b><small>${roleName(state.user.role)}</small></div><button class="quiet" data-act="logout">Sign out</button></div>`
    : "";
  let html = state.localDemo
    ? '<div class="demo">Local testing mode | Data resets when the server restarts.</div>'
    : "";
  if (!state.user) {
    app.innerHTML = html + loginPanel();
    return;
  }
  if (state.user.role !== "admin") {
    app.innerHTML = html + evaluation();
    return;
  }
  renderAdmin(html);
}
function loginPanel() {
  return (
    '<div class="login">' +
    welcome() +
    `<section class="panel narrow"><span class="eyebrow">${state.needsSetup ? "GET STARTED" : "STAFF ACCESS"}</span><h2>${state.needsSetup ? "Create your administrator" : "Sign in"}</h2><p>${state.needsSetup ? "Use your deployment setup key to initialize this portal." : "Use the credentials issued to you for IMEC 2027."}</p><form data-action="${state.needsSetup ? "setup" : "login"}">${state.needsSetup ? input("setupToken", "Deployment setup key", "password", 'autocomplete="off"') : ""}${input("username", "Username", "text", 'minlength="3" maxlength="80" autocomplete="username"')}${input("password", "Password", "password", loginAttributes())}<button class="wide">${state.needsSetup ? "Create administrator" : "Sign in"}</button><p class="form-error" role="alert"></p></form><div class="secure-note">Need access? Contact the conference administrator.</div></section></div>`
  );
}
function renderAdmin(html) {
  const pages = [
    ["home", "Dashboard"],
    ["users", "Users"],
    ["papers", "Papers"],
    ["posters", "Posters"],
    ["projects", "Projects"],
    ["dashboards", "Dashboards"],
    ["bulk", "Bulk Upload"],
    ["rubrics", "Rubrics"],
    ["results", "Results"],
  ];
  if (!pages.some((p) => p[0] === page)) page = "home";
  html += `<nav class="module-nav" aria-label="Administration">${pages.map(([id, name]) => moduleLink(id, name)).join("")}</nav>`;
  if (page === "home") html += dashboard();
  if (page === "users") html += users();
  if (["papers", "projects", "dashboards", "posters"].includes(page))
    html += items(page.slice(0, -1));
  if (page === "rubrics") html += rubrics();
  if (page === "bulk") html += bulk();
  if (page === "results") html += results();
  app.innerHTML = html;
}
function dashboardContent() {
  const stats = [
    ["Papers", state.papers.length],
    ["Posters", state.posters.length],
    ["Evaluations", state.scores.length],
    ["Ranked papers", state.paperRanking.filter((r) => r.rank !== null).length],
  ];
  const tasks = [
    [
      "bulk",
      "Bulk upload",
      "Import staff, submissions, assignments and scores from CSV or Excel.",
    ],
    ["users", "People & access", "Create accounts or reset a staff password."],
    ["papers", "Session handling", "Assign papers and record reviewer scores."],
    [
      "posters",
      "Poster evaluations",
      "Assign up to three evaluators per poster.",
    ],
    ["rubrics", "Scoring rubrics", "Set criteria before evaluations begin."],
    [
      "results",
      "Results & awards",
      "Review rankings, export CSVs and present awards.",
    ],
  ];
  return (
    heading(
      "Conference overview",
      "NED University of Engineering & Technology · Karachi",
    ) +
    `<div class="stats">${stats.map(([name, n]) => statistic(n, name)).join("")}</div>` +
    staffAccessPanel() +
    `<div class="module-cards">${tasks.map(([id, title, desc], i) => toolkitLink(id, i, title, desc)).join("")}</div><p class="help">Optional project and dashboard tracks use Poster Evaluator accounts. Each assignment is separate.</p>`
  );
}
function users() {
  return (
    heading(
      "People & roles",
      "Give each person access to the work assigned to them.",
    ) +
    `<div class="columns"><section class="panel"><h2>Create an account</h2><form data-action="create_user">${input("name", "Full name", "text", 'maxlength="120"')}${input("username", "Username", "text", 'minlength="3" maxlength="80" autocomplete="off"')}${input("password", "Password", "password", 'minlength="12" maxlength="256" autocomplete="new-password"')}<label>Role<select name="role"><option value="session_handler">Session Handler</option><option value="poster_evaluator">Poster Evaluator</option></select></label><p class="help">Use at least 12 characters. Share credentials privately with the account holder.</p><button>Create account</button><p class="form-error" role="alert"></p></form></section><section class="panel"><h2>Conference team <span class="pill">${state.users.length}</span></h2>${state.users.map((u) => teamMember(u)).join("")}</section></div>`
  );
}
function staffChecks(kind, assigned = []) {
  const staff = state.users.filter((u) => u.role === staffRole(kind));
  const label =
    kind === "paper"
      ? "Session handlers"
      : roleName(staffRole(kind)) + "s (maximum 3)";
  return staff.length
    ? `<fieldset class="checks"><legend>${label}</legend>${staff.map((u) => staffOption(u, assigned)).join("")}</fieldset>`
    : '<p class="help">Create ' +
        roleName(staffRole(kind)) +
        " accounts in Users to assign staff.</p>";
}
function scoreKind(kind, row) {
  return kind === "project" ? projectRubric(row) : kind;
}
function items(kind) {
  const all = state.results[kind],
    filtered = all.filter((r) =>
      (r.code + " " + r.title).toLowerCase().includes(query.toLowerCase()),
    ),
    rows = filtered.slice(offset, offset + 20);
  return (
    heading(
      {
        paper: "Research papers",
        project: "Lab & Exhibition Projects",
      }[kind] ?? awardLabels[kind],
      "Create submissions, assign staff and track evaluation progress.",
    ) +
    (kind === "paper" ? reviewerEntry() : "") +
    `<section class="panel"><h2>Add a ${kind}</h2><form data-action="save_item" data-kind="${kind}"><div class="form-grid">${input("code", "Submission code", "text", submissionAttributes(kind))}${input("title", "Submission title", "text", 'maxlength="500"')}${kind === "project" ? categorySelect() : ""}</div>${staffChecks(kind)}<button>Add ${kind}</button><p class="form-error" role="alert"></p></form></section><section class="panel"><div class="section-head"><h2>Assignments & progress <span class="pill">${filtered.length}</span></h2><button class="secondary small" data-act="export" data-kind="${kind}">Export CSV</button></div><form data-action="search"><label>Find by code or title<input type="search" name="term" value="${htmlText(query)}"></label><div class="actions"><button>Search</button><button type="button" class="secondary" data-act="clear">Clear</button><button type="button" class="secondary" data-act="prev" ${offset ? "" : "disabled"}>Previous</button><span>Page ${offset / 20 + 1} of ${Math.ceil(filtered.length / 20) || 1}</span><button type="button" class="secondary" data-act="next" ${offset + 20 >= filtered.length ? "disabled" : ""}>Next</button></div></form>${rows.length ? assignmentTable(rows, kind) : empty(noMatches(kind))}</section>`
  );
}
function maximum(kind) {
  return state.rubrics[kind].reduce((sum, c) => sum + c.max, 0);
}
function rubricEditor(kind, criteria) {
  const locked = awardRows(kind).some((row) => row.count > 0);
  return `<section class="panel"><div class="section-head"><div><h2>${awardLabels[kind]} rubric</h2><p>${locked ? "Locked - evaluations have started." : "Five performance levels: 0%, 25%, 50%, 75% and 100% of each maximum."}</p></div><span class="pill">${criteria.reduce((a, c) => a + Number(c.max || 0), 0)} marks</span></div><form data-action="rubric" data-kind="${kind}"><fieldset ${locked ? "disabled" : ""}>${criteria.map((c, i) => criterionEditor(i, c, criteria, kind)).join("")}<div class="actions"><button>Save rubric</button><button type="button" class="secondary" data-act="add-criterion" data-kind="${kind}" ${criteria.length >= 15 ? "disabled" : ""}>+ Add criterion</button></div></fieldset><p class="form-error" role="alert"></p></form></section>`;
}
function rubrics() {
  return (
    heading(
      "Scoring rubrics",
      "Set independent rubrics for papers, Lab Projects, Exhibition Projects, Dashboard and Poster. Each locks after its first evaluation.",
    ) +
    ["paper", "project", "course_project", "dashboard", "poster"]
      .map((k) => rubricEditor(k, editor[k] || state.rubrics[k]))
      .join("")
  );
}
function noMatches(kind) {
  return query
    ? "No matching submissions."
    : "Add your first " + kind + " above, or use Bulk Upload.";
}
function reviewPolicy() {
  const locked =
    state.scores.length || state.paperRanking.some((row) => row.reviewCount);
  return `<section class="panel"><h2>Paper scoring rules</h2><p>50% presentation and 50% reviewer average. Each reviewer score is converted to a percentage before averaging. The final score out of 10 is rounded half up to two decimal places. Equal final scores share a rank.</p><form data-action="policy"><label>Required reviewers per paper<input type="number" name="requiredReviews" required min="1" max="50" value="${state.requiredReviews}" ${locked ? "disabled" : ""}></label>${locked ? "<p>Locked because scoring has started.</p>" : "<button>Save reviewer count</button>"}<p class="form-error" role="alert"></p></form></section>`;
}
function reviewerEntry() {
  const missing = state.paperRanking.filter(
    (row) => row.reviewCount < row.requiredReviews,
  );
  return (
    reviewPolicy() +
    `<section class="panel"><h2>Record a reviewer score</h2>
    <p>Enter the official reviewer score and its maximum. Use 100 for an existing percentage. Saved scores are protected from duplicate entry.</p>
    ${missing.length ? reviewerForm(missing) : "<p>All existing papers have a reviewer score. Add papers to record more scores.</p>"}
    <a href="?page=bulk" data-page="bulk" data-bulk="reviewer_scores">Import reviewer scores in Bulk Upload</a>
  </section>`
  );
}
const bulkGroups = [
  ["Paper evaluations", [["reviewer_scores", "Reviewer scores"]]],
  [
    "Accounts and papers",
    [
      ["users", "User accounts"],
      ["papers", "Research papers"],
    ],
  ],
  [
    "Project submissions",
    [
      ["lab_projects", projectCategories.lab],
      ["course_projects", projectCategories.course],
      ["projects", "Mixed project categories"],
    ],
  ],
  [
    "Dashboard",
    [
      ["dashboards", "Dashboard submissions"],
      ["dashboard_assignments", "Dashboard assignments"],
      ["dashboard_rubric", "Dashboard rubric"],
    ],
  ],
  [
    "Poster",
    [
      ["posters", "Poster submissions"],
      ["poster_assignments", "Poster assignments"],
      ["poster_rubric", "Poster rubric"],
    ],
  ],
  [
    "Assignments",
    [
      ["paper_assignments", "Paper assignments"],
      ["project_assignments", "Project assignments"],
    ],
  ],
  [
    "Rubrics",
    [
      ["paper_rubric", "Paper rubric"],
      ["project_rubric", projectCategories.lab + " rubric"],
      ["course_project_rubric", projectCategories.course + " rubric"],
    ],
  ],
];
function bulkInstructions(type) {
  const details = {
    reviewer_scores:
      "Use one row per paper and reviewer. Supply a unique reviewer_id per paper for multiple reviews. Leave the maximum blank to use 100. Keep paper codes as text. Every row must pass validation before any scores are saved.",
    users:
      "Up to 50 accounts. Use session_handler or poster_evaluator. Passwords must contain 12-256 characters.",
    dashboard_rubric: "Accepted rows replace the dashboard rubric.",
    poster_rubric: "Accepted rows replace the poster rubric.",
    lab_projects: "Every row goes into " + projectCategories.lab + ".",
    course_projects: "Every row goes into " + projectCategories.course + ".",
    projects:
      "Use lab for " +
      projectCategories.lab +
      " or course for " +
      projectCategories.course +
      " in the category column. Older two-column templates go into " +
      projectCategories.lab +
      ".",
    paper_rubric: "Accepted rows replace the paper rubric.",
    project_rubric:
      "Accepted rows replace the " + projectCategories.lab + " rubric.",
    course_project_rubric:
      "Accepted rows replace the " + projectCategories.course + " rubric.",
  };
  if (type === "paper_assignments")
    return "Columns: paper_code, chair_username. Enter the Session Handler username in chair_username.";
  return (
    "Columns: " + templates[type].join(", ") + ". " + (details[type] ?? "")
  );
}
function bulk() {
  return (
    heading(
      "Bulk upload",
      "Preview every row before saving. If a row fails, nothing is imported.",
    ) +
    `<section class="panel"><h2>Bulk upload / import</h2><div class="workflow"><b>Recommended order</b><p>Create staff first, then submissions and assignments. Check rubrics before opening access.</p></div><form data-action="import"><label>Data to import<select name="type" id="importType">${bulkGroups.map(([label, options]) => importGroup(label, options)).join("")}</select></label><button type="button" class="secondary" data-act="template">Excel template</button><button type="button" class="secondary" data-act="csv">CSV template</button><label>Completed file<input name="file" type="file" accept=".csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></label><p id="importHelp" class="help" aria-live="polite">${htmlText(bulkInstructions(bulkType))}</p><p class="help">CSV or Excel (.xlsx) | Maximum 1 MB / 2,000 data rows.</p><button id="importSubmit">Preview import</button><p class="form-error" role="alert"></p></form><div id="importReport" aria-live="polite"></div></section>`
  );
}
const awardScore = (row, kind) =>
  kind === "paper" ? row.finalScore : row.average;
const awardMaximum = (kind) => (kind === "paper" ? 10 : maximum(kind));
const displayScore = (value) => (value === null ? "-" : value.toFixed(2));
function rankingStatus(row) {
  if (row.complete) return "Complete";
  const missing = [];
  if (!row.assigned) missing.push("Unassigned");
  if (row.count < row.assigned) missing.push("Awaiting handlers");
  if (row.reviewCount < row.requiredReviews) missing.push("Awaiting reviewers");
  return missing.join(" · ");
}
function reviewDetails(row) {
  return row.reviews
    .map(
      (entry) =>
        htmlText(entry.reviewerId ?? "default") +
        " · " +
        entry.score +
        " / " +
        (entry.maximum ?? 100),
    )
    .join("<br>");
}
function paperLeaderboard() {
  return `<section class="panel"><h2>Paper leaderboard</h2>
    <p>Handler evaluations and reviewer scores each contribute up to 5 points. All assigned handlers and required reviews must be complete.</p>
    <div class="table-scroll"><table><thead><tr><th>Rank</th><th>Paper</th><th>Handler (%)</th><th>Handler / 5</th>
    <th>Reviewer (%)</th><th>Reviewer / 5</th><th>Final / 10</th><th>Status</th></tr></thead>
    <tbody>${state.paperRanking.map((r) => leaderboardRow(r)).join("") || '<tr><td colspan="8">No papers added yet.</td></tr>'}</tbody></table></div></section>`;
}
function results() {
  const entries = awardRows(awardKind),
    rows = entries.filter((r) => r.complete),
    total = entries.length,
    count = Math.min(revealed[awardKind], rows.length),
    visible = rows.slice(rows.length - count),
    last = visible[0];
  return (
    heading(
      "Results & live reveal",
      "Bring the conference to a close with a moment of recognition.",
    ) +
    `<div class="reveal-alert">Announce from the lowest score to rank #1. Reveal controls change the presentation only. All assignments and reviews must be complete to reveal this category. Equal scores share a rank.</div><div class="results-tabs" role="group" aria-label="Awards category">${Object.keys(
      awardLabels,
    )
      .map((k) => awardButton(k))
      .join(
        "",
      )}</div><section class="result-stage" id="awardStage"><div class="stage-heading"><div><span class="eyebrow light">OFFICIAL EVALUATION RESULTS</span><h2>${awardLabels[awardKind]}</h2><p>${rows.length} scored entries | ${total - rows.length} awaiting ${awardKind === "paper" ? "required scores" : "all evaluations"}</p></div></div><div class="reveal-spotlight" aria-live="polite">${last ? spotlight(last) : "<h3>And the next recognition goes to...</h3><p>Scores stay concealed until the announcement.</p>"}</div><div class="reveal-progress"><span>${count} of ${rows.length} revealed</span><progress value="${count}" max="${rows.length || 1}" aria-label="Results revealed"></progress></div><div class="reveal-actions"><button data-act="reveal-next" ${count >= rows.length ? "disabled" : ""}>Reveal next</button><button class="secondary" data-act="reveal-all">Show all</button><button class="secondary" data-act="reveal-reset">Reset reveal</button><button class="secondary" data-act="fullscreen">Fullscreen</button></div><div class="table-scroll"><table class="ceremony-table"><thead><tr><th>Rank</th><th>Title</th><th>Score</th></tr></thead><tbody>${visible.map((r) => awardRow(r)).join("") || '<tr><td colspan="3" class="empty-results">' + (rows.length ? "Ready when you are. Reveal the first result above." : "No eligible results in this category yet.") + "</td></tr>"}</tbody></table></div><div class="stage-footer"><button class="secondary" data-act="export" data-kind="${awardKind}" data-awards="true">Export results CSV</button><span>${awardKind === "paper" ? "Rankings use the combined score." : "Rankings use average marks."} Pending entries are excluded from reveal.</span></div></section>${awardKind === "paper" ? paperLeaderboard() : ""}`
  );
}
function evaluation() {
  const available = ["poster", "project", "dashboard"].filter(
    (k) => state[plural(k)]?.length,
  );
  const preferred = available.includes(queue)
    ? queue
    : available[0] || "poster";
  const kind = state.user.role === "session_handler" ? "paper" : preferred,
    items = state[plural(kind)] || [],
    scored = new Set(state.scores.map((s) => s.item_id)),
    pending = items.filter((i) => !scored.has(i.id));
  const chosen =
    pending.find(
      (i) => i.id === new URL(location.href).searchParams.get("item"),
    ) || pending[0];
  const rubric = kind === "project" && chosen ? projectRubric(chosen) : kind;
  return (
    (available.length > 1
      ? `<nav class="module-nav">${available.map((k) => queueButton(k, kind)).join("")}</nav>`
      : "") +
    heading(
      {
        paper: "Paper presentation evaluation",
        project: "Project evaluation",
      }[kind] ?? awardLabels[kind] + " evaluation",
      "Choose an assigned submission and rate each criterion. Each evaluation is submitted once.",
    ) +
    `<div class="stats two"><div><strong>${pending.length}</strong><span>Remaining</span></div><div><strong>${items.length - pending.length}</strong><span>Completed</span></div></div>${!chosen ? emptyQueue(kind) : scorePanel(pending, chosen, kind, rubric)}`
  );
}
function readCriteria(form) {
  return [...form.querySelectorAll(".rubric-edit-row")].map((_, i) => ({
    name: form.elements[`criterion-${i}`].value,
    max: Number(form.elements[`maximum-${i}`].value),
    descriptions: levels.map(
      (_, j) => form.elements[`description-${i}-${j}`].value,
    ),
  }));
}
function downloadWorkbook(name, encoded) {
  const bytes = Uint8Array.from(atob(encoded), (char) => char.codePointAt(0));
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function download(name, rows) {
  const cell = (v) =>
    '"' +
    String(v ?? "")
      .replace(/^[=+\-@\t\r]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const blob = new Blob(
      ["\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"],
      {
        type: "text/csv;charset=utf-8",
      },
    ),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function previewAssignments(button) {
  const { view } = await api({
    action: "preview_staff",
    id: button.dataset.id,
  });
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<button autofocus data-act="close">Back to admin</button><h2>Read-only preview · ${htmlText(view.user.name)}</h2>${
    ["paper", "poster", "project", "dashboard"]
      .filter((k) => view[plural(k)]?.length)
      .map((k) => previewGroup(k, view))
      .join("") || "No assignments"
  }`;
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
}
async function signOut() {
  document.querySelector("#notice").className = "";
  page = "home";
  query = "";
  offset = 0;
  queue = "poster";
  await api({
    action: "logout",
  });
  history.replaceState({}, "", "/");
  return load();
}
async function downloadTemplate() {
  const type = document.querySelector("#importType");
  const filename =
    type.selectedOptions[0].textContent
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || type.value;
  const result = await api({
    action: "excel_template",
    type: type.value,
  });
  return downloadWorkbook(filename + "-template.xlsx", result.workbook);
}
function exportResults(button) {
  const kind = button.dataset.kind,
    awards = button.dataset.awards === "true";
  const rows = awards ? awardRows(kind) : state.results[kind];
  if (awards && kind === "paper")
    return download("paper-ranking.csv", [
      [
        "Rank",
        "Code",
        "Title",
        "Handler evaluations",
        "Handler (%)",
        "Handler points / 5",
        "Reviews entered",
        "Reviews required",
        "Reviewer (%)",
        "Reviewer points / 5",
        "Final / 10",
        "Status",
      ],
      ...rows.map((r) => [
        r.rank,
        r.code,
        r.title,
        r.count,
        r.presentationPct,
        r.presentationWeighted,
        r.reviewCount,
        r.requiredReviews,
        r.reviewerPct,
        r.reviewerWeighted,
        r.finalScore,
        rankingStatus(r),
      ]),
    ]);
  const name =
    awards && kind === "project" ? "lab-project" : kind.replaceAll("_", "-");
  const header = [
    "Code",
    "Title",
    "Evaluations",
    "Assigned",
    "Status",
    "Average score",
  ];
  const records = rows.map((r) => {
    const values = [
      r.code,
      r.title,
      r.count,
      r.assigned,
      r.complete ? "Complete" : "Pending",
      r.average,
    ];
    return awards ? [r.rank ?? "", ...values] : values;
  });
  return download(name + "-results.csv", [
    awards ? ["Rank", ...header] : header,
    ...records,
  ]);
}
function editCriteria(button, act) {
  const form = button.closest("form"),
    kind = button.dataset.kind;
  editor[kind] = readCriteria(form);
  if (act === "add-criterion")
    editor[kind].push({
      name: "",
      max: 25,
      descriptions: defaults,
    });
  else editor[kind].splice(Number(button.dataset.index), 1);
  app
    .querySelector(`form[data-action="rubric"][data-kind="${kind}"]`)
    .closest("section").outerHTML = rubricEditor(kind, editor[kind]);
}
function confirmReveal() {
  const rows = awardRows(awardKind);
  if (!rows.length || rows.some((r) => !r.complete))
    throw new Error(
      "Finish all assignments and required reviews in this category first.",
    );
  return (
    revealed[awardKind] > 0 ||
    window.confirm(
      "Confirm the scoring rules, reviewer counts and tied ranks before starting the reveal.",
    )
  );
}
function reveal(act) {
  if (act !== "reveal-reset" && !confirmReveal()) return;
  if (act === "reveal-next") revealed[awardKind]++;
  if (act === "reveal-all")
    revealed[awardKind] = awardRows(awardKind).filter(
      (r) => awardScore(r, awardKind) !== null,
    ).length;
  if (act === "reveal-reset") revealed[awardKind] = 0;
  const stage = document.querySelector("#awardStage");
  if (document.fullscreenElement === stage) {
    stage.innerHTML = new DOMParser()
      .parseFromString(results(), "text/html")
      .querySelector("#awardStage").innerHTML;
  } else render();
}
async function showAwards(act, button) {
  if (act === "award-kind") {
    awardKind = button.dataset.kind;
    render();
  }
  if (act.startsWith("reveal-")) reveal(act);
  if (act === "fullscreen") {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector("#awardStage").requestFullscreen();
  }
}
async function navigation(button, act) {
  if (act === "close") return button.closest("dialog").close();
  if (act === "queue") {
    queue = button.dataset.kind;
    render();
    return;
  }
  if (act === "csv") return download(bulkType + ".csv", [templates[bulkType]]);
  if (["prev", "next", "clear"].includes(act)) {
    if (act === "clear") {
      offset = 0;
      query = "";
    } else offset += act === "prev" ? -20 : 20;
    render();
    return;
  }
  if (act === "retry") return load();
}
document.addEventListener("click", async (e) => {
  const link = e.target.closest("[data-page]");
  if (link) {
    e.preventDefault();
    offset = 0;
    query = "";
    page = link.dataset.page;
    if (link.dataset.bulk) bulkType = link.dataset.bulk;
    history.pushState({}, "", `?page=${page}`);
    render();
    return;
  }
  const button = e.target.closest("[data-act]");
  if (!button) return;
  const act = button.dataset.act;
  try {
    switch (act) {
      case "preview":
        await previewAssignments(button);
        break;
      case "logout":
        await signOut();
        break;
      case "template":
        await downloadTemplate();
        break;
      case "export":
        exportResults(button);
        break;
      case "add-criterion":
      case "remove-criterion":
        editCriteria(button, act);
        break;
      case "award-kind":
      case "reveal-next":
      case "reveal-all":
      case "reveal-reset":
      case "fullscreen":
        await showAwards(act, button);
        break;
      default:
        await navigation(button, act);
    }
  } catch (err) {
    notify(err.message, true);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.matches('form[data-action="import"] input[type="file"]'))
    document.querySelector("#importReport").textContent = "";
  if (e.target.id === "importType") {
    bulkType = e.target.value;
    document.querySelector("#importHelp").textContent =
      bulkInstructions(bulkType);
    document.querySelector("#importSubmit").textContent = "Preview import";
    e.target.form.elements.file.value = "";
    e.target.form.querySelector(".form-error").textContent = "";
    document.querySelector("#importReport").textContent = "";
  }
  if (e.target.id === "itemSelect") {
    history.replaceState({}, "", `?item=${encodeURIComponent(e.target.value)}`);
    render();
  }
  if (e.target.matches(".evaluation-matrix input"))
    document.querySelector("#matrixTotal").textContent = Number(
      [...document.querySelectorAll(".evaluation-matrix input:checked")]
        .reduce((n, i) => n + Number(i.dataset.marks), 0)
        .toFixed(4),
    );
});
function showImportReport(type, result) {
  const report = document.querySelector("#importReport");
  if (!report || bulkType !== type) return;
  report.innerHTML = `<div class="${result.errors.length ? "alert" : "success"}"><b>${result.accepted} accepted | ${result.errors.length} rejected</b>
    ${type === "reviewer_scores" && result.errors.length ? "<div>No scores were saved. Preview the workbook again.</div>" : ""}
    ${result.errors.map((err) => importError(err)).join("")}</div>`;
}
async function previewFile(form, fd, p, submit) {
  const file = fd.get("file");
  if (!file?.size || file.size > 1048576 || !/[.](csv|xlsx)$/i.test(file.name))
    throw new Error("Choose a CSV or Excel file of 1 MB or less.");
  delete p.file;
  if (/\.csv$/i.test(file.name))
    p.csv = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(await file.arrayBuffer());
  else {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCodePoint(...bytes.subarray(i, i + 8192));
    p.workbook = btoa(binary);
  }
  p.action = "commit_import";
  const { report } = await api({
    ...p,
    action: "preview_import",
  });
  p.receipt = report.receipt;
  if (
    !form.isConnected ||
    form.elements.type.value !== p.type ||
    form.elements.file.files[0] !== file
  ) {
    submit.disabled = false;
    return;
  }
  const target = document.querySelector("#importReport");
  const replacement = p.type.endsWith("_rubric")
    ? " · Replaces this rubric"
    : "";
  target.innerHTML = `<div class="${report.errors.length ? "alert" : "success"}"><b>${report.errors.length ? "Nothing saved. Correct the rows below and preview again." : report.ready + " rows ready to import" + replacement}</b>
      ${report.errors.map((err) => previewError(err)).join("")}
      ${report.errors.length || !report.entries ? "" : reviewerPreview(report)}${report.errors.length ? "" : confirmImportButton()}</div>`;
  target
    .querySelector("#confirmReviewerImport")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await api(p);
        await load();
        showImportReport(p.type, result.report);
      } catch (err) {
        notify(err.message, true);
        button.disabled = false;
      }
    });
  submit.disabled = false;
}
function formPayload(form) {
  const fd = new FormData(form),
    action = form.dataset.action,
    p = {
      action,
      ...Object.fromEntries(fd),
    };
  if (form.dataset.kind) p.kind = form.dataset.kind;
  if (form.dataset.id) p.id = form.dataset.id;
  if (["save_item", "assign"].includes(action))
    p.assigned = fd.getAll("assigned");
  if (action === "rubric") p.criteria = readCriteria(form);
  if (action === "score") {
    if (form.dataset.category) p.category = form.dataset.category;
    p.rubric =
      state.rubrics[p.category === "course" ? "course_project" : p.kind];
    p.levels = [...form.querySelectorAll(".evaluation-matrix tbody tr")].map(
      (_, i) => Number(fd.get(`level-${i}`)),
    );
  }
  return { fd, action, p };
}
document.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-action]");
  if (!form) return;
  e.preventDefault();
  if (form.dataset.action === "search") {
    offset = 0;
    query = form.elements.term.value.trim();
    render();
    return;
  }
  if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) return;
  const submit = form.querySelector('button:not([type="button"])'),
    error = form.querySelector(".form-error");
  error.textContent = "";
  submit.disabled = true;
  try {
    const { fd, action, p } = formPayload(form);
    if (action === "import") {
      await previewFile(form, fd, p, submit);
      return;
    }
    const result = await api(p);
    if (["prepare_handover", "login"].includes(action)) {
      revealed = {
        paper: 0,
        project: 0,
        course_project: 0,
        dashboard: 0,
        poster: 0,
      };
    }
    await load();
    if (result.message) notify(result.message);
  } catch (err) {
    error.textContent = err.message;
    submit.disabled = false;
  }
});
window.addEventListener("popstate", () => {
  offset = 0;
  query = "";
  page = new URL(location.href).searchParams.get("page") || "home";
  if (state) render();
});
window.addEventListener("DOMContentLoaded", load, { once: true });
function staffAccessPanel() {
  const active = state.staffAccountsActive;
  const action = active
    ? "deactivate_staff_accounts"
    : "activate_staff_accounts";
  const label = active
    ? "Deactivate staff accounts"
    : "Activate staff accounts";
  const confirmation = active
    ? "Deactivate all session handler and poster evaluator accounts now? This ends their sessions and pauses access until you activate it again."
    : "Activate all session handler and poster evaluator accounts now? Staff will be able to sign in and see their assignments.";
  return `<section class="panel"><h2>Staff account access</h2>
    ${active ? "<p><strong>Active.</strong> Session handlers and poster evaluators can sign in and see their assignments.</p>" : "<p><strong>Inactive.</strong> You can prepare accounts and assignments now. Session handlers and poster evaluators can sign in after you activate access.</p>"}
    <form data-action="${action}" data-confirm="${confirmation}"><button>${label}</button><p class="form-error" role="alert"></p></form>
  </section>`;
}
function dashboard() {
  return (
    dashboardContent() +
    `<section class="panel" aria-labelledby="handoverHeading"><details><summary id="handoverHeading"><strong>Prepare for client handover</strong></summary><p>Use this after testing. This permanently removes <b>all</b> papers, projects, dashboards, posters, assignments, evaluations, and other user accounts. It restores the default rubrics. Only your current administrator account and this session remain.</p><p>Export any results you need before continuing. This cannot be undone from the portal.</p><ul><li>Other accounts to remove: ${state.users.length - 1}</li><li>Papers: ${state.papers.length} | Projects: ${state.projects.length} | Dashboards: ${state.dashboards.length} | Posters: ${state.posters.length}</li><li>Evaluations: ${state.scores.length} | Reviewer scores: ${state.paperRanking.filter((r) => r.reviewerPct !== null).length}</li><li>Administrator retained: <b>${htmlText(state.user.username)}</b></li></ul><form data-action="prepare_handover"><label>Your current administrator password<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label><label>Type PREPARE FOR HANDOVER to confirm<input name="confirmation" autocomplete="off" spellcheck="false" required pattern="PREPARE FOR HANDOVER" placeholder="PREPARE FOR HANDOVER"></label><button>Clear conference data and prepare handover</button><p class="form-error" role="alert"></p></form></details></section>`
  );
}
function categoryOption(key, category, label) {
  return `<option value="${key}" ${category === key ? "selected" : ""}>${label}</option>`;
}
function loginAttributes() {
  return `autocomplete="${state.needsSetup ? "new-password" : "current-password"}" ${state.needsSetup ? 'minlength="12"' : ""} maxlength="256"`;
}
function moduleLink(id, name) {
  return `<a href="?page=${id}" data-page="${id}" ${page === id ? 'aria-current="page"' : ""}>${name}</a>`;
}
function statistic(n, name) {
  return `<div><strong>${n}</strong><span>${name}</span></div>`;
}
function toolkitLink(id, i, title, desc) {
  return `<a href="?page=${id}" data-page="${id}"><span class="card-number">0${i + 1}</span><h3>${title}</h3><p>${desc}</p></a>`;
}
function passwordActions(u) {
  return `<button class="secondary small" data-act="preview" data-id="${u.id}">Preview assignments</button><details><summary>Reset password for ${htmlText(u.username)}</summary><form data-action="reset_password" data-id="${u.id}" data-confirm="Reset this password and sign the user out?">${input("password", "New password", "password", 'minlength="12" maxlength="256" autocomplete="new-password"')}<button>Reset password</button><p class="form-error" role="alert"></p></form></details>`;
}
function teamMember(u) {
  return `<div class="person"><span class="avatar">${htmlText(u.name[0].toUpperCase())}</span><div><b>${htmlText(u.name)}</b><small>${htmlText(u.username)}</small></div><span class="role">${roleName(u.role)}</span></div>${u.role === "admin" ? "" : passwordActions(u)}`;
}
function staffOption(u, assigned) {
  return `<label class="check"><input type="checkbox" name="assigned" value="${u.id}" ${assigned.includes(u.id) ? "checked" : ""}>${htmlText(u.name)}</label>`;
}
function submissionAttributes(kind) {
  return `maxlength="80" placeholder="${
    {
      paper: "PAPER",
      poster: "POST",
      dashboard: "DASH",
      project: "PROJ",
    }[kind]
  }-001"`;
}
function assignmentRow(r, kind, item) {
  return `<tr><td><small class="code">${htmlText(r.code)}</small><b>${htmlText(r.title)}</b>${kind === "project" ? "<small>" + projectCategories[r.category ?? "lab"] + "</small>" : ""}</td><td><form data-action="assign" data-kind="${kind}" data-id="${r.id}">${staffChecks(kind, item[target(kind)])}${kind === "project" && r.count === 0 ? categorySelect(r.category ?? "lab") : ""}<button class="secondary small">Save assignment</button><p class="form-error" role="alert"></p></form></td><td>${r.count} / ${item[target(kind)].length}</td><td>${r.average ?? "-"}${r.average === null ? "" : " / " + maximum(scoreKind(kind, r))}</td></tr>`;
}
function assignmentTable(rows, kind) {
  return `<div class="table-scroll"><table><thead><tr><th>Submission</th><th>Assigned staff</th><th>Evaluations</th><th>Average</th></tr></thead><tbody>${rows
    .map((r) => {
      const item = state[plural(kind)].find((i) => i.id === r.id);
      return assignmentRow(r, kind, item);
    })
    .join("")}</tbody></table></div>`;
}
function levelEditor(level, j, i, c) {
  return `<label>${level} | ${j * 25}%<textarea name="description-${i}-${j}" maxlength="500" rows="3">${htmlText(c.descriptions?.[j] || defaults[j])}</textarea></label>`;
}
function removeCriterion(kind, i) {
  return `<button type="button" class="text-button" data-act="remove-criterion" data-kind="${kind}" data-index="${i}">Remove criterion</button>`;
}
function criterionEditor(i, c, criteria, kind) {
  return `<div class="rubric-edit-row"><div class="editor-heading"><label>Criterion ${i + 1}<input name="criterion-${i}" value="${htmlText(c.name)}" required maxlength="150"></label><label>Maximum marks<input name="maximum-${i}" type="number" value="${htmlText(c.max)}" required min="0.01" max="1000" step="0.01"></label></div><div class="editor-descriptions">${levels.map((level, j) => levelEditor(level, j, i, c)).join("")}</div>${criteria.length > 1 ? removeCriterion(kind, i) : ""}</div>`;
}
function paperOption(row) {
  return `<option value="${htmlText(row.code)}">${htmlText(row.code)} | ${htmlText(row.title)}</option>`;
}
function reviewerForm(missing) {
  return `<form data-action="save_reviewer_score"><div class="form-grid">
      <label>Paper<select name="paper_code" required><option value="">Choose a paper</option>${missing.map((row) => paperOption(row)).join("")}</select></label>
      <label>Reviewer ID<input name="reviewer_id" maxlength="80" placeholder="e.g. R01" ${state.requiredReviews > 1 ? "required" : ""}></label>${input("reviewer_score", "Reviewer score", "number", 'min="0" step="any"')}
      <label>Reviewer maximum<input name="reviewer_maximum" type="number" step="any" value="100"></label>
    </div><button>Save reviewer score</button><p class="form-error" role="alert"></p></form>`;
}
function importOption(type, name) {
  return `<option value="${type}" ${type === bulkType ? "selected" : ""}>${htmlText(name)}</option>`;
}
function importGroup(label, options) {
  return `<optgroup label="${label}">${options.map(([type, name]) => importOption(type, name)).join("")}</optgroup>`;
}
function leaderboardRow(r) {
  return `<tr><td>${r.rank ?? "-"}</td><td><small class="code">${htmlText(r.code)}</small><b>${htmlText(r.title)}</b></td>
      <td>${displayScore(r.presentationPct)} (${r.count} / ${r.assigned} submitted)</td><td>${displayScore(r.presentationWeighted)}</td>

<td>${displayScore(r.reviewerPct)} <small>${r.reviewCount} / ${r.requiredReviews} reviews<br>${reviewDetails(r)}</small></td>
      <td>${displayScore(r.reviewerWeighted)}</td><td>${displayScore(r.finalScore)}</td><td>${rankingStatus(r)}</td></tr>`;
}
function awardButton(k) {
  return `<button class="result-tab ${awardKind === k ? "active" : ""}" aria-pressed="${awardKind === k}" data-act="award-kind" data-kind="${k}">${k === "paper" ? awardLabels[k] : awardLabels[k] + " awards"}</button>`;
}
function spotlight(last) {
  return `<h3>${htmlText(last.title)}</h3><strong class="revealed-score">${displayScore(awardScore(last, awardKind))}<small> / ${awardMaximum(awardKind)}</small></strong>`;
}
function awardRow(r) {
  return `<tr><td>${r.rank}</td><td>${htmlText(r.title)}</td><td><b>${displayScore(awardScore(r, awardKind))}</b> / ${awardMaximum(awardKind)}</td></tr>`;
}
function queueButton(k, kind) {
  return `<button data-act="queue" data-kind="${k}" class="${kind === k ? "" : "secondary"}">${plural(k)}</button>`;
}
function emptyQueue(kind) {
  return `<section class="panel">${empty("You are all caught up. No unevaluated " + plural(kind) + " are assigned to you.")}</section>`;
}
function submissionOption(i, chosen, kind) {
  return `<option value="${i.id}" ${i.id === chosen.id ? "selected" : ""}>${htmlText(i.code)} - ${htmlText(i.title)}${kind === "project" ? " | " + projectCategories[i.category ?? "lab"] : ""}</option>`;
}
function categoryAttribute(chosen) {
  return `data-category="${chosen.category ?? "lab"}"`;
}
function performanceHeading(l, i) {
  return `<th>${l}<small>${i * 25}% of maximum</small></th>`;
}
function performanceChoice(i, j, c) {
  return `<td><label class="matrix-choice"><input type="radio" name="level-${i}" value="${j}" data-marks="${Math.round(((c.max * j) / 4) * 10000) / 10000}" required><span class="choice-body"><b>${Math.round(((c.max * j) / 4) * 10000) / 10000} marks</b>${htmlText(c.descriptions?.[j] || defaults[j])}</span></label></td>`;
}
function criterionRow(c, i) {
  return `<tr><th scope="row">${htmlText(c.name)}<small>Maximum ${c.max} marks</small></th>${levels.map((l, j) => performanceChoice(i, j, c)).join("")}</tr>`;
}
function scorePanel(pending, chosen, kind, rubric) {
  return `<section class="panel"><label for="itemSelect">Submission to evaluate</label><select id="itemSelect">${pending.map((i) => submissionOption(i, chosen, kind)).join("")}</select></section><section class="panel"><span class="code">${htmlText(chosen.code)}</span><h2>${htmlText(chosen.title)}</h2>${kind === "project" ? "<p>" + projectCategories[chosen.category ?? "lab"] + "</p>" : ""}<p>Choose one performance description in each row. Completed titles disappear from your list.</p><form data-action="score" data-confirm="Submit this final evaluation? You cannot change it afterwards." data-kind="${kind}" data-id="${chosen.id}" ${kind === "project" ? categoryAttribute(chosen) : ""}><div class="matrix-scroll"><table class="evaluation-matrix"><thead><tr><th>Skill / criterion</th>${levels.map((l, i) => performanceHeading(l, i)).join("")}</tr></thead><tbody>${state.rubrics[rubric].map((c, i) => criterionRow(c, i)).join("")}</tbody></table></div><div class="rubric-total">Current score: <strong id="matrixTotal">0</strong> / ${maximum(rubric)}</div><label>Remarks (optional)<textarea name="remarks" maxlength="1500" rows="3"></textarea></label><p class="help">Review your selections before submitting. Submitted evaluations cannot be changed.</p><button>Submit evaluation</button><p class="form-error" role="alert"></p></form></section>`;
}
function previewAssignment(item, view) {
  return `<p><strong>${htmlText(item.code)}</strong> · ${htmlText(item.title)} · ${view.scores.some((s) => s.item_id === item.id) ? "Complete" : "Pending"}</p>`;
}
function previewGroup(k, view) {
  return `<h3>${awardLabels[k]}</h3>${view[plural(k)].map((item) => previewAssignment(item, view)).join("")}`;
}
function importError(err) {
  return `<div>${htmlText(err)}</div>`;
}
function previewError(err) {
  return `<div>${htmlText(err)}</div>`;
}
function reviewerPreviewRow(row) {
  return `<tr><td>${htmlText(row.code)}</td><td>${htmlText(row.reviewerId)}</td><td>${row.score}</td><td>${row.maximum}</td></tr>`;
}
function reviewerPreview(report) {
  return `<div class="table-scroll"><table><thead><tr><th>Paper code</th><th>Reviewer ID</th><th>Reviewer score</th><th>Reviewer maximum</th></tr></thead>
        <tbody>${report.entries.map((row) => reviewerPreviewRow(row)).join("")}</tbody></table></div>
        `;
}
function confirmImportButton() {
  return `<button type="button" id="confirmReviewerImport">Confirm import</button>`;
}
