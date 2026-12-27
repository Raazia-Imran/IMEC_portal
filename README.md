# IMEC 2027 · Evaluation portal

Staff portal for the [16th International Mechanical Engineering Conference](https://imec.neduet.edu.pk/), NED University, Karachi, 15–16 January 2027. The conference site handles public information. This app handles assigned paper and poster evaluations.

## Access model

| Account | Responsibilities | Restrictions |
| --- | --- | --- |
| Administrator | Set up staff, preview assigned work, reset staff passwords, control access, manage entries, rubrics and Excel results | Cannot submit scores or impersonate staff |
| Session Handler (paper judge) | Evaluate assigned paper presentations and submit remarks | No posters, rankings, account management or other people's evaluations |
| Poster Evaluator | Evaluate assigned posters and submit remarks. | No paper scoring, staff directory, rankings or unassigned submissions |

One account has one role. The initial administrator is created once with a setup secret. Staff accounts start closed as a group. Closing access revokes staff sessions. Reopening requires fresh sign-in. A staff password reset ends that person's sessions. Passwords are set by the administrator, including via the users template. Deliver credentials privately and separately. There is no email integration or password retrieval. Use a unique password for each person. Treat account import files like passwords and securely dispose of temporary copies.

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
2. Provision a dedicated PostgreSQL database with backups. Use a pooled TLS URL with certificate verification. Give this app a dedicated database user with permission to create its table. Keep preview and production databases and secrets separate.
3. Set DATABASE_URL, a random SETUP_TOKEN generated as above and APP_ORIGIN equal to the exact HTTPS origin with no trailing slash. Do not set DEV_MEMORY. Deploy. First access creates imec_2027_state. Use the stable URL matching APP_ORIGIN.
4. Create the administrator privately with the setup key, a unique username and a long password stored in a password manager. Remove SETUP_TOKEN and redeploy after setup. No administrator recovery email is configured.
5. Verify security headers, cookie flags, cross-origin rejection, database backups and restoration on staging. Check the login throttle on campus Wi-Fi. Ten failures per IP within 15 minutes can affect people sharing the same network.
6. Rehearse on the event network with multiple devices. Check the exported workbook before sharing it.

## Event workflow

1. Under Bulk Upload download the CSV or Excel templates. Import users, then papers and posters, then assignments. Preserve codes as text. Use one visible sheet with its original name and no formulas. The file limit is 1 MiB and 2,000 rows, or 50 accounts. Preview each batch, resolve duplicate codes, usernames or assignments and confirm. A failed batch saves nothing.
2. Set the paper and poster rubrics before scoring. Each locks after its first score. Under Users, preview assignments. Activate staff from Dashboard when ready.
3. Each assigned judge selects one level per criterion and confirms once. Levels earn 0%, 25%, 50%, 75% or 100% of the criterion maximum. The mean of the assigned judges’ totals determines the result. For example, 80 and 91 give 85.50. Earlier reviewer marks are excluded. The server rounds half up to two decimals. Rounded ties share competition ranks (1, 1, 3).
4. Both streams require at least one assignment and all assigned scores to rank. Check pending entries, close staff access, refresh Results and select Export Excel. The Papers and Posters sheets include ranks, codes, titles, counts, averages and status. Pending final scores stay blank.
5. Under Users → Change Admin Password, enter the current password and confirm a different 12–256 character password. All sessions for that administrator end, including this browser. Sign back in with the same username. Staff sessions continue.
6. **Prepare for client handover is an optional destructive reset.** It requires password and typed confirmation. It clears all conference data and staff accounts and resets rubrics, retaining the administrator and current session. Only use it when all records are disposable. Back up the database first.

## Import reference

| Template | Columns |
| --- | --- |
| users | name, username, role, password |
| papers, posters | code, title |
| paper_assignments | paper_code, chair_username (session_handler) |
| poster_assignments | poster_code, evaluator_username (poster_evaluator, up to three per poster) |
| paper_rubric, poster_rubric | criterion, maximum (1–15 unique criteria) |

## Operational boundaries

Sessions last eight hours. The server checks role, assignment, origin and CSRF tokens. Passwords use salted scrypt and session tokens are stored as digests. Reading state does not take a write lock. File parsing, login verification and bulk password hashing occur outside the write lock. Each mutation still serializes on a single PostgreSQL JSONB row. This preserves atomic updates but limits write throughput and admin response size. For larger events, measure payloads and latency in staging and migrate to indexed relational tables and paginated endpoints before exceeding hosting limits. A passing dependency audit and tests do not certify production security or availability.
