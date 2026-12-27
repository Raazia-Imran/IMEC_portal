import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { transaction, isMemory } from "../lib/store.js";
import {
  PortalError,
  freshState,
  hashPassword,
  verifyPassword,
  digest,
  addUser,
  addItem,
  assignItem,
  saveRubric,
  submitScore,
  publicState,
  csvData,
  prepareHash,
  importRows,
  saveReviewerScore,
  savePolicy,
} from "../lib/domain.js";
import { excelRows, excelTemplate } from "../lib/workbook.js";
const secureEqual = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sessionCookie = (token, clear = false) =>
  `imec_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : 28800}${process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
async function readBody(request) {
  const reader = request.body?.getReader();
  let size = 0,
    chunks = [];
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1500000) {
        await reader.cancel();
        throw new PortalError("Request is too large.", 413);
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function readRequest(request) {
  let p = {};
  const expected = process.env.APP_ORIGIN || new URL(request.url).origin;
  if (request.headers.get("origin") !== expected)
    throw new PortalError("Request origin not permitted.", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new PortalError("JSON requests required.", 415);
  const body = await readBody(request);
  try {
    p = JSON.parse(body);
  } catch {
    throw new PortalError("Invalid JSON.", 400);
  }
  if (!p || typeof p !== "object" || Array.isArray(p))
    throw new PortalError("Invalid request.", 400);
  return p;
}
async function hashAccounts(rows, hashes, readOnly) {
  if (rows.length > 50)
    throw new PortalError("Import at most 50 user accounts per upload.");
  for (const row of rows) {
    if (row.error) continue;
    const password = row.values[3];
    if (
      typeof password === "string" &&
      password.length >= 12 &&
      password.length <= 256
    )
      hashes.set(
        row.number,
        readOnly ? "preview" : await prepareHash(password),
      );
  }
}
function identifyAdmin(d, request, rawCookie) {
  const session = d.sessions.find(
    (s) => s.hash === digest(rawCookie) && s.expires > Date.now(),
  );
  const user = session && d.users.find((u) => u.id === session.uid);
  if (!user || (!d.staffAccountsActive && user.role !== "admin"))
    throw new PortalError("Please sign in.", 401);
  if (!secureEqual(request.headers.get("x-csrf-token"), session.csrf))
    throw new PortalError(
      "Session verification failed. Refresh and try again.",
      403,
    );
  if (user.role !== "admin")
    throw new PortalError("Administrator access required.", 403);
  return session;
}
async function prepareMutation(request, rawCookie, p, readOnly, upload) {
  const action = p.action;
  let rows, preparedHash, receipt;
  const hashes = new Map();
  // Parse files and hash bulk credentials outside the write lock. Recheck
  // the session and all business constraints against current data on commit.
  if (upload || action === "create_user" || action === "reset_password") {
    const session = await transaction(
      (d) => identifyAdmin(d, request, rawCookie),
      true,
    );
    if (upload) {
      if (typeof p.type !== "string")
        throw new PortalError("Select a template.");
      rows =
        p.csv !== undefined ? csvData(p) : await excelRows(p.type, p.workbook);
      receipt = digest(JSON.stringify([session.hash, p.type, rows]));
      if (action === "commit_import" && !secureEqual(p.receipt, receipt))
        throw new PortalError("Preview this file before importing.", 409);
      if (p.type === "users") await hashAccounts(rows, hashes, readOnly);
    } else preparedHash = await prepareHash(p.password);
  }
  return { rows, preparedHash, receipt, hashes };
}
async function prepareLogin(request, p) {
  // Verify without blocking scoring. Recheck both the throttle and the
  // credential identity under lock to handle concurrent password resets.
  let loginKey, verifiedHash, verified;
  const lookup = (d) =>
    typeof p.username === "string"
      ? d.users.find(
          (u) => u.username.toLowerCase() === p.username.trim().toLowerCase(),
        )
      : null;
  const blocked = (d) =>
    d.attempts.filter((a) => a.key === loginKey && a.time > Date.now() - 900000)
      .length >= 10;
  loginKey = digest(
    (
      request.headers.get("x-vercel-forwarded-for") ||
      request.headers.get("x-forwarded-for") ||
      "local"
    )
      .split(",")[0]
      .trim(),
  );
  verifiedHash = await transaction((d) => {
    if (blocked(d))
      throw new PortalError(
        "Too many sign-in attempts. Try again in 15 minutes.",
        429,
      );
    return lookup(d)?.hash;
  }, true);
  verified = await verifyPassword(
    p.password,
    verifiedHash ||
      "scrypt:00000000000000000000000000000000:" + "00".repeat(64),
  );
  return { loginKey, verifiedHash, verified, lookup, blocked };
}
function setup(d, p) {
  if (d.users.length)
    throw new PortalError("Administrator already configured.", 409);
  if (
    !process.env.SETUP_TOKEN ||
    ((process.env.VERCEL || process.env.NODE_ENV === "production") &&
      process.env.SETUP_TOKEN.length < 32) ||
    !secureEqual(p.setupToken, process.env.SETUP_TOKEN)
  )
    throw new PortalError(
      "Enter the setup key configured for this deployment.",
      403,
    );
  if (
    typeof p.username !== "string" ||
    !/^[a-zA-Z0-9_.@-]{3,80}$/.test(p.username)
  )
    throw new PortalError(
      "Username must be 3–80 letters, numbers, dots, @, hyphens or underscores.",
    );
  d.users.push({
    id: randomUUID(),
    name: "Administrator",
    username: p.username,
    role: "admin",
    hash: hashPassword(p.password),
  });
  return {
    body: { ok: true, message: "Administrator created. Please sign in." },
  };
}
function login(
  d,
  rawCookie,
  now,
  { loginKey, verifiedHash, verified, lookup, blocked },
) {
  const key = loginKey;
  if (blocked(d))
    return {
      status: 429,
      body: {
        error: "Too many sign-in attempts. Try again in 15 minutes.",
      },
    };
  const found = lookup(d);
  const valid = verified && found?.hash === verifiedHash;
  if (!found || !valid) {
    d.attempts.push({ key, time: now });
    return {
      status: 401,
      body: { error: "Invalid username or password." },
    };
  }
  d.attempts = d.attempts.filter((a) => a.key !== key);
  if (!d.staffAccountsActive && found.role !== "admin")
    return {
      status: 403,
      body: {
        error:
          "Staff accounts are inactive. Please try again after the event administrator opens access.",
      },
    };
  const token = randomBytes(32).toString("hex");
  d.sessions = d.sessions.filter((s) => s.hash !== digest(rawCookie));
  d.sessions.push({
    hash: digest(token),
    uid: found.id,
    csrf: randomBytes(24).toString("hex"),
    expires: now + 28800000,
  });
  return { cookie: sessionCookie(token), body: { ok: true } };
}
function staffAccess(d, action) {
  const activate = action === "activate_staff_accounts";
  if (activate !== d.staffAccountsActive) {
    const adminIds = new Set(
      d.users
        .filter((account) => account.role === "admin")
        .map((account) => account.id),
    );
    d.sessions = d.sessions.filter((activeSession) =>
      adminIds.has(activeSession.uid),
    );
    d.staffAccountsActive = activate;
  }
  const message = activate
    ? "Staff accounts are active. Session handlers and poster evaluators can now sign in."
    : "Staff accounts are inactive. Session handlers and poster evaluators have been signed out.";
  return { body: { ok: true, message } };
}
async function handover(d, p, session, user, now) {
  const key = "handover:" + user.id;
  if (d.attempts.filter((a) => a.key === key).length >= 5)
    return {
      status: 429,
      body: {
        error: "Too many password attempts. Try again in 15 minutes.",
      },
    };
  if (p.confirmation !== "PREPARE FOR HANDOVER")
    throw new PortalError("Type PREPARE FOR HANDOVER exactly to confirm.");
  if (!(await verifyPassword(p.password, user.hash))) {
    d.attempts.push({ key, time: now });
    return {
      status: 403,
      body: { error: "Administrator password is incorrect." },
    };
  }
  // Replace conference state while retaining only the authenticated administrator
  // and this session. The enclosing transaction also serializes in-flight scores.
  Object.assign(d, freshState(), { users: [user], sessions: [session] });
  return {
    body: {
      ok: true,
      message:
        "Portal prepared for handover. Your administrator account has been retained.",
    },
  };
}
function processImport(d, p, readOnly, { rows, hashes, receipt }) {
  const draft = structuredClone(d);
  const report = importRows(draft, p.type, rows, {
    hashes,
    preview: readOnly,
  });
  if (report.errors.length) report.accepted = 0;
  else if (readOnly)
    Object.assign(report, { receipt, ready: rows.length, accepted: 0 });
  else Object.assign(d, draft);
  return { body: { ok: true, report } };
}
async function adminAction(d, p, session, user, ctx) {
  const action = p.action;
  const { preparedHash } = ctx.prepared;
  if (
    action === "activate_staff_accounts" ||
    action === "deactivate_staff_accounts"
  ) {
    return staffAccess(d, action);
  }
  if (action === "prepare_handover")
    return handover(d, p, session, user, Date.now());
  if (ctx.upload) return processImport(d, p, ctx.readOnly, ctx.prepared);
  switch (action) {
    case "policy":
      savePolicy(d, p);
      break;
    case "preview_staff": {
      const staff = d.users.find((u) => u.id === p.id && u.role !== "admin");
      if (!staff) throw new PortalError("Select a staff account.");
      return { body: { view: publicState(d, staff) } };
    }
    case "reset_password": {
      const staff = d.users.find((u) => u.id === p.id && u.role !== "admin");
      if (!staff) throw new PortalError("Select a staff account.");
      staff.hash = preparedHash;
      d.sessions = d.sessions.filter((s) => s.uid !== staff.id);
      break;
    }
    case "create_user":
      addUser(d, p, preparedHash);
      break;
    case "save_item":
      addItem(d, p);
      break;
    case "assign":
      assignItem(d, p);
      break;
    case "rubric":
      saveRubric(d, p);
      break;
    case "excel_template":
      return { body: { ok: true, workbook: await excelTemplate(p.type) } };
    case "save_reviewer_score":
      saveReviewerScore(d, p);
      break;
    default:
      throw new PortalError("Unknown action.");
  }
  return { body: { ok: true, message: "Changes saved." } };
}
function execute(d, ctx) {
  const { request, p, rawCookie } = ctx;
  const action = p.action;
  const now = Date.now();
  d.sessions = d.sessions.filter((s) => s.expires > now);
  d.attempts = d.attempts.filter((a) => a.time > now - 900000);
  const session = d.sessions.find((s) => s.hash === digest(rawCookie));
  const sessionUser = session
    ? d.users.find((u) => u.id === session.uid)
    : null;
  const staffAccountsActive = d.staffAccountsActive === true;
  const user =
    staffAccountsActive || sessionUser?.role === "admin" ? sessionUser : null;
  const state = () => ({
    ...publicState(d, user),
    csrf: user ? session.csrf : undefined,
    localDemo: isMemory(),
  });
  if (request.method === "GET") return { body: state() };

  if (action === "setup") return setup(d, p);
  if (action === "login") return login(d, rawCookie, now, ctx.login);
  if (!user) throw new PortalError("Please sign in.", 401);
  if (!secureEqual(request.headers.get("x-csrf-token"), session.csrf))
    throw new PortalError(
      "Session verification failed. Refresh and try again.",
      403,
    );
  if (action === "logout") {
    d.sessions = d.sessions.filter((s) => s.hash !== session.hash);
    return { cookie: sessionCookie("", true), body: { ok: true } };
  }
  if (action === "score") {
    submitScore(d, p, user);
    return {
      body: { ok: true, message: "Evaluation submitted successfully." },
    };
  }
  if (user.role !== "admin")
    throw new PortalError("Administrator access required.", 403);
  return adminAction(d, p, session, user, ctx);
}
export async function handle(request) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const respond = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });
  try {
    if (!["GET", "POST"].includes(request.method))
      return respond({ error: "Method not allowed." }, 405);
    const p = request.method === "POST" ? await readRequest(request) : {};
    const rawCookie =
      (request.headers.get("cookie") || "")
        .split(";")
        .map((v) => v.trim())
        .find((v) => v.startsWith("imec_session="))
        ?.slice("imec_session=".length) || "";

    const action = p.action;
    const readOnly =
      request.method === "GET" ||
      ["preview_import", "excel_template", "preview_staff"].includes(action);
    const upload = ["preview_import", "commit_import"].includes(action);

    const ctx = { request, p, rawCookie, upload, readOnly };
    if (action === "login") ctx.login = await prepareLogin(request, p);
    ctx.prepared = await prepareMutation(
      request,
      rawCookie,
      p,
      readOnly,
      upload,
    );
    const result = await transaction((d) => execute(d, ctx), readOnly);
    if (result.cookie) headers["Set-Cookie"] = result.cookie;
    return respond(result.body, result.status || 200);
  } catch (e) {
    if (e instanceof PortalError)
      return respond({ error: e.message }, e.status);
    if (e.message === "DATABASE_NOT_CONFIGURED")
      return respond(
        {
          error:
            "Connect PostgreSQL and set DATABASE_URL in Vercel before using this portal.",
        },
        503,
      );
    console.error("Portal request failed:", e.code || e.name);
    return respond(
      {
        error:
          "The server could not complete this request. Check database configuration and try again.",
      },
      500,
    );
  }
}
export default { fetch: handle };
