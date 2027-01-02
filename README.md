# IMEC 2027 · Evaluation portal

Staff portal for the [16th International Mechanical Engineering Conference](https://imec.neduet.edu.pk/), NED University, Karachi, 15–16 January 2027. The conference site handles public information. This app handles assigned paper and poster evaluations.

## Access model

| Account | Responsibilities | Restrictions |
| --- | --- | --- |
| Administrator | Set up staff, preview assigned work, reset staff passwords, control access, manage sessions, entries, rubrics and Excel results | Cannot submit scores or impersonate staff |
| Session Handler (paper judge) | View assigned sessions, venue and time, enter paper marks and submit remarks | No posters, rankings, account management or other people's evaluations |
| Poster Evaluator | Evaluate assigned posters and submit remarks. | No paper scoring, staff directory, rankings or unassigned submissions |

One account has one role. The initial administrator is created once with a setup secret. Staff accounts start closed as a group. Closing access revokes staff sessions. Reopening requires fresh sign-in. A staff password reset ends that person's sessions. Passwords can be entered manually or generated through Users. Leave the password cell blank in a users import to generate a unique password for that account. A confidential workbook with generated credentials is returned once after a successful import. Download it before leaving the page. Deliver credentials privately and separately. There is no email integration or password retrieval. Use a unique password for each person. Treat account import files like passwords and securely dispose of temporary copies.

## Local rehearsal

Install Node.js 24 and run the following from this repository.

```sh
npm ci
npm run build
npm test
npm audit --omit=dev
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy .env.example to .env.local and paste the generated key into SETUP_TOKEN. For an isolated rehearsal set DEV_MEMORY=true and leave DATABASE_URL empty. Run `npm run dev` and open http://127.0.0.1:4180. The local memory mode loses everything on restart. For persistent local testing turn it off and set a dedicated test database URL. Never point a test server at event data.

## Deploy to Vercel

1. Import the whole repository as a Node.js 24 project with the Other preset. Keep vercel.json and the api folder. The build runs npm run build and serves public.
2. Provision a dedicated PostgreSQL database with backups. Use a pooled TLS URL with certificate verification. Give this app a dedicated database user with the permissions needed for bootstrap and the relational tables. Keep preview and production databases and secrets separate.
3. Set DATABASE_URL, a random SETUP_TOKEN generated as above and APP_ORIGIN equal to the exact HTTPS origin with no trailing slash. Do not set DEV_MEMORY. Deploy. First access on an empty database creates the legacy bootstrap state. Apply the versioned relational migration before opening staff access. Use the stable URL matching APP_ORIGIN.
4. Create the administrator privately with the setup key, a unique username and a long password stored in a password manager. Remove SETUP_TOKEN and redeploy after setup. No administrator recovery email is configured.
5. Verify security headers, cookie flags, cross-origin rejection, database backups and restoration on staging. Check the login throttle on campus Wi-Fi. Login throttling applies to both the network and the normalized account name. Ten failures per IP within 15 minutes can affect people sharing the same network.
6. Rehearse on the event network with multiple devices. Check the exported workbook before sharing it.

## Event workflow

1. Create staff accounts in Users or import the users template. For the paper stream, create sessions in Sessions with a unique code, title, venue, date, start and end time in Pakistan Standard Time (PKT, UTC+05:00). Assign one or more session handlers to each session.
2. Add papers under Papers, enter authors, presenter/contact author, affiliation, contact phone/WhatsApp and email, and select their session. Existing papers can be updated using Edit paper details without altering their marks. Contact information is optional for existing and incomplete records. A paper can belong to only one session. Each handler assigned to that session evaluates all its papers. Add posters and their evaluators separately. A venue or handler cannot be booked in overlapping sessions on the same date.
3. For bulk preparation, import users, sessions, papers and posters, then session_handlers, paper_sessions and poster_assignments. Download the CSV or Excel templates from Bulk Upload. Preserve codes, dates and times as text. Use one visible worksheet with its original name and no formulas. The file limit is 1 MiB and 2,000 rows, or 50 accounts. Preview each batch, resolve duplicate codes, usernames, conflicts or assignments and confirm. A failed batch saves nothing. The old paper_assignments import is supported for legacy unscheduled entries only.
4. Check both rubrics before scoring. Each locks after its first score. Under Users, preview assignments and session details. Activate staff from Dashboard when ready.
5. Session handlers see only their own sessions with the date, venue, time, complete paper list, author/presenter and affiliation information, Contact links (click to reveal the number, call, WhatsApp or email), and marking progress. Only assigned session handlers and the administrator receive paper contact details. Enter exact marks for every paper criterion within its maximum (up to two decimals), optionally add remarks and submit once. Completed papers remain visible with their submitted marks. Poster evaluators retain the five performance levels (0%, 25%, 50%, 75%, 100%). No previous reviewer marks are included in paper results.
6. Results average the submitted totals from all assigned judges. For example, 80 and 91 give 85.50. Results round half up to two decimals, with rounded ties sharing competition ranks (1, 1, 3). Both streams require at least one assignment and all assigned scores to rank. Check pending entries, close staff access, refresh Results and select Download full Excel. The master workbook contains Summary, Report guide, Papers, Posters, Sessions, Staff workload, Paper evaluations, Poster evaluations, Pending work and Rubrics. Individual marks and remarks, staff assigned/evaluated/pending counts, session progress and unassigned submissions are included. Final averages and ranks remain blank until all assigned evaluations are submitted; pending staff marks are blank, never zero. Separate paper, poster, sessions, staff and pending reports can also be downloaded. All reports are administrator-only snapshots, independent of on-screen search and pagination; passwords, hashes and CNIC are excluded.
7. Under Users → Change Admin Password, enter the current password and confirm a different 12–256 character password. All sessions for that administrator end, including this browser. Sign back in with the same username. Staff sessions continue.
8. **Reset all conference data (optional handover)** requires password and typed confirmation. It clears conference sessions, submissions, evaluations and staff accounts and resets rubrics, retaining the administrator and current sign-in session. Only use it when all records are disposable. Back up the database first.

Existing unscheduled papers and their scores are preserved on upgrade. Move them into a session whose handler list includes every judge who has already scored that paper. The server rejects changes that would remove a submitted judge. Unscheduled legacy assignments appear in a separate list until properly scheduled.

## Import reference

| Template | Columns |
| --- | --- |
| users | name, username, role, password (leave blank to generate) |
| sessions | code, title, venue, date, start_time, end_time (YYYY-MM-DD and HH:MM as text) |
| session_handlers | session_code, handler_username |
| paper_sessions | paper_code, session_code |
| papers | code, title, authors, presenter_name, affiliation, contact_phone, contact_email (the legacy code,title header remains supported) |
| posters | code, title |
| paper_assignments | paper_code, chair_username (session_handler; legacy unscheduled papers only) |
| poster_assignments | poster_code, evaluator_username (poster_evaluator, up to three per poster) |
| paper_rubric, poster_rubric | criterion, maximum (1–15 unique criteria) |

## Responsive interface rehearsal

The three portals use one responsive stylesheet, mobile-friendly score cards and labeled tables. The public link has an IMEC favicon and share image. To repeat the isolated browser rehearsal, install Python Playwright and Chromium (or set CHROMIUM to an installed Chromium/Edge executable), then run `python scripts/check-responsive.py` from the repository root. It uses a disposable memory server on port 4191, not the production database, and checks 17 viewport sizes, score submission and browser errors. Test actual event devices and Safari separately.

## PostgreSQL relational storage

The production migration `migrations/001-relational.sql` separates conference data into typed relational tables: users, paper_sessions, papers, posters, session_handlers, paper_assignments, poster_assignments, rubrics, paper_evaluations, paper_evaluation_marks, poster_evaluations, poster_evaluation_marks, auth_sessions, login_attempts and settings. Primary keys, case-insensitive unique codes/usernames, foreign keys, role constraints and unique evaluator/submission pairs prevent invalid records. The application reconstructs the existing domain read model with a read-only SQL view; this is not a JSONB storage row.

**Paper details migration:** `migrations/002-paper-details.sql` adds five optional columns and updates the read-only view without modifying existing paper data or marks. Run the migration runner before deploying the paper-details application version to an already relational database. The Excel Results export includes all five new fields. Keep exported contact information private.

**Upgrade procedure:** create a Neon child branch of production, back up and rehearse the migration with a direct connection to that branch, then deploy the migration-aware application before running the production migration. Set `DATABASE_URL_UNPOOLED` to the intended direct connection (never commit it), and run `node scripts/migrate-relational.mjs`. It is transactional and verifies the migrated data before committing. The application uses its existing pooled DATABASE_URL, automatically detects the new schema inside each transaction, and needs no Vercel environment change. Old state is retained as a restricted snapshot at `imec_archive.imec_2027_state`, including retired streams; the similarly named public view is read-only and reflects current relational data. The snapshot is not a current backup after scoring begins. Use Neon point-in-time recovery or a fresh backup for subsequent changes. Do not redeploy code older than the migration-aware version against the migrated database.

In the Neon Console select Postgres database → Tables → production → neondb → public, then choose the relevant table. Do not directly edit credentials or marks. The optional `scripts/check-relational.mjs` changes data only on a disposable migrated branch with the restricted rehearsal role and matching hostname. Do not run it in production.

## Operational boundaries

Authentication sessions last eight hours. The server checks role, assignment, origin and CSRF tokens. Passwords use salted scrypt and session tokens are stored as digests. Reading state does not take a write lock. File parsing, login verification and bulk password hashing occur outside the write lock. Administrative and account mutations use an exclusive transaction advisory lock to protect business invariants. Score submissions share that lock, write only their own evaluation and marks, and are independently enforced by a unique database constraint. The domain read model still aggregates the conference data for existing API compatibility; for larger events, measure payloads and latency on staging and introduce scoped/paginated queries before exceeding hosting limits. A passing dependency audit and tests do not certify production security or availability.
