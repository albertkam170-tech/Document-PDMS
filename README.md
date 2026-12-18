# PDMS — Project Document Mapping & Management System

Next.js 16 · TypeScript (strict) · Prisma 6 · PostgreSQL 16 (Amazon RDS) · REST `/api/v1`.

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- ERD: [docs/ERD.md](docs/ERD.md)
- API specification: [docs/API.md](docs/API.md)
- Data model: [prisma/schema.prisma](prisma/schema.prisma)

## Status

**Phase 1 (foundation)** is written: data model for all modules, PostgreSQL
connection, authentication (bcrypt, server-side sessions, lockout, login
history), RBAC with scoped grants, audit logging, rate limiting, CSRF origin
check, REST APIs for auth / users / roles / permissions / departments / audit
logs / login history, a login page, the app shell and Administration › Users.

Verified on 2026-12-17 against PostgreSQL 16.16 (Node 22.24, Next 16.5, Prisma 6.19):
`typecheck`, `lint` and `next build` pass; the initial migration applies with no
drift; the seed runs; an API smoke test passed (login success and wrong
password, validation, CRUD, case-insensitive search, sort whitelist, CSRF rejection,
RBAC 403, immediate session revocation, audit and login history, page redirects).
Not yet exercised: account lockout after repeated failures, sliding session
renewal, rate-limit 429s, and the Users page in a real browser. There are no
automated tests yet (phase 6).

**Phase 2a (projects and documents)** is written: project portfolio and
create-from-template (stages dated by splitting the planned window, template
documents numbered and dated per stage), members and stakeholder map,
lifecycle stages, document repository with upload (extension + content
signature + size checks), immutable versions, preview/download with audit,
the per-stage document map with derived OVERDUE/PENDING, and the matching
pages (Projects, project detail with map / stages / team / details,
Documents, document detail). Storage is local disk or S3 (`STORAGE_PROVIDER`).

Verified on 2026-12-17: `typecheck` and `lint` pass; an API smoke test passed
(create from template, duplicate code 409, date validation, document map counts,
status filters incl. derived OVERDUE/PENDING, upload v1–v4 with UTF-8 names,
fake-PDF and .exe rejected with 415, byte-identical download, inline vs
attachment, non-member 403 / empty lists, member can upload but not delete or
edit the project, stage start/approve dates and current stage, soft deletes,
audit rows). All four pages rendered in headless Edge with no console errors.
Not yet exercised: submitting the create/edit/upload forms from the browser,
S3 storage against a real bucket, scoped (department/stage/category) grants,
and `next build` for this phase.

**Phase 2b (stage registers)** is written: WBS with dependencies, milestones,
schedule baselines and a Gantt with baseline/variance, RTM, budget lines and
actual costs with a cost summary and charts, risk log with a 5×5 matrix,
status reports, issue log with escalation, change log, decision log, lessons
learned, and closure (readiness checks, sign-off, approve/return, archive and
reopen). The project detail page has Scope, Schedule, Cost, Risk, Tracking and
Closure tabs; Schedule & Gantt, Budget and Risks pages work across projects.

Verified on 2026-12-17: `typecheck` and `lint` pass; three API test scripts
(about 70 checks) passed, covering WBS numbering, cycle and date rules,
dependency loops, baseline variance, budget approval, cost totals, risk scoring,
escalation, change-request rules and RBAC, status-report periods, the closure
flow, read-only archived projects and reopening. All tabs and the three pages
rendered in headless Edge with no console errors. Not yet exercised: submitting
the register forms from the browser and `next build`.

**Phase 3 (workflow and approvals)** is written: workflow designer (levels,
approvers by user / role / department manager / project role / PM / sponsor /
submitter's manager, conditions, ALL / ANY / MAJORITY, SLA, escalation targets,
reject and revision behaviour, versioning, activation), the runtime engine for
documents, change requests, budget lines, stage gates and closure, the approval
inbox (approve, reject, request revision, delegate), withdraw, the workflow
monitor, and approval panels on the document and closure pages. Seeded: the
active DOC_DEFAULT workflow and four DRAFT templates (CR_DEFAULT,
BUDGET_DEFAULT, STAGE_GATE_DEFAULT, CLOSURE_DEFAULT) that keep the manual
decisions until an administrator activates them. `WORKFLOW.ALLOW_SELF_APPROVAL`
(default false) skips a level whose only approver is the submitter.

