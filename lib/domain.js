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
export function addItem(d, p) {
  const { collection, target } = kindInfo(p.kind),
    code = text(p.code, 80),
    title = text(p.title, 500);
  if (d[collection].some((i) => i.code.toLowerCase() === code.toLowerCase()))
    fail("Submission code already exists.");
  d[collection].push({
    id: randomUUID(),
    code,
    title,
    [target]: assignments(d, p.kind, p.assigned || []),
  });
}
export function assignItem(d, p) {
  const { collection, target } = kindInfo(p.kind),
    item = d[collection].find((i) => i.id === p.id);
  if (!item) fail("Submission not found.", 404);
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
  if (!item?.[target].includes(user.id))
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
  if (
    !Array.isArray(p.levels) ||
    p.levels.length !== rubric.length ||
    p.levels.some((v) => !Number.isInteger(v) || v < 0 || v > 4)
  )
    fail("Select one performance level for every criterion.");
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
    marks: rubric.map((c, i) =>
      new Decimal(c.max).times(p.levels[i]).div(4).toNumber(),
    ),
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
export function results(d, kind) {
  const { collection, target } = kindInfo(kind);
  const index = scoresByItem(d, kind);
  const rows = d[collection].map((item) => {
    const stats = index.get(item.id);
    const count = stats?.count ?? 0;
    const assigned = item[target].length;
    return {
      id: item.id,
      code: item.code,
      title: item.title,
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
      papers: d.papers,
      posters: d.posters,
      scores: d.scores.filter(s => ["paper","poster"].includes(s.kind)),
      results: {
        paper: results(d, "paper"),
        poster: results(d, "poster"),
      },
    };

  const visible = { ...base, rubrics: {}, scores: [] };
  for (const kind of ["paper", "poster"]) {
    const { collection, target, role } = kindInfo(kind);
    if (role !== user.role) continue;
    const assigned = d[collection].filter((item) =>
      item[target].includes(user.id),
    );
    if (!assigned.length && !["paper", "poster"].includes(kind)) continue;
    visible[collection] = assigned.map(({ id, code, title, category }) => ({
      id,
      code,
      title,
      category,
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
  papers: ["code", "title"],
  paper_assignments: ["paper_code", "chair_username"],
  paper_rubric: ["criterion", "maximum"],
};
export function importHeaders(type, head) {
  const headers = templates[type];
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
    values,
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
