import Decimal from "decimal.js";
import { parse } from "csv-parse/sync";
import { promisify } from "node:util";
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export async function prepareHash(password) {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 256
  )
    fail("Passwords must contain 12–256 characters.");
  const salt = randomBytes(16).toString("hex");
  const key = await promisify(scrypt)(password, salt, 64, params);
  return "scrypt:" + salt + ":" + key.toString("hex");
}
import {
  randomBytes,
  randomUUID,
  scryptSync,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
export const levels = ["Poor", "Average", "Good", "Very Good", "Excellent"];
const defaultPosterRubric = () => [
  { name: "Technical and scientific content", max: 30 },
  { name: "Visual design and readability", max: 25 },
  { name: "Originality and relevance", max: 25 },
  { name: "Explanation and questions", max: 20 },
];
export const descriptions = [
  "Does not demonstrate the criterion",
  "Limited evidence of the criterion",
  "Meets basic expectations",
  "Strong performance with minor gaps",
  "Exceptional, thorough performance",
];
export function freshState() {
  return {
    staffAccountsActive: false,
    users: [],
    papers: [],
    paperSessions: [],
    posters: [],
    scores: [],
    sessions: [],
    attempts: [],
    rubrics: {
      paper: [
        { name: "Presentation quality", max: 30 },
        { name: "Technical content", max: 30 },
        { name: "Communication", max: 20 },
        { name: "Questions & answers", max: 20 },
      ],
      poster: defaultPosterRubric(),
    },
  };
}
export class PortalError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const fail = (msg, status) => {
  throw new PortalError(msg, status);
};
const text = (v, max = 200) => {
  if (typeof v !== "string" || !v.trim() || v.includes("\0") || v.length > max)
    fail("Provide a valid value (maximum " + max + " characters).");
  return v.trim();
};
export const digest = (v) => createHash("sha256").update(v).digest("hex");
export function hashPassword(password) {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 256
  )
    fail("Passwords must contain 12–256 characters.");
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${scryptSync(password, salt, 64, params).toString("hex")}`;
}
export async function verifyPassword(password, hash) {
  if (typeof password !== "string" || password.length > 256) return false;
  const [, salt, key] = (hash || "").split(":");
  if (!salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = await promisify(scrypt)(password, salt, 64, params);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function username(v) {
  const value = text(v, 80);
  if (!/^[a-zA-Z0-9_.@-]{3,80}$/.test(value))
    fail(
      "Username must be 3–80 letters, numbers, dots, @, hyphens or underscores.",
    );
  return value;
}
function kindInfo(kind) {
  if (!["paper", "poster"].includes(kind))
    fail("Invalid submission category.");
  return {
    collection: kind + "s",
    target: kind === "paper" ? "chairs" : "evaluators",
    role: kind === "paper" ? "session_handler" : "poster_evaluator",
  };
}
function assignments(d, kind, ids) {
  const { role } = kindInfo(kind);
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string"))
    fail("Invalid assignments.");
  const set = [...new Set(ids)];
  if (kind !== "paper" && set.length > 3)
    fail("A " + kind + " can have at most three evaluators.");
  if (set.some((id) => !d.users.some((u) => u.id === id && u.role === role)))
    fail("Assigned person has the wrong role.");
  return set;
}
export function addUser(d, p, preparedHash) {
  const name = text(p.name, 120),
    user = username(p.username);
  if (!["session_handler", "poster_evaluator"].includes(p.role))
    fail("Choose Session Handler or Poster Evaluator.");
  if (d.users.some((u) => u.username.toLowerCase() === user.toLowerCase()))
    fail("Username already exists.");
  d.users.push({
    id: randomUUID(),
    name,
    username: user,
    role: p.role,
    hash: preparedHash ?? hashPassword(p.password),
  });
}
// Conference paper sessions are distinct from authentication sessions.
const paperSessions = (d) => d.paperSessions ?? [];
const sessionById = (d, id) => paperSessions(d).find(s => s.id === id);
function paperJudges(d, paper) {
  return paper.sessionId ? sessionById(d, paper.sessionId)?.handlers ?? [] : paper.chairs;
}
function ensureScorersRemain(d, paper, handlers) {
  if (d.scores.some(s => s.kind === "paper" && s.item_id === paper.id && !handlers.includes(s.user_id)))
    fail("Cannot remove a judge who has already scored this paper.", 409);
}
function sessionDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail("Use a date in YYYY-MM-DD format.");
  const date = new Date(value + "T00:00:00Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    fail("Enter a valid session date.");
  return value;
}
function sessionTime(value) {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
    fail("Use 24-hour time in HH:MM format.");
  return value;
}
const normalizedVenue = (v) => v.toLowerCase().replace(/\s+/g, " ");
export function savePaperSession(d, p) {
  const existing = p.id ? sessionById(d, p.id) : null;
  if (p.id && !existing) fail("Session not found.", 404);
  const candidate = {
    id: existing?.id ?? randomUUID(),
    code: text(p.code, 80),
    title: text(p.title, 200),
    venue: text(p.venue, 200),
    date: sessionDate(p.date),
    startTime: sessionTime(p.startTime),
    endTime: sessionTime(p.endTime),
    handlers: assignments(d, "paper", p.assigned ?? []),
  };
  if (candidate.startTime >= candidate.endTime)
    fail("The end time must be after the start time.");
  for (const other of paperSessions(d)) {
    if (other.id === candidate.id) continue;
    if (other.code.toLowerCase() === candidate.code.toLowerCase())
      fail("Session code already exists.", 409);
    if (other.date !== candidate.date || other.startTime >= candidate.endTime || candidate.startTime >= other.endTime)
      continue;
    if (normalizedVenue(other.venue) === normalizedVenue(candidate.venue))
      fail("This venue is already booked for an overlapping session.", 409);
    if (other.handlers.some(id => candidate.handlers.includes(id)))
      fail("A session handler is already assigned to an overlapping session.", 409);
  }
  for (const paper of d.papers.filter(item => item.sessionId === candidate.id))
    ensureScorersRemain(d, paper, candidate.handlers);
  if (existing) Object.assign(existing, candidate);
  else (d.paperSessions ??= []).push(candidate);
  return candidate;
}
export function schedulePaper(d, paper, sessionId) {
  const session = sessionId ? sessionById(d, sessionId) : null;
  if (sessionId && !session) fail("Session not found.", 404);
  // Scored papers can be scheduled or transferred only if all existing judges remain assigned.
  ensureScorersRemain(d, paper, session?.handlers ?? []);
  if (session) paper.sessionId = session.id;
  else delete paper.sessionId;
  paper.chairs = [];
}
function addSessionHandler(d, session, user) {
  if (session.handlers.includes(user.id)) fail("Session handler already assigned.", 409);
  savePaperSession(d, {...session, assigned: [...session.handlers, user.id]});
}
function sessionDetails(session) {
  const { id, code, title, venue, date, startTime, endTime } = session;
  return {id, code, title, venue, date, startTime, endTime};
}
function sortedPaperSessions(d) {
  return [...paperSessions(d)].sort((a,b) =>
    a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.code.localeCompare(b.code));
}
// Paper metadata is optional for legacy records and can be completed after listing.
export const paperFields = ["authors", "presenter_name", "affiliation", "contact_phone", "contact_email"];
function paperDetails(item) {
  return Object.fromEntries(paperFields.map(key => [key, item[key] ?? ""]));
}
function validatePaperDetails(p) {
  const optional = (key, max) => {
    const value = p[key];
    if (value === undefined || value === null || value === "") return "";
    if (typeof value !== "string" || value.length > max || /[\x00-\x1f\x7f]/.test(value))
      fail("Invalid " + key.replaceAll("_", " ") + " (maximum " + max + " characters).");
    return value.trim();
  };
  let phone = optional("contact_phone", 40);
  if (phone) {
    phone = phone.replace(/[ ()-]/g, "");
    if (phone.startsWith("00")) phone = "+" + phone.slice(2);
    if (/^03\d{9}$/.test(phone)) phone = "+92" + phone.slice(1);
    if (!/^\+[1-9]\d{7,14}$/.test(phone))
      fail("Use a phone number with country code (e.g. +923001234567), or a Pakistani mobile number starting with 03.");
  }
  const email = optional("contact_email", 254);
  if (email && !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email))
    fail("Provide a valid contact email.");
  return {authors: optional("authors", 500), presenter_name: optional("presenter_name", 150),
    affiliation: optional("affiliation", 300), contact_phone: phone, contact_email: email};
}
function logistics(p,kind) {
  const get=(key,max=150)=>p[key] == null || p[key]==="" ? "" : text(p[key],max);
  const mode=get("mode") || "In person";
  if(!["Online","In person"].includes(mode)) fail("Choose a participation mode.");
  function link(key) {
    const value=get(key,1500);
    if(!value) return "";
    let url;
    try { url=new URL(value); } catch { fail("Invalid link. Use an HTTPS URL."); }
    if(url.protocol!=="https:" || url.username || url.password) fail("Use HTTPS links without embedded credentials.");
    if(key==="zoom" && !/(^|\.)zoom\.(us|com|com\.cn)$/.test(url.hostname)) fail("Use a Zoom meeting link.");
    return url.href;
  }
  const zoom=mode==="Online"?link("zoom"):"";
  if(mode==="Online"&&!zoom) fail("Enter the Zoom meeting link.");
  const members=p.members??[];
  if(!Array.isArray(members)||members.length>(kind==="poster"?4:20)) fail("Too many team members.");
  return {team:get("team"),members:members.filter(x=>x!=="").map(x=>text(x,150)),mode,zoom,
    presentation:link("presentation"),document:link("document"),
    ...(kind==="poster"?validatePaperDetails(p):{})};
}
export function editPaperDetails(d, p) {
  const kind=p.kind??"paper";
  const paper = d[kindInfo(kind).collection].find(item => item.id === p.id);
  if (!paper) fail("Paper not found.", 404);
  const values={...paper,...paper.extra,...p};
  Object.assign(paper,{extra:logistics(values,kind)},kind==="paper"?validatePaperDetails(values):{});
}
export function addItem(d, p) {
  const { collection, target } = kindInfo(p.kind),
    code = text(p.code, 80),
    title = text(p.title, 500);
  if (d[collection].some((i) => i.code.toLowerCase() === code.toLowerCase()))
    fail("Submission code already exists.");
  const item = {
    id: randomUUID(),
    code,
    title,
    extra:logistics(p,p.kind),
    [target]: assignments(d, p.kind, p.assigned || []),
    ...(p.kind === "paper" ? validatePaperDetails(p) : {}),
  };
  if (p.kind === "paper" && p.sessionId) {
    if (item.chairs.length) fail("Assign judges through the session.");
    schedulePaper(d, item, p.sessionId);
  }
  if (p.kind === "poster" && p.sessionId) fail("Only papers belong to paper sessions.");
  d[collection].push(item);
}
export function assignItem(d, p) {
  const { collection, target } = kindInfo(p.kind),
    item = d[collection].find((i) => i.id === p.id);
  if (!item) fail("Submission not found.", 404);
  if (p.kind === "paper" && Object.hasOwn(p, "sessionId")) {
    schedulePaper(d, item, p.sessionId);
    return;
  }
  if (p.kind === "paper" && item.sessionId)
    fail("Edit the session to change its assigned judges.", 409);
  const ids = assignments(d, p.kind, p.assigned);
  if (
    d.scores.some(
      (s) =>
        s.kind === p.kind && s.item_id === item.id && !ids.includes(s.user_id),
    )
  )
    fail("Cannot remove someone who has already evaluated this submission.");
  item[target] = ids;
}
export function saveRubric(d, p) {
  kindInfo(p.kind);
  const locked = d.scores.some(s => s.kind === p.kind);
  if (locked) fail("This rubric is locked because scoring has started.", 409);
  if (
    !Array.isArray(p.criteria) ||
    p.criteria.length < 1 ||
    p.criteria.length > 15
  )
    fail("Provide 1–15 criteria.");
  const names = new Set();
  d.rubrics[p.kind] = p.criteria.map((c) => {
    if (!c || typeof c !== "object") fail("Invalid criterion.");
    const name = text(c.name, 150),
      max = Number(c.max);
    if (
      !Number.isFinite(max) ||
      max <= 0 ||
      max > 1000 ||
      new Decimal(max).decimalPlaces() > 2
    )
      fail(
        "Maximum marks must be greater than zero and at most 1,000 with up to two decimal places.",
      );
    if (names.has(name.toLowerCase())) fail("Criterion names must be unique.");
    names.add(name.toLowerCase());
    if (
      c.descriptions !== undefined &&
      (!Array.isArray(c.descriptions) || c.descriptions.length !== 5)
    )
      fail("Provide all five descriptions.");
    return {
      name,
      max,
      descriptions: descriptions.map((fallback, i) =>
        c.descriptions?.[i] ? text(c.descriptions[i], 500) : fallback,
      ),
    };
  });
}
export function submitScore(d, p, user) {
  const { collection, target, role } = kindInfo(p.kind);
  if (user.role !== role)
    fail("This evaluation is not permitted for your role.", 403);
  const item = d[collection].find((i) => i.id === p.id);
  if (!item || !(p.kind === "paper" ? paperJudges(d, item) : item[target]).includes(user.id))
    fail("You are not assigned to this submission.", 403);
  if (
    d.scores.some(
      (s) => s.kind === p.kind && s.item_id === p.id && s.user_id === user.id,
    )
  )
    fail("Already evaluated. Duplicate submissions are not permitted.", 409);
  const rubric = d.rubrics[p.kind];
  if (p.rubric && JSON.stringify(p.rubric) !== JSON.stringify(rubric))
    fail("The rubric changed. Refresh before scoring.", 409);
  let marks;
  if(p.kind==="paper" && p.total!==undefined) {
    const max=rubric.reduce((sum,c)=>sum.plus(c.max),new Decimal(0));
    if(typeof p.total!=="number" || !Number.isFinite(p.total) || p.total<0 || max.lt(p.total) || new Decimal(p.total).decimalPlaces()>2)
      fail("Enter a valid total within the maximum, with up to two decimals.");
    marks=[p.total];
  } else if (p.kind === "paper" && p.marks !== undefined) {
    if (!Array.isArray(p.marks) || p.marks.length !== rubric.length ||
        p.marks.some((v,i) => typeof v !== "number" || !Number.isFinite(v) || v < 0 ||
          v > rubric[i].max || new Decimal(v).decimalPlaces() > 2))
      fail("Enter marks for every criterion, within its maximum, with up to two decimal places.");
    marks = p.marks;
  } else {
    if (!Array.isArray(p.levels) || p.levels.length !== rubric.length ||
        p.levels.some(v => !Number.isInteger(v) || v < 0 || v > 4))
      fail("Select one performance level for every criterion.");
    marks = rubric.map((c,i) => new Decimal(c.max).times(p.levels[i]).div(4).toNumber());
  }
  if (
    p.remarks !== undefined &&
    (typeof p.remarks !== "string" || p.remarks.length > 1500)
  )
    fail("Remarks must be at most 1,500 characters.");
  d.scores.push({
    id: randomUUID(),
    kind: p.kind,
    item_id: p.id,
    user_id: user.id,
    marks,
    remarks: p.remarks || "",
    submitted_at: new Date().toISOString(),
  });
}

const roundScore = (value) =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
function scoresByItem(d, kind) {
  const index = new Map();
  for (const score of d.scores) {
    if (score.kind !== kind) continue;
    const row = index.get(score.item_id) ?? { count: 0, total: new Decimal(0) };
    row.count++;
    row.total = row.total.plus(Decimal.sum(...score.marks));
    index.set(score.item_id, row);
  }
  return index;
}
function rankRows(rows, field) {
  rows.sort(
    (a, b) =>
      Number(b.complete) - Number(a.complete) ||
      (b[field] ?? -1) - (a[field] ?? -1) ||
      a.code.localeCompare(b.code, "en"),
  );
  let rank = 0;
  for (const [i, row] of rows.entries()) {
    if (row[field] !== rows[i - 1]?.[field]) rank = i + 1;
    row.rank = row.complete ? rank : null;
  }
  return rows;
}
// Legacy identity numbers are never returned to portal clients or report generation.
function publicExtra(extra) {
  const {cnic, ...visible} = extra ?? {};
  return visible;
}
export function results(d, kind) {
  const { collection, target } = kindInfo(kind);
  const index = scoresByItem(d, kind);
  const rows = d[collection].map((item) => {
    const stats = index.get(item.id);
    const count = stats?.count ?? 0;
    const assigned = (kind === "paper" ? paperJudges(d, item) : item[target]).length;
    const session = kind === "paper" && sessionById(d, item.sessionId);
    return {
      id: item.id,
      code: item.code,
      title: item.title, extra:publicExtra(item.extra),
      ...(kind === "paper" ? { ...paperDetails(item), session: session ? sessionDetails(session) : null } : {}),
      assigned,
      count,
      complete: count > 0 && count === assigned,
      average: count ? roundScore(stats.total.div(count)) : null,
    };
  });
  return rankRows(rows, "average");
}
export function publicState(d, user) {
  if (!user) return { needsSetup: d.users.length === 0, user: null };
  const cleanUser = ({ hash, ...account }) => account;
  const base = { user: cleanUser(user) };
  if (user.role === "admin")
    return {
      ...base,
      rubrics: {paper:d.rubrics.paper, poster:d.rubrics.poster},
      staffAccountsActive: d.staffAccountsActive === true,
      users: d.users.map(cleanUser),
      papers: d.papers.map(p => ({...p, extra:publicExtra(p.extra), ...paperDetails(p), chairs: paperJudges(d, p)})),
      paperSessions: sortedPaperSessions(d),
      posters: d.posters.map(p=>({...p,extra:publicExtra(p.extra)})),
      scores: d.scores.filter(s => ["paper","poster"].includes(s.kind)),
      results: {
        paper: results(d, "paper"),
        poster: results(d, "poster"),
      },
    };

  const visible = { ...base, rubrics: {}, scores: [] };
  if (user.role === "session_handler")
    visible.paperSessions = sortedPaperSessions(d).filter(s => s.handlers.includes(user.id)).map(sessionDetails);
  for (const kind of ["paper", "poster"]) {
    const { collection, target, role } = kindInfo(kind);
    if (role !== user.role) continue;
    const assigned = d[collection].filter((item) =>
      (kind === "paper" ? paperJudges(d, item) : item[target]).includes(user.id),
    );
    if (!assigned.length && !["paper", "poster"].includes(kind)) continue;
    visible[collection] = assigned.map(item => ({
      id: item.id, code: item.code, title: item.title, extra:kind==="paper"?publicExtra(item.extra):{
        presenter_name:item.extra?.presenter_name||"",affiliation:item.extra?.affiliation||"",team:item.extra?.team||"",members:item.extra?.members||[]
      }, ...(kind === "paper" ? {...paperDetails(item), sessionId: item.sessionId ?? null} : {}),
    }));
    const ids = new Set(assigned.map((item) => item.id));
    for (const item of assigned) {
      const key = kind;
      visible.rubrics[key] = d.rubrics[key];
    }
    visible.scores.push(
      ...d.scores.filter(
        (score) =>
          score.user_id === user.id &&
          score.kind === kind &&
          ids.has(score.item_id),
      ),
    );
  }
  return visible;
}
export function csvRows(raw) {
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > 1048576)
    fail("CSV must be at most 1 MB.");

  try {
    const rows = parse(raw, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      max_record_size: 1048576,
    }).filter((row) => row.some((v) => v.trim()));
    if (rows.length > 2001) fail("Maximum 2,000 data rows.");
    return rows;
  } catch (e) {
    if (e instanceof PortalError) throw e;
    fail("Malformed CSV. Check quotes and column separators.");
  }
}
export const templates = {
  posters: ["code", "title"],
  poster_assignments: ["poster_code", "evaluator_username"],
  poster_rubric: ["criterion", "maximum"],
  users: ["name", "username", "role", "password"],
  papers: ["code", "title", ...paperFields],
  sessions: ["code", "title", "venue", "date", "start_time", "end_time"],
  session_handlers: ["session_code", "handler_username"],
  paper_sessions: ["paper_code", "session_code"],
  paper_assignments: ["paper_code", "chair_username"],
  paper_rubric: ["criterion", "maximum"],
};
export function importHeaders(type, head) {
  const headers = templates[type];
  if (type === "papers" && head?.length === 2 && head[0] === "code" && head[1] === "title") return head;
  if (
    head?.length === headers.length &&
    headers.every((value, i) => head[i] === value)
  )
    return headers;
  return null;
}
export function csvData(p) {
  if (typeof p.type !== "string" || !Object.hasOwn(templates, p.type))
    fail("Invalid CSV type.");
  const headers = templates[p.type];
  const [head, ...rows] = csvRows(p.csv);
  const actual = importHeaders(
    p.type,
    head?.map((v) => v.trim().toLowerCase()),
  );
  if (!actual) fail("Expected header: " + headers.join(","));
  if (!rows.length) fail("CSV has no data rows.");
  return rows.map((values, i) => ({
    values: actual.length === headers.length ? values : [...values, ...Array(headers.length - actual.length).fill("")],
    number: i + 2,
    error:
      values.length !== actual.length
        ? "Incorrect number of columns."
        : undefined,
  }));
}
export function importCSV(d, p) {
  return importRows(d, p.type, csvData(p));
}

function importKind(type) {
  for (const kind of ["paper", "poster"])
    if (type.startsWith(kind)) return kind;
  return null;
}
function applyImportRow(d, type, kind, row, criteria, hash) {
  const headers = templates[type];
  if (type === "users") addUser(d, row, hash);
  else if (type === "sessions") {
    savePaperSession(d, {...row, startTime: row.start_time, endTime: row.end_time});
  } else if (type === "session_handlers") {
    const session = paperSessions(d).find(s => s.code.toLowerCase() === row.session_code.toLowerCase());
    const user = d.users.find(u => u.username.toLowerCase() === row.handler_username.toLowerCase() && u.role === "session_handler");
    if (!session || !user) fail("Unknown session or session handler.");
    addSessionHandler(d, session, user);
  } else if (type === "paper_sessions") {
    const session = paperSessions(d).find(s => s.code.toLowerCase() === row.session_code.toLowerCase());
    const paper = d.papers.find(p => p.code.toLowerCase() === row.paper_code.toLowerCase());
    if (!session || !paper) fail("Unknown paper or session.");
    if (paper.sessionId) fail("Paper already belongs to a session. Change its session in Papers.");
    schedulePaper(d, paper, session.id);
  }
  else if (
    type === "papers" ||
    type === "posters"
  ) {
    addItem(d, { ...row, kind });
  } else if (type.endsWith("_assignments")) {
    const { collection, target, role } = kindInfo(kind);
    const item = d[collection].find(
      (v) => v.code.toLowerCase() === row[headers[0]].toLowerCase(),
    );
    const user = d.users.find(
      (v) =>
        v.username.toLowerCase() === row[headers[1]].toLowerCase() &&
        v.role === role,
    );
    if (!item || !user) fail("Unknown submission or staff member.");
    if (item[target].includes(user.id)) fail("Assignment already exists.");
    assignItem(d, {
      kind,
      id: item.id,
      assigned: [...item[target], user.id],
    });
  } else {
    const candidate = { name: row.criterion, max: Number(row.maximum) };
    saveRubric(
      { ...d, rubrics: {} },
      { kind, criteria: [...criteria, candidate] },
    );
    criteria.push(candidate);
  }
}
function validateBatch(type, rows) {
  if (!Object.hasOwn(templates, type)) fail("Invalid import type.");
  if (!rows.length) fail("The file has no data rows.");
  if (rows.length > 2000) fail("Maximum 2,000 data rows.");
  if (type === "users" && rows.length > 50)
    fail("Import at most 50 user accounts per upload.");
}
export function importRows(
  d,
  type,
  rows,
  { preview = false, hashes = new Map() } = {},
) {
  validateBatch(type, rows);
  const headers = templates[type];
  let accepted = 0;
  const errors = [],
    criteria = [];
  const kind = importKind(type);
  for (const { values, number, error } of rows) {
    try {
      if (error) fail(error);
      if (values.length !== headers.length)
        fail("Incorrect number of columns.");
      const row = Object.fromEntries(
        headers.map((header, index) => [
          header,
          header === "password" ? values[index] : values[index].trim(),
        ]),
      );
      applyImportRow(d, type, kind, row, criteria, hashes.get(number));
      accepted++;
    } catch (e) {
      if (!(e instanceof PortalError)) throw e;
      errors.push("Row " + number + ": " + e.message);
    }
  }
  if (criteria.length) saveRubric(d, { kind, criteria });
  return { accepted, errors };
}
export function exportCSV(rows) {
  const cell = (v) =>
    '"' +
    String(v ?? "")
      .replace(/^[=+\-@\t\r]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  return rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