Verified on 2026-12-18: `typecheck` and `lint` pass; an API test script (69
checks) passed, covering definition validation and RBAC, the four-level default
flow with condition, skip, revision and resubmission, a scoped parallel ALL
level with two simultaneous approvals advancing exactly once, return to the
previous level, delegation rules, withdraw, versioning and activation clashes,
change-request / budget / stage-gate workflows and their manual-path guards, and
monitoring. The inbox, monitor, designer and document pages rendered in
headless Edge with no console errors, and an approval was made by clicking in
the inbox. Not yet exercised: saving a workflow from the designer form in the
browser, the closure workflow end to end, and `next build`.

**Phase 4 (notifications and reminders)** is written: email over SMTP
(Microsoft 365, Amazon SES or any SMTP server) and Telegram, configured in
Admin › Notification settings or through environment variables, with the SMTP
password and bot token stored encrypted; editable email and Telegram templates
with preview; reminder rules for document due dates and approval SLAs (before,
on and after the due date, repeating, escalation to managers and the sponsor,
scoped by project, document category, workflow and role); workflow
notifications (approval requested, approved, rejected, revision requested,
withdrawn) and escalation of approval levels past their
`escalationAfterHours`; a delivery log with retry; the in-app bell and
Notifications page, where each user enters their Telegram chat ID; and the
scheduler panel. PostgreSQL is the queue (an outbox table claimed with
`SKIP LOCKED`), so Redis is not needed. Seeded: 11 templates, 7 document rules
and 3 approval rules. Email and Telegram are off until an administrator turns
them on.

Verified on 2026-12-18 against a local fake SMTP server and a fake Telegram Bot
API: `typecheck` and `lint` pass; 27 unit checks (rule timing, template
escaping) and an API test script (about 110 checks) passed, covering settings
validation and encryption, SMTP login and multipart email, Telegram bot check
and chat discovery, the workflow notification flow, deduplication, retries and
permanent failures, Telegram 429, stale sends, 30 messages sent exactly once with
three senders at the same time, rule matching and specificity, approval overdue
reminders and escalation, and RBAC. The standalone worker delivered 40 of 40
messages. All new pages rendered in headless Edge with no console errors. Not
yet exercised: a real Microsoft 365 mailbox and a real Telegram bot, and
`next build`.

**Phase 5 (dashboard, reports, audit trail)** is written: the portfolio
dashboard (hero completion figure, nine KPI tiles, documents by stage, projects
by status, completion trend, budget vs actual, approval performance, open risks,
project timeline, needs-attention list; filters by department, category and
status; drill-down from every figure; a table view for every chart), four
reports (project summary, document status, workflow performance, overdue items)
with Excel and CSV export, and the audit trail (activity with filters, search,
before/after comparison and export; sign-in history). All figures are limited
to the projects the user can see.

Verified on 2026-12-18: `typecheck` and `lint` pass; the dashboard and the four
reports return figures that match the database (for example 18 overdue
documents in the KPI, the document report and the document list); filters and
their validation, project scoping (a project member sees only their project),
403 for export and audit without permission, the audit filters, and that every
export is audited; 9 unit checks on the CSV and Excel writers (formula
injection, quoting, numbers, dates). The dashboard (light and dark), reports,
audit trail and drill-down links rendered in headless Edge with no console
errors. Not yet exercised: `next build`, and a large portfolio.

**Administration panel** is written: Roles & permissions (permission matrix per
module and action, plus permissions limited to a department, lifecycle stage or
document category), Departments (tree, managers), Lifecycle & documents (stages
and their order, document categories with file rules, downloadable blank forms),
Project templates (which documents a new project gets, with due offsets) and
project categories, and System parameters (typed, with limits and defaults).
Codes are fixed after creation, and records in use are deactivated rather than
deleted.

