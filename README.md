# IMEC 2027 · Evaluation portal

Staff portal for the [16th International Mechanical Engineering Conference](https://imec.neduet.edu.pk/), NED University, Karachi, 15–16 January 2027. The conference site handles public information. This app handles assigned evaluations and awards.

## Access model

| Account | Responsibilities | Restrictions |
| --- | --- | --- |
| Administrator | Set up staff, preview assigned work, reset staff passwords, control access, manage entries, rubrics and official reviewer marks, export rankings and present awards | Cannot submit scores or impersonate staff |
| Session Handler | Evaluate assigned paper presentations and submit remarks | No posters, reviewer marks, rankings, account management or other people's evaluations |
| Poster Evaluator | Evaluate assigned posters and submit remarks. Optional lab, exhibition and dashboard queues appear only when explicitly assigned | No paper scoring, staff directory, rankings or unassigned submissions |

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
6. Rehearse with representative data, concurrent devices and the actual event network. Test mobile scoring, server-side role checks, results CSV and projector fullscreen before live use.

## Event workflow

1. Use Bulk Upload to download each CSV or Excel template. Import staff first, then papers and posters, then assignments. Projects and dashboards are optional. For individual entries use the related admin page.
2. Keep codes as text, including leading zeros. Use UTF-8 CSV or a single visible XLSX sheet with the original template name. No spreadsheet formulas. Limit each file to 1 MiB and 2,000 rows, or 50 rows for accounts. Use smaller batches for long CSV fields that expand beyond the 1.5 MB JSON request limit.
3. In Papers set the required reviewer count before entering scores. Preview each batch. Correct every flagged row and preview again. Confirmation rechecks the session, file and current data. The entire batch succeeds or nothing changes. Codes are case-insensitive within a submission type. Names may repeat. Usernames, assignment pairs and reviewer records must be unique. New assignments append. Use the assignment form to remove a person who has not scored.
4. Check the two primary rubrics and any optional ones. Rubric imports replace existing criteria. Configure descriptions in Rubrics. Have organizers approve the weights, criteria, tie policy and evaluator count before opening access.
5. Preview staff assignments in Users. Activate access from Dashboard. Each staff member selects an assigned entry, chooses a level for every criterion and confirms once. A submitted item disappears from that queue. The first score locks that rubric. Scored assignments cannot be removed.
6. Enter official reviewer scores in Papers or import them. Check assignment counts before sharing results. Deactivate staff, refresh Results, export each category and use fullscreen before projecting. The administrator's paper leaderboard outside fullscreen shows all results.
7. Keep database backups alongside exports. CSV rankings are not a database backup. The handover action deletes conference records, staff and scores after password and typed confirmation. Use only for clearing disposable rehearsal data.

## Import reference

| Template | Columns or values |
| --- | --- |
| users | name, username, role, password. Use session_handler or poster_evaluator and 12–256 character passwords |
| papers, posters, dashboards, lab_projects, course_projects | code, title |
| projects | code, title, category. Use lab or course. Legacy two-column files default to lab |
| paper_assignments | paper_code, chair_username. The legacy column holds the Session Handler username |
| poster_assignments, project_assignments, dashboard_assignments | poster_code, project_code or dashboard_code followed by evaluator_username. Up to three per entry |
| reviewer_scores | paper_code, reviewer_score, reviewer_maximum, reviewer_id. Blank maximum defaults to 100. Unique reviewer ID is required when more than one review is expected. Older two- and three-column files still work for one review |
| paper_rubric, poster_rubric, project_rubric, course_project_rubric, dashboard_rubric | criterion, maximum. Supply 1–15 distinct criteria |

## Reuse and scoring assumptions

Adapted the existing conference portal's Node.js request handling, PostgreSQL transactions, Excel archive validation, rubric engine, reviewer normalization, awards controls and tests. Replaced the branding and role mapping. No legacy accounts, conference data, private keys or deployment configuration are included. The former chair is now Session Handler. Separate project and dashboard judge roles were consolidated under Poster Evaluator with independent assignments. The optional lab and exhibition rubrics use engineering design in place of the previous event-specific criterion.

Performance levels award 0%, 25%, 50%, 75% or 100% of each maximum. Poster and optional category results average the submitted totals. In Papers, set 1–50 reviewers per paper (one by default) before entering any marks. The count applies across papers and locks with the first evaluation or review. Use a stable reviewer ID for each person. Reviewer scores are entered or imported by an administrator. Reviewers need no login.

Each paper earns up to five points for mean presentation percentage and five for mean reviewer percentage. A reviewer contributes 100 × score / maximum. Each percentage has equal weight within its group. The final score out of 10 is the sum of the two unrounded group percentages divided by 20. For example, a 100% presentation and reviews of 9/10 and 16/20 yield (100 + 85) / 20 = 9.25. Displayed components are rounded independently. The final result uses decimal half-up rounding to two places. Rounded ties share competition rank (1, 1, 3), with codes ordering tied rows.

All assigned handlers and all required reviewers must finish for a paper to rank. Partial poster and project averages are provisional until all assigned evaluators finish. Category reveal requires completion and administrator confirmation. Check the live assignment counts and refresh before presenting.

## Operational boundaries

Sessions last eight hours. The server checks role, assignment, origin and CSRF tokens. Passwords use salted scrypt and session tokens are stored as digests. Reading state does not take a write lock. File parsing, login verification and bulk password hashing occur outside the write lock. Each mutation still serializes on a single PostgreSQL JSONB row. This preserves atomic updates but limits write throughput and admin response size. For larger events, measure payloads and latency in staging and migrate to indexed relational tables and paginated endpoints before exceeding hosting limits. A passing dependency audit and tests do not certify production security or availability.
