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
    if (!Number.isFinite(max) || max <= 0 || max > 1000)
      fail("Maximum marks must be greater than zero and at most 1,000.");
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
  if (!item || !item[target].includes(user.id))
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
    marks: rubric.map(
      (c, i) => Math.round(((c.max * p.levels[i]) / 4) * 10000) / 10000,
    ),
    remarks: p.remarks || "",
    submitted_at: new Date().toISOString(),
  });
}
export function results(d, kind) {
  const { collection } = kindInfo(kind);
  return d[collection]
    .map((item) => {
      const scores = d.scores.filter(
          (s) => s.kind === kind && s.item_id === item.id,
        ),
        totals = scores.map((s) => s.marks.reduce((a, b) => a + b, 0));
      return {
        id: item.id,
        code: item.code,
        title: item.title,
        ...(kind === "project" ? { category: projectCategory(item) } : {}),
        count: scores.length,
        average: totals.length
          ? Math.round(
              (totals.reduce((a, b) => a + b, 0) / totals.length) * 100,
            ) / 100
          : null,
      };
    })
    .sort(
      (a, b) =>
        (b.average ?? -1) - (a.average ?? -1) || a.code.localeCompare(b.code),
    );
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
  return { item_id: paper.id, code: paper.code, score, maximum };
}
export function saveReviewerScore(d, p) {
  const entry = reviewerScore(d, p);
  if (
    (d.reviewerScores ?? []).some((saved) => saved.item_id === entry.item_id)
  ) {
    fail("A reviewer score is already saved for this paper.", 409);
  }
  (d.reviewerScores ??= []).push(entry);
}
function importReviewerScores(d, rows, preview) {
  const seen = new Set((d.reviewerScores ?? []).map((entry) => entry.item_id));
  const errors = [],
    entries = [];
  for (const { values, number, error } of rows) {
    try {
      if (error) fail(error);
      if (
        values.length !== 2 &&
        values.length !== templates.reviewer_scores.length
      )
        fail("Incorrect number of columns.");
      const entry = reviewerScore(
        d,
        Object.fromEntries(
          templates.reviewer_scores.map((header, i) => [header, values[i]]),
        ),
      );
      if (seen.has(entry.item_id))
        fail("Duplicate paper code or a reviewer score is already saved.");
      seen.add(entry.item_id);
      entries.push(entry);
    } catch (e) {
      if (!(e instanceof PortalError)) throw e;
      errors.push("Row " + number + ": " + e.message);
    }
  }
  if (!preview && !errors.length) (d.reviewerScores ??= []).push(...entries);
  return {
    accepted: preview || errors.length ? 0 : entries.length,
    errors,
    ...(preview ? { entries } : {}),
  };
}
export function paperRanking(d) {
  const maximum = rubricFor(d, "paper").reduce(
    (sum, criterion) => sum + criterion.max,
    0,
  );
  const reviews = new Map(
    (d.reviewerScores ?? []).map((entry) => [entry.item_id, entry]),
  );
  const rows = d.papers.map((item) => {
    const chairScores = d.scores.filter(
      (score) => score.kind === "paper" && score.item_id === item.id,
    );
    const marks = chairScores.reduce(
      (sum, score) => sum + score.marks.reduce((a, b) => a + b, 0),
      0,
    );
    const presentationPct = chairScores.length
      ? Math.min(100, (marks / chairScores.length / maximum) * 100)
      : null;
    const review = reviews.get(item.id);
    const reviewerMaximum = review ? (review.maximum ?? 100) : null;
    const reviewerPct = review ? (review.score / reviewerMaximum) * 100 : null;
    const presentationWeighted =
      presentationPct === null ? null : presentationPct / 20;
    const reviewerWeighted = reviewerPct === null ? null : reviewerPct / 20;
    const finalScore =
      presentationWeighted === null || reviewerWeighted === null
        ? null
        : presentationWeighted + reviewerWeighted;
    return {
      id: item.id,
      code: item.code,
      title: item.title,
      count: chairScores.length,
      presentationPct,
      reviewerPct,
      presentationWeighted,
      reviewerWeighted,
      finalScore,
      reviewerScore: review?.score ?? null,
      reviewerMaximum,
    };
  });
  rows.sort(
    (a, b) =>
      (b.finalScore ?? -1) - (a.finalScore ?? -1) ||
      a.code.localeCompare(b.code),
  );
  return rows.map((row, i) => ({
    ...row,
    rank: row.finalScore === null ? null : i + 1,
  }));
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
  raw = raw.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [],
    cell = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) {
      if (c === '"') {
        if (raw[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += c;
    } else if (c === '"') {
      if (cell || closed) fail("Malformed CSV quotation.");
      quoted = true;
    } else if (c === ",") {
      row.push(cell);
      cell = "";
      closed = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && raw[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      cell = "";
      closed = false;
    } else {
      if (closed && c.trim()) fail("Unexpected content after CSV quote.");
      if (!closed) cell += c;
    }
    if (rows.length > 2001) fail("Maximum 2,000 data rows.");
  }
  if (quoted) fail("Unclosed quoted CSV field.");
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);
  if (rows.length > 2001) fail("Maximum 2,000 data rows.");
  return rows;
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
  reviewer_scores: ["paper_code", "reviewer_score", "reviewer_maximum"],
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
    head?.length === 2 &&
    head.every((value, i) => value === headers[i])
  )
    return headers.slice(0, 2);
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

export function importRows(
  d,
  type,
  rows,
  { preview = false, hashes = new Map() } = {},
) {
  if (!Object.hasOwn(templates, type)) fail("Invalid import type.");
  const headers = templates[type];
  if (!rows.length) fail("The file has no data rows.");
  if (rows.length > 2000) fail("Maximum 2,000 data rows.");
  if (type === "reviewer_scores") return importReviewerScores(d, rows, preview);
  if (type === "users" && rows.length > 50)
    fail("Import at most 50 user accounts per upload.");
  let accepted = 0;
  const errors = [],
    criteria = [];
  const kind = type.startsWith("paper")
    ? "paper"
    : type.startsWith("poster")
      ? "poster"
      : type.startsWith("dashboard")
        ? "dashboard"
        : type === "course_project_rubric"
          ? "course_project"
          : "project";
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
      if (type === "users") addUser(d, row, hashes.get(number));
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
