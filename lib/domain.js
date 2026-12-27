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
const defaultProjectRubric = () => [
  { name: "Innovation", max: 25 },
  { name: "Technical implementation", max: 25 },
  { name: "Engineering design", max: 25 },
  { name: "Impact & demonstration", max: 25 },
];
export const defaultDashboardRubric = () => [
  { name: "Data accuracy and relevance", max: 25 },
  { name: "Visualization and readability", max: 25 },
  { name: "Usability and interactivity", max: 25 },
  { name: "Technical implementation and demonstration", max: 25 },
];
const defaultPosterRubric = () => [
  { name: "Technical and scientific content", max: 30 },
  { name: "Visual design and readability", max: 25 },
  { name: "Originality and relevance", max: 25 },
  { name: "Explanation and questions", max: 20 },
];
const projectCategory = (item) => item.category ?? "lab";
function validProjectCategory(category) {
  if (category !== "lab" && category !== "course")
    fail("Choose Lab projects or Course projects.");
  return category;
}
const rubricKind = (kind, item) =>
  kind === "project" && projectCategory(item) === "course"
    ? "course_project"
    : kind;
const rubricFor = (d, kind) => d.rubrics[kind] ?? defaultProjectRubric();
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
    projects: [],
    dashboards: [],
    posters: [],
    scores: [],
    reviewerScores: [],
    sessions: [],
    attempts: [],
    rubrics: {
      paper: [
        { name: "Presentation quality", max: 30 },
        { name: "Technical content", max: 30 },
        { name: "Communication", max: 20 },
        { name: "Questions & answers", max: 20 },
      ],
      project: defaultProjectRubric(),
      course_project: defaultProjectRubric(),
      dashboard: defaultDashboardRubric(),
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
  if (!["paper", "project", "dashboard", "poster"].includes(kind))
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
  const category =
    p.kind === "project"
      ? validProjectCategory(p.category ?? "lab")
      : undefined;
  d[collection].push({
    id: randomUUID(),
    code,
    title,
    ...(category ? { category } : {}),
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
  if (p.kind === "project" && p.category !== undefined) {
    const category = validProjectCategory(p.category);
    if (
      category !== projectCategory(item) &&
      d.scores.some((s) => s.kind === "project" && s.item_id === item.id)
    ) {
      fail(
        "Cannot change the category after this project has been evaluated.",
        409,
      );
    }
    item.category = category;
  }
  item[target] = ids;
}
export function saveRubric(d, p) {
  if (p.kind !== "course_project") kindInfo(p.kind);
  const locked =
    p.kind !== "project" && p.kind !== "course_project"
      ? d.scores.some((s) => s.kind === p.kind)
      : d.projects.some(
          (item) =>
            rubricKind("project", item) === p.kind &&
            d.scores.some((s) => s.kind === "project" && s.item_id === item.id),
        );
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
  if (p.kind === "project" && (p.category ?? "lab") !== projectCategory(item))
    fail("This project category changed. Refresh and try again.", 409);
  const rubric = rubricFor(d, rubricKind(p.kind, item));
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

const requiredReviews = (d) => d.requiredReviews ?? 1;
export function savePolicy(d, p) {
  if (d.scores.length || d.reviewerScores?.length)
    fail("Scoring has started. Reviewer count is locked.", 409);
  const count = Number(p.requiredReviews);
  if (!Number.isInteger(count) || count < 1 || count > 50)
    fail("Select 1 to 50 reviewers per paper.");
  d.requiredReviews = count;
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
      ...(kind === "project" ? { category: projectCategory(item) } : {}),
      assigned,
      count,
      complete: count > 0 && count === assigned,
      average: count ? roundScore(stats.total.div(count)) : null,
    };
  });
  return rankRows(rows, "average");
}
function reviewerNumber(value, label) {
  if (
    (typeof value !== "number" &&
      (typeof value !== "string" ||
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))) ||
    !Number.isFinite(Number(value))
  )
    fail("Enter a numeric " + label + ".");
  return Number(value);
}
function reviewerScore(d, p) {
  const code = text(p.paper_code, 80).toLowerCase();
  const paper = d.papers.find((item) => item.code.toLowerCase() === code);
  if (!paper) fail("Unknown paper code: " + p.paper_code);
  const score = reviewerNumber(p.reviewer_score, "reviewer score");
  const rawMaximum = p.reviewer_maximum;
  const maximum =
    rawMaximum === undefined ||
    (typeof rawMaximum === "string" && !rawMaximum.trim())
      ? 100
      : reviewerNumber(rawMaximum, "reviewer maximum");
  if (maximum <= 0) fail("Reviewer maximum must be greater than zero.");
  if (score < 0 || score > maximum)
    fail("Reviewer score must be between zero and the reviewer maximum.");

  const rawId = p.reviewer_id?.trim?.() || "";
  if (!rawId && requiredReviews(d) > 1)
    fail("Reviewer ID is required for multiple reviews.");
  const reviewerId = rawId || "default";
  if (!/^[a-zA-Z0-9_.@-]{1,80}$/.test(reviewerId))
    fail("Enter a valid reviewer ID.");
  return { item_id: paper.id, code: paper.code, score, maximum, reviewerId };
}
function reviewIndex(d) {
  const index = new Map();
  for (const entry of d.reviewerScores ?? []) {
    const list = index.get(entry.item_id) ?? [];
    list.push(entry);
    index.set(entry.item_id, list);
  }
  return index;
}
function checkReview(d, index, entry) {
  const list = index.get(entry.item_id) ?? [];
  if (
    list.some(
      (r) =>
        (r.reviewerId ?? "default").toLowerCase() ===
        entry.reviewerId.toLowerCase(),
    )
  )
    fail("This reviewer already scored this paper.", 409);
  if (list.length >= requiredReviews(d))
    fail("All reviewer scores have been recorded.", 409);
  list.push(entry);
  index.set(entry.item_id, list);
}
export function saveReviewerScore(d, p) {
  const entry = reviewerScore(d, p);
  checkReview(d, reviewIndex(d), entry);
  d.reviewerScores ??= [];
  d.reviewerScores.push(entry);
}
function importReviewerScores(d, rows, preview) {
  const index = reviewIndex(d),
    entries = [],
    errors = [];
  for (const { values, number, error } of rows) {
    try {
      if (error) fail(error);
      if (values.length < 2 || values.length > 4)
        fail("Incorrect number of columns.");
      const entry = reviewerScore(
        d,
        Object.fromEntries(
          templates.reviewer_scores.map((key, i) => [key, values[i]]),
        ),
      );
      checkReview(d, index, entry);
      entries.push(entry);
    } catch (e) {
      if (!(e instanceof PortalError)) throw e;
      errors.push("Row " + number + ": " + e.message);
    }
  }
  if (preview) return { accepted: 0, errors, entries };
  if (errors.length) return { accepted: 0, errors };
  d.reviewerScores ??= [];
  d.reviewerScores.push(...entries);
  return { accepted: entries.length, errors };
}
function reviewPercent(reviews) {
  if (!reviews.length) return null;
  const percentages = reviews.map((r) =>
    new Decimal(r.score).times(100).div(r.maximum ?? 100),
  );
  return Decimal.sum(...percentages).div(reviews.length);
}
function paperResult(item, stats, reviews, maximum, expected) {
  const count = stats?.count ?? 0;
  const assigned = item.chairs?.length ?? count;
  const presentation = count
    ? stats.total.times(100).div(maximum.times(count))
    : null;
  const review = reviewPercent(reviews);
  const complete =
    count > 0 && count === assigned && reviews.length === expected;
  // Both percentages contribute up to 5 points. Never use rounded components to rank.
  const finalScore = complete
    ? roundScore(presentation.plus(review).div(20))
    : null;
  return {
    id: item.id,
    code: item.code,
    title: item.title,
    count,
    assigned,
    complete,
    presentationPct: presentation ? roundScore(presentation) : null,
    reviewerPct: review ? roundScore(review) : null,
    presentationWeighted: presentation
      ? roundScore(presentation.div(20))
      : null,
    reviewerWeighted: review ? roundScore(review.div(20)) : null,
    finalScore,
    reviewCount: reviews.length,
    requiredReviews: expected,
    reviews,
    reviewerScore: reviews[0]?.score ?? null,
    reviewerMaximum: reviews[0]?.maximum ?? null,
  };
}
export function paperRanking(d) {
  const maximum = Decimal.sum(...rubricFor(d, "paper").map((c) => c.max));
  const index = reviewIndex(d),
    presentations = scoresByItem(d, "paper");
  return rankRows(
    d.papers.map((item) =>
      paperResult(
        item,
        presentations.get(item.id),
        index.get(item.id) ?? [],
        maximum,
        requiredReviews(d),
      ),
    ),
    "finalScore",
  );
}
export function publicState(d, user) {
  if (!user) return { needsSetup: d.users.length === 0, user: null };
  const cleanUser = ({ hash, ...account }) => account;
  const base = { user: cleanUser(user) };
  if (user.role === "admin")
    return {
      ...base,
      rubrics: { ...d.rubrics, course_project: rubricFor(d, "course_project") },
      staffAccountsActive: d.staffAccountsActive === true,
      users: d.users.map(cleanUser),
      papers: d.papers,
      projects: d.projects,
      dashboards: d.dashboards,
      posters: d.posters,
      scores: d.scores,
      requiredReviews: requiredReviews(d),
      paperRanking: paperRanking(d),
      results: {
        paper: results(d, "paper"),
        project: results(d, "project"),
        dashboard: results(d, "dashboard"),
        poster: results(d, "poster"),
      },
    };

  const visible = { ...base, rubrics: {}, scores: [] };
  for (const kind of ["paper", "poster", "project", "dashboard"]) {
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
      const key = rubricKind(kind, item);
      visible.rubrics[key] = rubricFor(d, key);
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
const projectImportCategories = {
  lab_projects: "lab",
  course_projects: "course",
};
export const templates = {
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
export const legacyProjectHeaders = ["code", "title"];
export function importHeaders(type, head) {
  const headers = templates[type];
  if (
    type === "projects" &&
    head?.length === 2 &&
    legacyProjectHeaders.every((value, i) => head[i] === value)
  )
    return legacyProjectHeaders;
  if (
    type === "reviewer_scores" &&
    [2, 3].includes(head?.length) &&
    head.every((value, i) => value === headers[i])
  )
    return headers.slice(0, head.length);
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
    values:
      actual === legacyProjectHeaders && values.length === 2
        ? [...values, "lab"]
        : values,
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
  for (const kind of ["paper", "poster", "dashboard"])
    if (type.startsWith(kind)) return kind;
  return type === "course_project_rubric" ? "course_project" : "project";
}
function applyImportRow(d, type, kind, row, criteria, hash) {
  const headers = templates[type];
  if (type === "users") addUser(d, row, hash);
  else if (
    type === "papers" ||
    type === "projects" ||
    type === "posters" ||
    type === "dashboards" ||
    Object.hasOwn(projectImportCategories, type)
  ) {
    const category =
      projectImportCategories[type] ?? row.category?.toLowerCase();
    addItem(d, { ...row, kind, category });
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
  if (type === "reviewer_scores") return importReviewerScores(d, rows, preview);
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
