const app = document.querySelector("#app"),
  account = document.querySelector("#account");
let bulkType = "users",
  offset = 0,
  query = "";
let state = null,
  page = new URL(location.href).searchParams.get("page") || "home",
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
const streamLabels = {
  poster: "Poster",
  paper: "Paper",
};
const templates = {
  posters: ["code", "title"],
  poster_assignments: ["poster_code", "evaluator_username"],
  poster_rubric: ["criterion", "maximum"],
  users: ["name", "username", "role", "password"],
  papers: ["code", "title", "authors", "presenter_name", "affiliation", "contact_phone", "contact_email"],
  sessions: ["code", "title", "venue", "date", "start_time", "end_time"],
  session_handlers: ["session_code", "handler_username"],
  paper_sessions: ["paper_code", "session_code"],
  paper_assignments: ["paper_code", "chair_username"],
};
const input = (name, label, type = "text", extra = "") =>
  `<label>${label}<input name="${name}" type="${type}" required ${extra}></label>`;
const heading = (title, sub) =>
  `<div class="page-heading"><div><h1>${title}</h1><p>${sub}</p></div><span class="live-tag">15–16 Jan 2027</span></div>`;
// Keep one landscape-oriented table, including on mobile. Only its own region scrolls.
function landscapeTable(label, headings, rows, emptyMessage, variant = "") {
  const body = rows.map(cells =>
    `<tr role="row">${cells.map((cell, i) =>
      `<td role="cell" data-label="${htmlText(headings[i])}"><div class="cell-content">${cell}</div></td>`
    ).join("")}</tr>`
  ).join("") || `<tr role="row"><td role="cell" class="empty-cell" colspan="${headings.length}">${htmlText(emptyMessage)}</td></tr>`;
  return `<p class="table-scroll-hint" aria-hidden="true">Swipe or scroll across to view all columns.</p><div class="table-scroll landscape-scroll" role="region" aria-label="${htmlText(label)}" tabindex="0"><table role="table" aria-label="${htmlText(label)}" class="responsive-table landscape-table ${variant}">
    <thead role="rowgroup"><tr role="row">${headings.map(h => `<th role="columnheader" scope="col">${htmlText(h)}</th>`).join("")}</tr></thead>
    <tbody role="rowgroup">${body}</tbody></table></div>`;
}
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
    cache: "no-store",
    signal: AbortSignal.timeout(65000),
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
  const previous=state;
  try {
    const res = await fetch("/api/portal", {
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      }),
      body = await res.json();
    if(previous!==state)return;
    if (!res.ok) throw new Error(body.error);
    if(!body.user && !body.needsSetup && state && !state.user && !state.needsSetup && !body.localDemo) return;
    state = body;
    editor = {};
    render();
  } catch (e) {
    if(previous!==state)return;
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
    ["sessions", "Sessions"],
    ["papers", "Papers"],
    ["posters", "Posters"],
    ["bulk", "Bulk Upload"],
    ["rubrics", "Poster Rubric"],
    ["results", "Results"],
  ];
  if (!pages.some((p) => p[0] === page)) page = "home";
  html += `<nav class="module-nav" aria-label="Administration">${pages.map(([id, name]) => moduleLink(id, name)).join("")}</nav>`;
  if (page === "home") html += dashboard();
  if (page === "users") html += users();
  if (page === "sessions") html += sessionsPage();
  if (["papers", "posters"].includes(page))
    html += items(page.slice(0, -1));
  if (page === "rubrics") html += rubrics();
  if (page === "bulk") html += bulk();
  if (page === "results") html += results();
  app.innerHTML = html;
}
function dashboardContent() {
  const stats = [
    ["Sessions", state.paperSessions?.length ?? 0],
    ["Papers", state.papers.length],
    ["Posters", state.posters.length],
    ["Evaluations", state.scores.length],
    ["Ranked papers", state.results.paper.filter((r) => r.rank !== null).length],
  ];
  const tasks = [
    [
      "bulk",
      "Bulk upload",
      "Import staff, sessions, submissions, assignments and rubrics from CSV or Excel.",
    ],
    ["users", "People & access", "Create accounts or reset a staff password."],
    ["sessions", "Paper sessions", "Set the schedule, venue and session handlers."],
    ["papers", "Research papers", "Add papers and place them in sessions."],
    [
      "posters",
      "Poster evaluations",
      "Assign up to three evaluators per poster.",
    ],
    ["rubrics", "Poster rubric", "Set poster criteria before evaluations begin."],
    [
      "results",
      "Results",
      "View tables and export Excel results.",
    ],
  ];
  return (
    heading(
      "Conference overview",
      "NED University of Engineering & Technology · Karachi",
    ) +
    `<div class="stats">${stats.map(([name, n]) => statistic(n, name)).join("")}</div>` +
    staffAccessPanel() +
    `<div class="module-cards">${tasks.map(([id, title, desc]) => toolkitLink(id, title, desc)).join("")}</div>`
  );
}
function users() {
  return (
    heading(
      "People & roles",
      "Give each person access to the work assigned to them.",
    ) +
    `<section class="panel"><details><summary>Change Admin Password</summary><form data-action="change_admin_password"><label>Current password<input required type="password" name="password" autocomplete="current-password"></label><label>New password<input required minlength="12" maxlength="256" type="password" name="newPassword" autocomplete="new-password"></label><label>Confirm new password<input required type="password" name="confirmPassword" autocomplete="new-password"></label><button>Change password and sign out on all devices</button><p class="form-error" role="alert"></p></form></details></section><div class="columns"><section class="panel"><h2>Create an account</h2><form data-action="create_user">${input("name", "Full name", "text", 'maxlength="120"')}${input("username", "Username", "text", 'minlength="3" maxlength="80" autocomplete="off"')}${input("password", "Password", "password", 'minlength="12" maxlength="256" autocomplete="new-password"')}<button type="button" class="secondary small" data-act="generate-password">Generate secure password</button><label>Role<select name="role"><option value="session_handler">Session Handler</option><option value="poster_evaluator">Poster Evaluator</option></select></label><p class="help">Use at least 12 characters. Share credentials privately with the account holder. Copy generated passwords before saving.</p><button>Create account</button><p class="form-error" role="alert"></p></form></section><section class="panel"><h2>Conference team <span class="pill">${state.users.length}</span></h2>${state.users.map((u) => teamMember(u)).join("")}</section></div>`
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
const sessionField = (name, label, value, type = "text", extra = "") =>
  `<label>${label}<input name="${name}" type="${type}" value="${htmlText(value)}" required ${extra}></label>`;
function sessionSelect(id = "") {
  const options = (state.paperSessions ?? []).map(s =>
    `<option value="${htmlText(s.id)}" ${id === s.id ? "selected" : ""}>${htmlText(s.code)} — ${htmlText(s.title)}</option>`).join("");
  return `<label>Paper session<select name="sessionId"><option value="">Unscheduled</option>${options}</select></label>`;
}
function sessionSchedule(s) {
  return `<p class="session-schedule"><span class="schedule-value"><small>Venue</small><strong>${htmlText(s.venue)}</strong></span><span class="schedule-value"><small>Date</small><strong>${htmlText(s.date)}</strong></span><span class="schedule-value"><small>Time</small><strong>${htmlText(s.startTime)}–${htmlText(s.endTime)} (PKT)</strong></span></p>`;
}
function sessionForm(s = {}) {
  return `<form data-action="save_session" ${s.id ? `data-id="${htmlText(s.id)}"` : ""}><div class="form-grid">
    ${sessionField("code", "Session code", s.code, "text", 'maxlength="80" placeholder="S01"')}
    ${sessionField("title", "Session title", s.title, "text", 'maxlength="200"')}
    ${sessionField("venue", "Venue / room", s.venue, "text", 'maxlength="200"')}
    ${sessionField("date", "Date (Pakistan time)", s.date, "date")}
    ${sessionField("startTime", "Start time (PKT)", s.startTime, "time")}
    ${sessionField("endTime", "End time (PKT)", s.endTime, "time")}
    </div>${staffChecks("paper", s.handlers ?? [])}<button>${s.id ? "Save session" : "Create session"}</button><p class="form-error" role="alert"></p></form>`;
}
function paperDetailsFields(p = {},kind="paper") {
  const field = (key, label, max, type = "text", hint = "") =>
    `<label>${label}<input name="${key}" type="${type}" maxlength="${max}" value="${htmlText(p[key])}" ${hint}></label>`;
  return `<div class="form-grid paper-fields">${kind==="paper"?field("authors", "Authors", 500):""}${field("presenter_name", "Presenting / contact author", 150)}${field("affiliation", "University / affiliation", 300)}${field("contact_phone", "Contact phone / WhatsApp", 40, "tel", 'placeholder="+92 300 1234567"')}${field("contact_email", "Contact email", 254, "email")}</div>`;
}
function paperContact(p) {
  const phone = /^\+[1-9]\d{7,14}$/.test(p.contact_phone || "") ? p.contact_phone : "";
  if (!phone) return "—";
  return `<div class="table-contact"><a href="tel:${htmlText(phone)}" aria-label="Call ${htmlText(phone)}">${htmlText(phone)}</a><a href="https://wa.me/${phone.slice(1)}" target="_blank" rel="noopener noreferrer">WhatsApp</a></div>`;
}
let selectedSession="", statusFilter="", resultsKind="all";
const actionButton=(act,label,id="",kind="",primary=false)=>
  `<button type="button" class="${primary?"":"secondary "}small" data-act="${act}" data-id="${htmlText(id)}" data-kind="${kind}">${label}</button>`;
function openEditor(title,content){
 const dialog=document.createElement("dialog");
 dialog.className="record-editor";
 dialog.setAttribute("aria-labelledby","editor-title");
 dialog.innerHTML=`<div class="section-head"><h2 id="editor-title">${htmlText(title)}</h2>${actionButton("close","Cancel")}</div>${content}`;
 document.body.append(dialog);
 dialog.onclose=()=>dialog.remove();
 dialog.showModal();
}
function manageRecord(act,kind,id){
 if(act==="session-form"){
   const session=state.paperSessions.find(s=>s.id===id);
   return openEditor(session?"Edit session and handlers":"Create a session",sessionForm(session));
 }
 const item=state[plural(kind)].find(p=>p.id===id);
 if(act==="assign-form")return openEditor((kind==="paper"?"Schedule ":"Assign evaluators to ")+item.code,assignmentForm(item,kind,item));
 const create=!item;
 const fields=create?`<div class="form-grid">${input("code","Submission code","text",submissionAttributes(kind))}${input("title","Title","text",'maxlength="500"')}</div>`:"";
 const assign=create?(kind==="paper"?sessionSelect():staffChecks(kind)):"";
 openEditor(create?"Add "+kind:"Edit "+item.code,`<form data-action="${create?"save_item":"edit_paper_details"}" data-kind="${kind}" data-id="${htmlText(id)}">${fields}${teamFields(kind,item)}${assign}<button>${create?"Add "+kind:"Save details"}</button><p class="form-error" role="alert"></p></form>`);
}
function toolbar(title,kind){
 const results=kind==="results", sessions=kind==="session";
 const select=(key,values,current)=>`<select aria-label="${key}" data-filter="${key}">${values.map(([v,l])=>`<option value="${v}" ${current===v?"selected":""}>${l}</option>`).join("")}</select>`;
 return `<div class="page-heading"><h1>${title}</h1><div class="actions">${actionButton("export",results?"Download full Excel":sessions?"Export sessions": "Export "+kind+"s","",results?"all":sessions?"sessions":kind,results)}${results?"":actionButton(sessions?"session-form":"record-form",sessions?"Create session":"Add "+kind,"",kind,true)}</div></div>
 <div class="tools"><input type="search" aria-label="Search ${title}" placeholder="${sessions?"Search sessions, venues or papers":"Search by code, title, presenter or team"}" id="records-search" value="${htmlText(query)}">
 ${results?select("Stream",[["all","Both streams"],["paper","Papers"],["poster","Posters"]],resultsKind):""}
 ${sessions?"":select("Status",[["","All statuses"],["pending","Pending"],["complete","Completed"]],statusFilter)}</div>`;
}
function matches(item){
 const x=item.extra||{};
 return [item.code,item.title,item.venue,item.date,item.presenter_name,item.authors,item.affiliation,x.team,x.presenter_name,x.affiliation,...(x.members||[])].join(" ").toLowerCase().includes(query.trim().toLowerCase());
}
function presenterSummary(person){
 return `<div class="paper-people"><b>${htmlText(person.presenter_name||"Not provided")}</b>${person.affiliation?`<span>${htmlText(person.affiliation)}</span>`:""}</div>`;
}
function submissionCode(item){return `<span class="code">${htmlText(item.code)}</span>`}
function submissionTitle(item){return `<b>${htmlText(item.title)}</b>`}
function presenterName(person){return htmlText(person.presenter_name||"—")}
function affiliationName(person){return htmlText(person.affiliation||"—")}
function participation(item){return htmlText(item.extra?.mode||"In person")}
function managementTable(kind,records,inSession=false){
 const isPaper=kind==="paper";
 const headings=[isPaper?"Paper code":"Poster code","Title","Presenter","Affiliation",...(isPaper?["Participation",...(!inSession?["Session"]:[])]:["Evaluators"]),"Evaluation","Actions"];
 const rows=records.map(({item,r})=>{
   const person=isPaper?item:item.extra||{};
   const assigned=isPaper?r.session?.code:state.users.filter(u=>item.evaluators.includes(u.id)).map(u=>u.name).join(", ");
   const progress=r.complete?"Completed":r.assigned?"Pending":"Unassigned";
   const evaluation=`<div class="table-stack"><span class="status ${r.complete?"complete":"pending"}">${progress} · ${r.count}/${r.assigned}</span>${r.complete?`<strong>${r.average.toFixed(2)} / ${maximum(kind)}</strong>`:""}</div>`;
   return [submissionCode(item),submissionTitle(item),presenterName(person),affiliationName(person),
     ...(isPaper?[participation(item),...(!inSession?[htmlText(assigned||"Unscheduled")]:[])]:[htmlText(assigned||"Unassigned")]),
     evaluation,`<div class="table-actions">${actionButton("record-form","Edit "+kind+" details",item.id,kind)}${actionButton("assign-form",isPaper?"Change session":"Assign evaluators",item.id,kind)}</div>`];
 });
 return landscapeTable(streamLabels[kind]+" management",headings,rows,"No submissions assigned.",isPaper?(inSession?"session-paper-list":"paper-management-list"):"poster-management-list");
}
function sessionList(){
 const sessions=state.paperSessions.filter(s=>matches(s)||state.papers.some(p=>p.sessionId===s.id&&matches(p)));
 const active=sessions.find(s=>s.id===selectedSession)||sessions[0];
 if(!active)return empty(query?"No matching sessions.":"Create a session to start scheduling papers.");
 const records=state.papers.filter(p=>p.sessionId===active.id).map(item=>({item,r:state.results.paper.find(r=>r.id===item.id)}));
 const scheduleRows=sessions.map(s=>[
   submissionCode(s),submissionTitle(s),htmlText(s.date),htmlText(s.startTime+"–"+s.endTime),htmlText(s.venue),
   htmlText(state.users.filter(u=>s.handlers.includes(u.id)).map(u=>u.name).join(", ")||"Unassigned"),
   String(state.papers.filter(p=>p.sessionId===s.id).length),
   `<div class="table-actions"><button type="button" class="${active===s?"":"secondary "}small" data-act="choose-session" data-id="${htmlText(s.id)}" aria-pressed="${active===s}">View papers</button>${actionButton("session-form","Edit session",s.id)}</div>`
 ]);
 return `<section class="panel table-panel">${landscapeTable("Paper sessions",["Session code","Title","Date (PKT)","Time (PKT)","Venue","Session handlers","Papers","Actions"],scheduleRows,"No sessions.","session-schedule-list")}</section>
 <section class="panel table-panel"><div class="section-head"><h2 id="session-paper-heading" tabindex="-1">${htmlText(active.code)} · ${htmlText(active.title)} — Papers (${records.length})</h2><button class="secondary small" data-page="papers">Manage papers</button></div>${managementTable("paper",records,true)}</section>`;
}
function directory(){
 if(page==="sessions")return sessionList();
 const result=page==="results";
 const kinds=result?(resultsKind==="all"?["paper","poster"]:[resultsKind]):[page.slice(0,-1)];
 const rows=kinds.flatMap(kind=>state.results[kind].filter(r=>matches(r)&&(!statusFilter||r.complete===(statusFilter==="complete"))).map(r=>({kind,r})));
 if(!rows.length)return empty("No matching submissions.");
 if(offset>=rows.length)offset=0;
 const limit=25,shown=rows.slice(offset,offset+limit);
 const controls=`<div class="record-foot"><span>Showing ${offset+1}–${offset+shown.length} of ${rows.length}</span><div class="actions">${offset?actionButton("back-list","Previous"):""}${offset+limit<rows.length?actionButton("more-list","Next"):""}</div></div>`;
 if(!result)return controls+`<section class="panel table-panel">${managementTable(kinds[0],shown.map(({kind,r})=>({item:state[plural(kind)].find(i=>i.id===r.id),r})))}</section>`;
 return controls+kinds.map(kind=>{
 const entries=shown.filter(e=>e.kind===kind).map(({r})=>{
   const person=kind==="paper"?r:r.extra||{};
   return [r.rank??"—",
   submissionCode(r),
   submissionTitle(r),
   presenterName(person),
   affiliationName(person),
   htmlText(person.contact_phone||"—"),
   r.complete?r.average.toFixed(2):`<span class="status pending">${r.assigned?"Pending":"Unassigned"}</span>`];
 });
 return entries.length?`<section class="panel result-panel"><h2>${streamLabels[kind]}s</h2>${landscapeTable(kind+" results",["Rank",streamLabels[kind]+" code","Title","Presenter","Affiliation","Contact number","Marks / "+maximum(kind)],entries,"","rankings")}</section>`:"";
 }).join("");
}
function listing(title,kind){return toolbar(title,kind)+`<div id="directory">${directory()}</div>`}
function sessionsPage(){return listing("Paper sessions","session")}
function items(kind){return listing(streamLabels[kind]+"s",kind)}
function results(){
 const options=[["paper","Paper results & handler evaluations"],["poster","Poster results & evaluator evaluations"],["sessions","Session-wise progress"],["staff","Staff workload & individual evaluations"],["pending","Pending evaluations & unassigned entries"]];
 return listing("Results","results").replace('<div id="directory">',`<details class="extra-reports"><summary>More Excel reports</summary><div class="report-controls"><label>Report type<select id="report-scope">${options.map(([value,label])=>`<option value="${value}">${label}</option>`).join("")}</select></label><button type="button" class="secondary" data-act="export-selected">Download report</button></div></details><div id="directory">`);
}
function refreshList(){document.querySelector("#directory").innerHTML=directory()}
document.addEventListener("input",e=>{
 if(e.target.id==="records-search"){query=e.target.value;offset=0;refreshList()}
});
document.addEventListener("change",e=>{
 const filter=e.target.dataset.filter;
 if(!filter)return;
 if(filter==="Stream")resultsKind=e.target.value;else statusFilter=e.target.value;
 offset=0;refreshList();
});
function maximum(kind) {
  return state.rubrics[kind].reduce((sum, c) => sum + c.max, 0);
}
function rubricEditor(kind, criteria) {
  const locked = state.results[kind].some((row) => row.count > 0);
  return `<section class="panel"><div class="section-head"><div><h2>${streamLabels[kind]} rubric</h2><p>${locked ? "Locked - evaluations have started." : kind === "paper" ? "Paper judges enter exact marks within each criterion maximum. Descriptions provide optional guidance." : "Five performance levels: 0%, 25%, 50%, 75% and 100% of each maximum."}</p></div><span class="pill">${criteria.reduce((a, c) => a + Number(c.max || 0), 0)} marks</span></div><form data-action="rubric" data-kind="${kind}"><fieldset ${locked ? "disabled" : ""}>${criteria.map((c, i) => criterionEditor(i, c, criteria, kind)).join("")}<div class="actions"><button>Save rubric</button><button type="button" class="secondary" data-act="add-criterion" data-kind="${kind}" ${criteria.length >= 15 ? "disabled" : ""}>+ Add criterion</button></div></fieldset><p class="form-error" role="alert"></p></form></section>`;
}
function rubrics() {
  return (
    heading(
      "Poster rubric",
      "Papers use one overall score out of "+maximum("paper")+". Configure criteria for posters only.",
    ) + rubricEditor("poster", editor.poster || state.rubrics.poster)
  );
}
function noMatches(kind) {
  return query
    ? "No matching submissions."
    : "Add your first " + kind + " above, or use Bulk Upload.";
}
const bulkGroups = [
  [
    "Accounts and papers",
    [
      ["users", "User accounts"],
      ["papers", "Research papers"],
      ["sessions", "Paper sessions"],
      ["session_handlers", "Session handler assignments"],
      ["paper_sessions", "Papers in sessions"],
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
      ["paper_assignments", "Legacy unscheduled paper assignments"],
    ],
  ],
];
function bulkInstructions(type) {
  const details = {
    users:
      "Up to 50 accounts. Use session_handler or poster_evaluator. Enter a 12–256 character password or leave it blank to generate one automatically. Download the generated credentials privately after import.",
    papers: "Include author, presenter, university and contact details. Enter phone numbers as text with country code or Pakistani mobile format. Old two-column files are still accepted.",
    poster_rubric: "Accepted rows replace the poster rubric.",
    sessions: "Use YYYY-MM-DD dates and HH:MM (24-hour Pakistan time) as text. Venue and handler time conflicts are rejected.",
    session_handlers: "Assign a session_handler username to an existing session code.",
    paper_sessions: "Schedule an existing paper into one session. Assign session handlers before scheduling scored papers.",
  };
  if (type === "paper_assignments")
    return "Columns: paper_code, chair_username. For legacy unscheduled papers only. Use session_handler username in chair_username.";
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
    `<section class="panel"><h2>Bulk upload / import</h2><div class="workflow"><b>Recommended order</b><p>Create staff, then sessions and submissions. Assign handlers to sessions, then papers to sessions. Check rubrics before opening access.</p></div><form data-action="import"><label>Data to import<select name="type" id="importType">${bulkGroups.map(([label, options]) => importGroup(label, options)).join("")}</select></label><button type="button" class="secondary" data-act="template">Excel template</button><button type="button" class="secondary" data-act="csv">CSV template</button><label>Completed file<input name="file" type="file" accept=".csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></label><p id="importHelp" class="help" aria-live="polite">${htmlText(bulkInstructions(bulkType))}</p><p class="help">CSV or Excel (.xlsx) | Maximum 1 MB / 2,000 data rows.</p><button id="importSubmit">Preview import</button><p class="form-error" role="alert"></p></form><div id="importReport" aria-live="polite"></div></section>`
  );
}
function handlerGroups(view) {
  const sessions = (view.paperSessions ?? []).map(session => ({
    session, papers: (view.papers ?? []).filter(p => p.sessionId === session.id),
  }));
  const unscheduled = (view.papers ?? []).filter(p => !p.sessionId);
  if (unscheduled.length) sessions.push({session: null, papers: unscheduled});
  return sessions;
}
function tableLink(href,label,description=label){
 return typeof href==="string"&&href.startsWith("https://")?`<a class="table-link" target="_blank" rel="noopener noreferrer" href="${htmlText(href)}" aria-label="${htmlText(description)}">${htmlText(label)}</a>`:"";
}
function paperMeeting(paper){
 const x=paper.extra||{};
 if(x.mode!=="Online")return "—";
 const label=x.zoom==="https://zoom.us/test"?"Open Zoom test":"Join Zoom";
 return tableLink(x.zoom,label)||"Not provided";
}
function paperFiles(paper){
 const x=paper.extra||{};
 const demo=(isDoc,label)=>x.demo===true?`<button type="button" class="secondary small" data-act="demo-file" ${isDoc?'data-doc="true"':""} data-title="${htmlText(paper.title)}" aria-label="Download sample ${label.toLowerCase()}">${label}</button>`:"";
 const presentation=tableLink(x.presentation,"Presentation","Download presentation")||demo(false,"Presentation");
 const document=tableLink(x.document,"Document","Download document")||demo(true,"Document");
 return presentation||document?`<div class="table-actions">${presentation}${document}</div>`:"—";
}
function handlerPaperRow(paper, view, chosen, readOnly) {
  const score = view.scores.find(s => s.kind === "paper" && s.item_id === paper.id);
  const total = score?.marks.reduce((sum, mark) => sum + mark, 0);
  const status = score ? `Submitted · ${Number(total.toFixed(2))} marks` : "Pending";
  const action = score||readOnly ? "" : `<button type="button" class="secondary small" data-act="mark-paper" data-id="${htmlText(paper.id)}" ${chosen?.id === paper.id ? 'aria-current="true"' : ""}>Enter marks</button>`;
  return [submissionCode(paper),submissionTitle(paper),presenterName(paper),affiliationName(paper),
    ...(!readOnly?[paperContact(paper)]:[]),participation(paper),...(!readOnly?[paperMeeting(paper),paperFiles(paper)]:[]),
    `<div class="table-stack"><span class="status ${score?"complete":"pending"}">${status}</span>${action}</div>`];
}
function handlerSession(group, view, chosen, readOnly = false) {
  const {session, papers} = group;
  const completed = papers.filter(p => view.scores.some(s => s.kind === "paper" && s.item_id === p.id)).length;
  const headings = ["Paper code","Title","Presenter","Affiliation",...(!readOnly?["Contact number"]:[]),"Participation",...(!readOnly?["Online meeting","Files"]:[]),"Evaluation"];
  const rows = papers.map(p => handlerPaperRow(p, view, chosen, readOnly));
  return `<section class="panel table-panel"><div class="section-head"><div>${session ? `<span class="code">${htmlText(session.code)}</span><h2>${htmlText(session.title)}</h2>${sessionSchedule(session)}` : '<h2>Unscheduled papers</h2><p>Ask the administrator to confirm the venue and time.</p>'}</div><span class="pill">${completed} / ${papers.length} marked</span></div>
    ${landscapeTable("Session papers", headings, rows, "No papers assigned to this session yet.", readOnly?"handler-preview-list":"staff-list")}
    </section>`;
}
function scoreSummary(kind) {
  return `<div class="rubric-total" role="status"><span>Current score <strong id="matrixTotal">0</strong> / ${maximum(kind)}</span><span id="criteriaProgress">0 / ${state.rubrics[kind].length} criteria</span></div>`;
}
function teamFields(kind,item={}) {
 const x=item.extra||{}, names=x.members||[];
 const field=(key,label,type="text",value=x[key])=>`<label>${label}<input type="${type}" name="${key}" value="${htmlText(value)}" maxlength="${type==="url"?1500:150}"></label>`;
 return paperDetailsFields({...item,...x},kind)+`${field("team","Team name")}
 <div class="form-grid">${Array.from({length:Math.max(4,names.length)},(_,i)=>field("member","Member "+(i+1),"text",names[i]||"")).join("")}</div>
 ${kind==="paper"?`<div class="form-grid"><label>Participation<select name="mode"><option>In person</option><option ${x.mode==="Online"?"selected":""}>Online</option></select></label><div class="meeting" ${x.mode==="Online"?"":"hidden"}>${field("zoom","Zoom meeting URL","url")}</div>
 ${field("presentation","Presentation download URL","url")}${field("document","Paper download URL","url")}</div><p class="help">HTTPS links are for assigned session handlers.</p>`:""}`;
}
function paperScorePanel(paper) {
 const max=Number(maximum("paper").toFixed(2));
 return `<button class="secondary small" data-act="close">Close</button><h2 id="scoreTitle">${htmlText(paper.code)} · ${htmlText(paper.title)}</h2>
 <form data-action="score" data-kind="paper" data-id="${htmlText(paper.id)}" data-confirm="Submit these final marks? This cannot be undone."><label>Total marks out of ${max}<input name="total" type="number" required min="0" max="${max}" step="0.01" inputmode="decimal"></label><label>Remarks (optional)<textarea name="remarks" maxlength="1500"></textarea></label><button>Submit evaluation</button><p class="form-error" role="alert"></p></form>`;
}
function handlerEvaluation() {
  const groups = handlerGroups(state);
  const pending = groups.flatMap(g => g.papers).filter(p => !state.scores.some(s => s.kind === "paper" && s.item_id === p.id));
  const chosen = null;
  return heading("My paper sessions", "Pakistan Standard Time (PKT). Select a paper in your assigned session to enter its marks.") +
    `<div class="stats two"><div><strong>${pending.length}</strong><span>Remaining</span></div><div><strong>${(state.papers ?? []).length - pending.length}</strong><span>Completed</span></div></div>` +
    (groups.map(g => handlerSession(g, state, chosen)).join("") || empty("No paper sessions are assigned to you yet."));
}
function evaluation() {
  if (state.user.role === "session_handler") return handlerEvaluation();
  const kind = "poster", items = state.posters ?? [];
  const scored = new Set(state.scores.map(s => s.item_id));
  const pending = items.filter(i => !scored.has(i.id));
  const chosen = pending.find(i => i.id === new URL(location.href).searchParams.get("item")) || pending[0];
  return heading("Poster evaluation", "Choose an assigned submission and rate each criterion. Each evaluation is submitted once.") +
    `<div class="stats two"><div><strong>${pending.length}</strong><span>Remaining</span></div><div><strong>${items.length - pending.length}</strong><span>Completed</span></div></div>${!chosen ? emptyQueue(kind) : scorePanel(pending, chosen, kind, kind)}${items.filter(i=>scored.has(i.id)).map(i=>`<section class="panel"><h3>Completed · ${htmlText(i.code)} · ${htmlText(i.title)}</h3>${presenterSummary(i.extra||{})}</section>`).join("")}`;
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
  const id=button.dataset.id;
  const view={user:state.users.find(u=>u.id===id),paperSessions:state.paperSessions.filter(s=>s.handlers.includes(id)),
    papers:state.papers.filter(p=>p.chairs.includes(id)),posters:state.posters.filter(p=>p.evaluators.includes(id)),scores:state.scores.filter(s=>s.user_id===id)};
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "previewTitle");
  dialog.innerHTML = `<button autofocus data-act="close">Back to admin</button><h2 id="previewTitle">Read-only preview · ${htmlText(view.user.name)}</h2>${
    view.user.role === "session_handler" ? handlerGroups(view).map(g => handlerSession(g, view, null, true)).join("") || "No assignments" : ["poster"]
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
  const btn=account.querySelector("button");
  btn.disabled=true;btn.textContent="Signing out…";
  try { await api({action:"logout"}); } catch(e){btn.disabled=false;btn.textContent="Sign out";throw e}
  state={user:null};editor={};
  history.replaceState({}, "", "/");
  render();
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
function scoreHasDraft(form) {
  return !!form && [...form.querySelectorAll('input[type="radio"]:checked, [data-paper-mark], textarea')]
    .some(input => input.type === "radio" || input.value.trim() !== "");
}
function canSwitchScore() {
  const form = document.querySelector('form[data-action="score"]');
  if (form?.dataset.saving === "true") return false;
  return !scoreHasDraft(form) || window.confirm("Switch submissions and discard the marks and remarks you have entered?");
}
function updateScore(form) {
  const paper = form.dataset.kind === "paper";
  const fields = [...form.querySelectorAll(paper ? "[data-paper-mark]" : "input[type=radio]:checked")];
  const selected = paper ? fields.filter(input => input.value.trim() && input.validity.valid) : fields;
  const sum = selected.reduce((n,input) => n + Number(paper ? input.value : input.dataset.marks), 0);
  document.querySelector("#matrixTotal").textContent = Number(sum.toFixed(paper ? 2 : 4));
  document.querySelector("#criteriaProgress").textContent = `${selected.length} / ${state.rubrics[form.dataset.kind].length} criteria`;
}
async function navigation(button, act) {
  if(["session-form","record-form","assign-form"].includes(act))return manageRecord(act,button.dataset.kind,button.dataset.id);
  if(act==="choose-session"){selectedSession=button.dataset.id;refreshList();document.querySelector("#session-paper-heading")?.focus();return}
  if(["more-list","back-list"].includes(act)){offset+=(act==="more-list"?1:-1)*25;refreshList();return}
  if(act==="demo-file"){
    const doc=button.dataset.doc, title=button.dataset.title;
    const body=doc?title+"\nIMEC rehearsal document. Fictional example for download testing.":`<!doctype html><meta charset="utf-8"><title>IMEC rehearsal</title><style>body{background:#073138;color:white;padding:8vw;font:3vw system-ui}h1{max-width:22ch}</style>IMEC · Demo presentation<h1>${htmlText(title)}</h1>Sample slide for download testing`;
    const a=document.createElement("a");
    a.download=doc?"sample-document.txt":"sample-slide.html";
    a.href=URL.createObjectURL(new Blob([body],{type:doc?"text/plain":"text/html"}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);return;
  }
  if (act === "close" && !button.closest("dialog").querySelector("form[data-saving]")) return button.closest("dialog").close();
  if (act === "mark-paper") {
    const paper=state.papers.find(p=>p.id===button.dataset.id);
    const dialog=document.createElement("dialog");
    dialog.className="score-dialog";
    dialog.setAttribute("aria-labelledby","scoreTitle");
    dialog.innerHTML=paperScorePanel(paper);
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=e=>{if(dialog.querySelector("form").dataset.saving)e.preventDefault()};
    document.body.append(dialog);
    dialog.showModal();
    return;
  }
  if (act === "generate-password") {
    const form = button.closest("form");
    const field = form.elements.password;
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    field.value = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    field.type = "text";
    field.select();
    notify("Copy this password privately. Save the form to apply it.");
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
    statusFilter="";resultsKind="all";page = link.dataset.page;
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
      case "export-selected": {
        const scope=act==="export-selected"?document.querySelector("#report-scope").value:button.dataset.kind||"all";
        if(button.disabled)break;
        const label=button.textContent;
        button.disabled=true;
        button.textContent="Preparing Excel…";
        try {
          const result=await api({action:"excel_results",scope});
          downloadWorkbook(scope==="all"?"IMEC-complete-report.xlsx":`IMEC-${scope}-report.xlsx`,result.workbook);
          notify("Excel report downloaded.");
        } finally {
          button.disabled=false;
          button.textContent=label;
        }
        break;
      }
      case "add-criterion":
      case "remove-criterion":
        editCriteria(button, act);
        break;
      default:
        await navigation(button, act);
    }
  } catch (err) {
    notify(err.message, true);
  }
});
document.addEventListener("change", (e) => {
  if(e.target.name==="mode") e.target.form.querySelector(".meeting").hidden=e.target.value!=="Online";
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
    if (!canSwitchScore()) {
      e.target.value = e.target.dataset.selected;
      return;
    }
    history.replaceState({}, "", `?item=${encodeURIComponent(e.target.value)}`);
    render();
  }
  if (e.target.matches('.rating-form input[type="radio"]')) updateScore(e.target.form);
});
document.addEventListener("input", e => {
  if (e.target.matches("[data-paper-mark]")) updateScore(e.target.form);
});
function showImportReport(type, result) {
  const report = document.querySelector("#importReport");
  if (!report || bulkType !== type) return;
  report.innerHTML = `<div class="${result.errors.length ? "alert" : "success"}"><b>${result.accepted} accepted | ${result.errors.length} rejected</b>
    ${result.errors.map((err) => importError(err)).join("")}</div>${result.generatedWorkbook ? '<p class="help">Save this confidential workbook now. Generated passwords cannot be retrieved again after leaving this page.</p><button type="button" id="generatedCredentials">Download generated passwords</button>' : ""}`;
  if (result.generatedWorkbook) {
    report.querySelector("#generatedCredentials").addEventListener("click", () =>
      downloadWorkbook("IMEC-generated-passwords.xlsx", result.generatedWorkbook));
  }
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
  target.innerHTML = `<div class="${report.errors.length ? "alert" : "success"}"><b>${report.errors.length ? "Nothing saved. Correct the rows below and preview again." : report.ready + " rows ready to import" + replacement + (report.generatedCount ? " · " + report.generatedCount + " passwords will be generated" : "")}</b>
      ${report.errors.map((err) => previewError(err)).join("")}
      ${report.errors.length ? "" : confirmImportButton()}</div>`;
  target
    .querySelector("#confirmImport")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await api(p);
        if (result.report.generatedWorkbook) downloadWorkbook("IMEC-generated-passwords.xlsx", result.report.generatedWorkbook);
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
  if(fd.has("member")) p.members=fd.getAll("member").map(x=>x.trim()).filter(Boolean);
  if (form.dataset.kind) p.kind = form.dataset.kind;
  if (form.dataset.id) p.id = form.dataset.id;
  if (["save_item", "assign", "save_session"].includes(action))
    p.assigned = fd.getAll("assigned");
  if (action === "rubric") p.criteria = readCriteria(form);
  if (action === "score") {
    p.rubric = state.rubrics[p.kind];
    if (p.kind === "paper") p.total=fd.get("total").trim()?Number(fd.get("total")):null;
    else p.levels = p.rubric.map((_, i) => {
      const value = fd.get(`level-${i}`);
      return value === null ? null : Number(value);
    });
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
  if (submit.disabled) return;
  submit.disabled = true;
  const originalLabel = submit.textContent;
  submit.textContent = "Working…";
  form.setAttribute("aria-busy", "true");
  if (form.dataset.action === "score") form.dataset.saving = "true";
  try {
    const { fd, action, p } = formPayload(form);
    if (action === "import") {
      await previewFile(form, fd, p, submit);
      return;
    }
    const result = await api(p);
    form.closest("dialog")?.close();
    if(result.workspace){state=result.workspace;editor={};render()}
    else await load();
    if (result.message) notify(result.message);
  } catch (err) {
    error.textContent = err.message;
  } finally {
    submit.disabled = false;
    submit.textContent = originalLabel;
    form.removeAttribute("aria-busy");
    delete form.dataset.saving;
  }
});
window.addEventListener("popstate", () => {
  offset = 0;
  query = "";
  page = new URL(location.href).searchParams.get("page") || "home";
  if (state) render();
});
window.addEventListener("DOMContentLoaded", ()=>{
  state={user:null};render();load();
}, { once: true });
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
    `<section class="panel danger-panel" aria-labelledby="handoverHeading"><details><summary id="handoverHeading"><strong>Reset all conference data (optional handover)</strong></summary><p>Use this after testing. This permanently removes <b>all</b> sessions, papers, posters, assignments, evaluations, and other user accounts. It restores the default rubrics. Only your current administrator account and this session remain.</p><p>Export any results you need before continuing. This cannot be undone from the portal.</p><ul><li>Other accounts to remove: ${state.users.length - 1}</li><li>Sessions: ${state.paperSessions?.length ?? 0} | Papers: ${state.papers.length} | Posters: ${state.posters.length}</li><li>Evaluations: ${state.scores.length}</li><li>Administrator retained: <b>${htmlText(state.user.username)}</b></li></ul><form data-action="prepare_handover"><label>Your current administrator password<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label><label>Type PREPARE FOR HANDOVER to confirm<input name="confirmation" autocomplete="off" spellcheck="false" required pattern="PREPARE FOR HANDOVER" placeholder="PREPARE FOR HANDOVER"></label><button>Clear conference data and prepare handover</button><p class="form-error" role="alert"></p></form></details></section>`
  );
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
function toolkitLink(id, title, desc) {
  return `<a href="?page=${id}" data-page="${id}"><span class="card-arrow" aria-hidden="true">↗</span><h3>${title}</h3><p>${desc}</p></a>`;
}
function passwordActions(u) {
  return `<button class="secondary small" data-act="preview" data-id="${u.id}">Preview assignments</button><details><summary>Reset password for ${htmlText(u.username)}</summary><form data-action="reset_password" data-id="${u.id}" data-confirm="Reset this password and sign the user out?">${input("password", "New password", "password", 'minlength="12" maxlength="256" autocomplete="new-password"')}<button type="button" class="secondary small" data-act="generate-password">Generate secure password</button><button>Reset password</button><p class="form-error" role="alert"></p></form></details>`;
}
function teamMember(u) {
  return `<article class="team-card"><div class="person"><span class="avatar">${htmlText(u.name[0].toUpperCase())}</span><div><b>${htmlText(u.name)}</b><small>${htmlText(u.username)}</small></div><span class="role">${roleName(u.role)}</span></div>${u.role === "admin" ? "" : passwordActions(u)}</article>`;
}
function staffOption(u, assigned) {
  return `<label class="check"><input type="checkbox" name="assigned" value="${u.id}" ${assigned.includes(u.id) ? "checked" : ""}>${htmlText(u.name)}</label>`;
}
function submissionAttributes(kind) {
  return `maxlength="80" placeholder="${
    {
      paper: "PAPER",
      poster: "POST",
    }[kind]
  }-001"`;
}
function assignmentForm(r, kind, item) {
  const fields = kind === "paper" ? sessionSelect(item.sessionId) + (!item.sessionId && item.chairs.length ? `<p class="help">Legacy judges: ${state.users.filter(u => item.chairs.includes(u.id)).map(u => htmlText(u.name)).join(", ")}. Schedule this paper to assign session handlers.</p>` : "") : staffChecks(kind, item[target(kind)]);
  const form = `<form data-action="assign" data-kind="${kind}" data-id="${htmlText(r.id)}">${fields}<button class="secondary small">${kind === "paper" ? "Save session" : "Save assignment"}</button><p class="form-error" role="alert"></p></form>`;
  return form;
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
function importOption(type, name) {
  return `<option value="${type}" ${type === bulkType ? "selected" : ""}>${htmlText(name)}</option>`;
}
function importGroup(label, options) {
  return `<optgroup label="${label}">${options.map(([type, name]) => importOption(type, name)).join("")}</optgroup>`;
}
function emptyQueue(kind) {
  return `<section class="panel">${empty("You are all caught up. No unevaluated " + plural(kind) + " are assigned to you.")}</section>`;
}
function submissionOption(i, chosen, kind) {
  return `<option value="${i.id}" ${i.id === chosen.id ? "selected" : ""}>${htmlText(i.code)} - ${htmlText(i.title)}</option>`;
}
function performanceChoice(i, j, c) {
  const marks = Math.round((c.max * j / 4) * 10000) / 10000;
  return `<label class="matrix-choice"><input type="radio" name="level-${i}" value="${j}" data-marks="${marks}" required><span class="choice-text"><b>${levels[j]}</b><span class="choice-marks">${marks} marks</span><span class="choice-description">${htmlText(c.descriptions?.[j] || defaults[j])}</span></span></label>`;
}
function criterionRow(c, i) {
  return `<fieldset class="score-criterion"><legend>${htmlText(c.name)}</legend><p class="criterion-max">Maximum ${c.max} marks</p><div class="rating-grid">${levels.map((_, j) => performanceChoice(i, j, c)).join("")}</div></fieldset>`;
}
function scorePanel(pending, chosen, kind, rubric) {
  return `<section class="panel"><label for="itemSelect">Submission to evaluate</label><select id="itemSelect" data-selected="${htmlText(chosen.id)}">${pending.map(i => submissionOption(i, chosen, kind)).join("")}</select></section><section class="panel"><span class="code">${htmlText(chosen.code)}</span><h2>${htmlText(chosen.title)}</h2>${presenterSummary(chosen.extra||{})}<p>Choose one rating for every criterion.</p><form data-action="score" data-confirm="Submit this final evaluation? You cannot change it afterwards." data-kind="${kind}" data-id="${htmlText(chosen.id)}"><div class="rating-form"><div class="matrix-head"><b>Criterion</b>${levels.map(l=>`<b>${l}</b>`).join("")}</div>${state.rubrics[rubric].map((c, i) => criterionRow(c, i)).join("")}</div>${scoreSummary(rubric)}<label>Remarks (optional)<textarea name="remarks" maxlength="1500" rows="3"></textarea></label><p class="help">Review your selections before submitting. Submitted evaluations cannot be changed.</p><button>Submit evaluation</button><p class="form-error" role="alert"></p></form></section>`;
}
function previewAssignment(item, view) {
  return `<div>${presenterSummary(item.extra||{})}</div><p><strong>${htmlText(item.code)}</strong> · ${htmlText(item.title)} · ${view.scores.some((s) => s.item_id === item.id) ? "Complete" : "Pending"}</p>`;
}
function previewGroup(k, view) {
  return `<h3>${streamLabels[k]}</h3>${view[plural(k)].map((item) => previewAssignment(item, view)).join("")}`;
}
function importError(err) {
  return `<div>${htmlText(err)}</div>`;
}
function previewError(err) {
  return `<div>${htmlText(err)}</div>`;
}
function confirmImportButton() {
  return `<button type="button" id="confirmImport">Confirm import</button>`;
}