Verified on 2026-12-18: `typecheck` and `lint` pass; about 60 API checks
(business rules, validation, 403 for a project member on every admin endpoint,
upload type and content checks, a project created from a new template getting
the right documents and skipping an inactive stage, an all-or-nothing parameter
save with audit); 16 checks driving the forms in headless Edge (create and
delete a department, build a role with a limited permission, add a category,
upload a blank form, build a template, change and reset a parameter) with no
console errors. Test records were removed afterwards. Not yet exercised:
`next build`.

**Phase 6 (testing, security, performance, deployment)** is written:

- Automated tests with Node's built-in runner: 55 unit tests and 34 API
  integration tests that call the route handlers in-process against a
  throwaway PostgreSQL database (`pdms_test`, recreated by `npm run test:db`).
  One integration test walks all 152 route handlers and checks that each one
  answers 401 without a session and 403 without a role.
- Security review with fixes: [docs/SECURITY.md](docs/SECURITY.md).
- Performance check on a 400-project portfolio, `npm run test:perf`; results
  in [docs/DEPLOYMENT.md §4](docs/DEPLOYMENT.md#4-performance-baseline).
- Production deployment: `Dockerfile` (web + worker), Terraform for AWS in
  `infra/terraform/`, GitHub Actions CI and a manual deploy workflow; runbook
  in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Verified on 2026-12-18: typecheck, lint and `next build` pass; all tests pass;
the standalone production server (health, pages, static assets, login with a
`Secure` cookie, production CSP) and the worker process were started locally.
**Not executed**: the Docker build, Terraform and both workflows (no Docker,
Terraform or AWS access on the development machine), and browser end-to-end
tests (the integration tests cover the API, not the pages).

## Testing

```sh
npm run test:unit         # no database needed
npm run test:db           # drop + create + migrate + seed <db>_test (refuses any other name)
npm run test:integration  # API tests against <db>_test, one file at a time
npm run test:all          # the three above
npm run test:perf         # after test:db: seeds 400 projects and times the heavy endpoints
```

The test database is `DATABASE_URL` with `_test` appended to the database
name, or `TEST_DATABASE_URL`. Integration tests never touch the development
database; uploads go to `./.test-storage`.

## Requirements

- Node.js 20.9 or newer (22 LTS recommended)
- PostgreSQL 15 or newer (16 recommended; same major version locally and on RDS)
- Docker, for the local database (optional if you have PostgreSQL installed)

## Local setup

1. **Start PostgreSQL**:

   ```bash
   docker compose up -d db
   ```

   Without Docker, create the database yourself (`CREATEDB` lets
   `prisma migrate dev` create its shadow database):

   ```sql
   CREATE ROLE pdms_app LOGIN PASSWORD 'ChangeMe123' CREATEDB;
   CREATE DATABASE pdms OWNER pdms_app;
   ```

   **Windows without Docker** — the development machine uses the portable
   EnterpriseDB binaries in `%LOCALAPPDATA%\Programs\postgresql-16.16`
   (data in `...\data`, superuser password in `...\superuser-password.txt`).
   It is not a Windows service, so start it after each reboot with
   `npm run db:start` (and stop it with `npm run db:stop`).

2. **Configure** — copy `.env.example` to `.env` and set `AUTH_SECRET`
   (≥ 32 random chars), `APP_ENCRYPTION_KEY` (32 bytes base64) and
   `SEED_ADMIN_PASSWORD`. The default `DATABASE_URL` matches docker compose.

3. **Install, migrate, seed, run**

   ```bash
   npm install
   npm run db:deploy                   # applies prisma/migrations (use db:migrate -- --name <change> when you change the schema)
   npm run db:seed                     # permissions, 10 roles, 7 stages, 28 document categories, workflow, reminders, admin
   npm run dev                         # http://localhost:3000
   ```

   Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

   `npm run dev` also runs the background scheduler (reminder scan every 15
   minutes, delivery every 10 seconds). To run it as its own process instead, set
   `JOBS_EMBEDDED=false` and start `npm run worker`.

4. **Email and Telegram (optional)** — in Admin › Notification settings:
   - *Email*: for Microsoft 365 use `smtp.office365.com`, port 587, STARTTLS,
     and a licensed mailbox (e.g. `pdms@company.com`) with *Authenticated SMTP*
     turned on in the Microsoft 365 admin center (Users › Mail › Manage email
     apps). The From address must be that mailbox or one it may send as. Click
     *Check connection*, then *Send test*, then turn email on.
   - *Telegram*: create a bot with @BotFather, paste the token, and click *Check
     bot*. Each person sends `/start` to the bot; *Check bot* then lists their
     chat IDs, which they enter on their Notifications page. For a project group,
     add the bot to the group and put the group's chat ID on the project.
   Reminder rules are in Admin › Reminders; templates in Notification settings ›
   Templates.

5. **Check** — `npm run typecheck`, `npm run lint`, and
   `curl http://localhost:3000/api/v1/health` (should report `"database":"up"`).

Commit the generated `prisma/migrations/` folder: it is what AWS deployments apply.

## AWS

Target setup (details in [ARCHITECTURE.md §1](docs/ARCHITECTURE.md)):

| Component | AWS service |
|---|---|
| Database | Amazon RDS for PostgreSQL 16 (or Aurora PostgreSQL), Multi-AZ, private subnets |
| Web + worker | ECS Fargate (or EC2/EKS) behind an Application Load Balancer, health check `/api/v1/health` |
| Documents | Amazon S3 (private bucket, SSE-KMS, versioning on) |
| Background jobs | A second ECS service running `npm run worker` (1 task); web tasks set `JOBS_EMBEDDED=false`. The queue is in PostgreSQL |
| Secrets | AWS Secrets Manager → injected as environment variables into the tasks |
| Email | Microsoft 365 SMTP or Amazon SES SMTP (`SMTP_*` from Secrets Manager) |
| Telegram | Bot API over HTTPS from the worker (outbound through NAT); `TELEGRAM_BOT_TOKEN` from Secrets Manager |

**Database checklist**

- Engine PostgreSQL 16, storage gp3, automated backups with point-in-time
  recovery (≥ 7 days), deletion protection on, encryption at rest (KMS).
- Security group: allow 5432 only from the app's security group; no public access.
- Create an application role instead of using the master user:

  ```sql
  CREATE ROLE pdms_app LOGIN PASSWORD '…';
  CREATE DATABASE pdms OWNER pdms_app;
  ```

- `DATABASE_URL` with `sslmode=require` (RDS enforces TLS when the parameter
  group sets `rds.force_ssl = 1`). Store it in Secrets Manager. For full
  certificate verification, add the RDS CA bundle as described in Prisma's
  PostgreSQL SSL documentation.
- Connections: each process opens up to `connection_limit` connections. Keep
  `(web tasks + worker tasks) × connection_limit` comfortably below the
  instance's `max_connections`. RDS Proxy gives little pooling benefit with
  Prisma (prepared statements pin sessions), so size the limit instead.
- Migrations: run `npm run db:deploy` (`prisma migrate deploy`) once per release,
  from CI or a one-off ECS task, **before** rolling out the new web/worker tasks.
  Never run `prisma migrate dev` against RDS.

### SQL script for DBAs

`npm run db:sql` writes the full DDL to `prisma/schema.sql` (via
`prisma migrate diff`) for review or manual application.

## Conventions

- Route handlers are thin: `apiHandler()` handles auth, permission, CSRF, rate
  limit, validation errors and logging; logic lives in `src/server/modules/*/*.service.ts`.
- Never return `passwordHash`; use the `*PublicSelect` objects.
- Status and type values are VARCHAR columns validated against
  `src/server/domain/constants.ts`, so adding a value needs no enum migration.
- Text search uses `mode: "insensitive"` (PostgreSQL `LIKE` is case-sensitive).
- Emails and usernames are stored lower-case.
- All deletes of business records are soft deletes (`deletedAt`).
- Every write records an `AuditLogs` row (JSONB before/after) inside the same transaction.
