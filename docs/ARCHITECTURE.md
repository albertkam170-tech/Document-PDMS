# PDMS — System Architecture

Project Document Mapping & Management System. Next.js (App Router) + TypeScript,
Prisma ORM on PostgreSQL (Amazon RDS for PostgreSQL in production), RESTful API
under `/api/v1`, and a background scheduler for reminders and notifications that
uses PostgreSQL itself as its queue (no Redis).
Deployed on AWS.

## 1. Runtime topology (AWS)

```mermaid
flowchart LR
  B[Browser<br/>React · TanStack Query] -->|HTTPS| ALB[Application Load Balancer<br/>TLS via ACM]
  ALB --> W[ECS Fargate: web<br/>Next.js pages + /api/v1]
  W -->|Prisma, TLS| DB[(Amazon RDS<br/>PostgreSQL 16, Multi-AZ<br/>data + notification outbox)]
  WK[ECS Fargate: worker<br/>reminder scan, delivery] -->|Prisma, TLS| DB
  WK -->|SMTP| M[Microsoft 365 / Amazon SES]
  WK -->|Bot API| T[Telegram]
  W -->|StorageProvider| S[(Amazon S3<br/>private, SSE-KMS)]
  SM[Secrets Manager] -.->|env at task start| W & WK
  W -.->|optional OIDC| E[Entra ID]
```

- Web and worker tasks run in private subnets; only the ALB is public.
  RDS accepts connections only from the tasks' security group. The worker needs
  outbound access (NAT) to the SMTP host and `api.telegram.org`.
- Secrets (`DATABASE_URL`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `SMTP_PASSWORD`,
  `TELEGRAM_BOT_TOKEN`) come from Secrets Manager; nothing secret is baked into
  the image. SMTP and Telegram can also be configured in Admin › Notification
  settings, where the password and token are stored AES-256-GCM encrypted; a value
  set in the environment always wins.
- Logs go to CloudWatch Logs as JSON lines (one per request, with `requestId`).
- Migrations (`prisma migrate deploy`) run once per release from CI or a one-off
  ECS task before the new tasks start. Local development uses `docker compose`
  (PostgreSQL 16) or the portable PostgreSQL described in the README, and
  local-disk storage.

Two deployable processes share one codebase:

| Process | Entry | Responsibilities |
|---|---|---|
| `web` | `next start` | UI, REST API, auth, file upload/download; writes notifications to the outbox in the same transaction as the change that caused them |
| `worker` | `npm run worker` (`src/worker/index.ts`) | Reminder scan, approval-level escalation, delivery of queued email/Telegram with retry, heartbeat |

Both are stateless and can run several replicas. Work is claimed with row locks
(`FOR UPDATE SKIP LOCKED`) and the reminder scan with a PostgreSQL advisory lock,
so no message is sent twice and a scan never runs twice at once. In development
(`JOBS_EMBEDDED` unset, not production) the scheduler runs inside `next dev`
through `src/instrumentation.ts`, so no second process is needed. In production
set `JOBS_EMBEDDED=false` on the web tasks and run one worker task.
The worker runs TypeScript through `tsx` (a devDependency), so its image needs
the full `node_modules`, or a bundling step added in phase 6.

## 2. Layering (backend)

```
route.ts (HTTP)  →  service (business rules, transactions)  →  repository (Prisma queries)  →  PostgreSQL
      │                    │
      │                    └─ writes in the same transaction → audit log, workflow engine, notification outbox
      └─ apiHandler(): auth, RBAC, CSRF origin check, rate limit, Zod validation, error → JSON, request log
```

- **Route handlers** (`src/app/api/v1/**/route.ts`) are thin: parse input with Zod,
  call one service method, return `ok()` / `created()` / `paginated()`.
- **Services** (`src/server/modules/<module>/<module>.service.ts`) own business
  rules and wrap multi-row writes in `prisma.$transaction`.
- **Repositories** (`<module>.repository.ts`) are the only place that builds Prisma
  queries, so soft-delete filters and project-access filters are applied consistently.
- **Shared kernel** (`src/server/*`): `db`, `http` (responses, errors, handler,
  pagination), `auth`, `rbac`, `audit`, `security`, `storage`, `notifications`, `workflow`.

## 3. Modules

| Module | Backend services | Frontend pages | Phase |
|---|---|---|---|
| Auth & session | auth, session, login history | Login | 1 |
| Users / roles / departments / RBAC | user, role, permission, department | Admin › Users, Roles & permissions, Departments | 1 / A |
| Master data | lifecycle-admin, project-catalog, document-template, system-parameters | Admin › Lifecycle & documents, Project templates, System parameters | A |
| Projects & lifecycle | project, stage, member, stakeholder | Portfolio, Project detail, Lifecycle | 2 |
| Documents | document, version, storage | Repository, Document mapping | 2–3 |
| Workflow engine | workflow-definition, workflow-runtime | Workflow designer, Monitoring | 3 |
| Approvals | approval | Approval inbox | 3 |
| Scope & schedule | task (WBS), dependency, milestone, baseline, requirement | Schedule & Gantt | 2 |
| Cost | budget, cost | Budget monitoring | 2 |
| Risk | risk | Risk dashboard | 2 |
| Tracking | status report, issue, change request, decision | Issue & change management | 2 |
| Closure | closure, lessons learned | Lifecycle › Closure | 2 |
| Notifications & reminders | notification, reminder-rule, template, settings, delivery, jobs | Notification center (bell + page), Admin › Reminders, Admin › Notification settings | 4 |
| Dashboard & reports | report | Executive dashboard, Reports | 5 |
| Audit | audit | Audit trail | 1 (logging) / 5 (UI) |

## 4. Key designs

### 4.0 Stage registers (phase 2b)
The scope, schedule, cost, risk, tracking and closure registers share one
engine (`src/server/modules/registers/register.engine.ts`). Each register is
declared once in `register.definitions.ts`: create/update Zod schemas,
permissions per action, references to validate against the same project,
generated codes, a `prepare` hook for derived fields and rules (risk score,
actual dates, budget approval) and a `beforeDelete` guard. Generic routes
`/projects/:id/:register[/:itemId[/:action]]` dispatch to it; views that are
not lists (gantt, cost summary, risk matrix, closure, archive) live in
`project-controls.service.ts` and `closure.service.ts`. On the frontend one
`RegisterTable` renders every register from a column/field config.

### 4.1 Authentication & session
- Passwords hashed with bcrypt (cost 12). Account locks for 15 minutes after 5
  failed attempts (configurable in `SystemConfigurations`).
- Login creates a `Sessions` row and sets an httpOnly, `SameSite=Lax`, `Secure`
  (in production) cookie with a short JWT (HS256, `jose`) carrying `sid` and `sub`.
- Every API request verifies the JWT **and** checks the session row is not revoked
  or expired, so logout and admin "revoke sessions" take effect immediately.
- Sliding expiry: the cookie is renewed when less than half its lifetime remains.
- Entra ID (optional, later phase): OIDC code flow maps `oid` → `Users.externalId`.

### 4.2 Authorization (RBAC)
- Permission code = `<module>:<action>` (catalog in `src/server/rbac/permissions.ts`).
  Actions: view, create, edit, upload, download, delete, submit, approve, reject, configure.
- `RolePermissions` grants a permission to a role, optionally narrowed by
  department, lifecycle stage and document category (NULL = any).
- Project-level restriction: a user sees a project if they hold `project:view_all`
  or are its sponsor, manager, or a `ProjectMembers` row. Repositories apply this
  filter in the `WHERE` clause, never after fetching.
- `apiHandler({ permission })` rejects early with 403; services re-check scoped
  permissions (stage/category) once the target record is known.

### 4.3 Document lifecycle & versioning
- When a project is created from a template, one `ProjectDocuments` row is created
  per required `DocumentCategory`, status `NOT_STARTED`, with a due date from
  `ProjectTemplateDocuments.dueOffsetDays`. This is the document map.
- Upload: validate extension + MIME (magic bytes) + size against the category,
  compute SHA-256, stream to the `StorageProvider`, then in one transaction insert
  `DocumentVersions(versionNo = current + 1)` and bump `currentVersionNo`.
  Previous versions are never overwritten.
- Status machine: `NOT_STARTED → DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | REVISION_REQUIRED → (re-upload) DRAFT …`;
  `OVERDUE` and `PENDING` are derived on read from the due date and today in
  `GENERAL.TIMEZONE` (`effectiveStatus`, also used by list filters); the phase 4
  reminder scan reads them the same way (it does not write OVERDUE back yet). `PENDING` = not started and due
  within `DOCUMENT.PENDING_WINDOW_DAYS` (default 7). `ARCHIVED` at project closure.
- Uploads: the file is written under a fresh key
  (`projects/<projectId>/documents/<documentId>/<uuid><ext>`, never overwritten),
  then one transaction increments `currentVersionNo` (row lock → consecutive
  version numbers) and inserts the DocumentVersion; on failure the object is deleted.
- Downloads stream through `/api/v1/documents/:id/versions/:vid/download` after the
  project and scoped RBAC checks; the bucket stays private and the app's task role
  needs only `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on the bucket prefix
  (plus `kms:GenerateDataKey`/`kms:Decrypt` when SSE-KMS is used).

### 4.4 Workflow engine
- Definitions are data: `WorkflowDefinitions → WorkflowStages (levels) → WorkflowApprovers`
  (`src/server/modules/workflows`). A DRAFT is edited in place; editing an ACTIVE or
  INACTIVE version creates the next `version` as a DRAFT; running instances keep
  the version they started with. Activating a version makes the code's other
  versions INACTIVE; two codes may not be ACTIVE for the same category and scope.
- One engine, five record types, each behind an adapter (`workflow-adapters.ts`)
  that loads the record, says whether it may be submitted and sets its status at
  start / approval / rejection / return / withdraw: DOCUMENT, CHANGE_REQUEST,
  BUDGET, CLOSURE and PROJECT_STAGE (category STAGE_GATE). Documents require a
  workflow; the others keep their manual decision while no workflow is active,
  and the manual path is refused (409) once one is.
- Resolution at submit: ACTIVE definitions of the category whose scope matches;
  document category beats lifecycle stage beats unscoped; ties go to the most
  recently activated.
- Start (one transaction, `SELECT … FOR UPDATE` on the record): every level that
  applies is resolved up front so a missing approver fails the submission with a
  clear message, not halfway. Levels whose `conditionJson` is false, or whose
  only approver is the submitter (unless `WORKFLOW.ALLOW_SELF_APPROVAL`), get a
  SKIPPED task carrying the reason. The first remaining level gets one PENDING
  task per approver with `dueAt = now + slaHours`. `restartFrom = SAME_LEVEL`
  resumes a resubmission at the level that returned it.
- Conditions: `all / any / not` groups over a fixed field catalog
  (`workflow-condition.ts`: project budget, priority, category and department
  codes, stage code, document category, entity amount, schedule days).
- Decide (one transaction, row lock on `WorkflowInstances`, so two approvers at
  the same moment cannot both advance it): only the assignee of the current
  level's task; reject and revision need a comment. Level outcome by
  `approvalMode`: ANY first decision wins; ALL every task approved, any reject
  settles; MAJORITY more than half approve, rejected as soon as a majority is
  impossible. Revision always settles. `onReject` / `onRevision`: TERMINATE
  (record REJECTED), RETURN_TO_SUBMITTER (record back for changes),
  RETURN_TO_PREVIOUS (the last approved level decides again).
- Delegate re-assigns an open task (`delegatedFromId` kept); withdraw cancels
  open tasks and returns the record to draft. Documents also write
  `DocumentApprovals` rows per action.
- Access: an approver assigned a task in a project can read that project
  (`projectAccessWhere`), so a department manager outside the team can open the
  document under review; their role permissions still limit writes.
- Escalation: the reminder scan finds `PENDING` tasks whose level has
  `escalationAfterHours` and that have been open longer than that (counted from
  the task's creation). It notifies the escalation target once (approver's
  manager, project sponsor, a role or a user), sets `escalationLevel = 1` and
  `escalatedAt`, and writes an audit row. The task stays with its assignee.
- Every engine action (start, decide, delegate, cancel) calls `notifyWorkflow`
  in the same transaction: APPROVAL_REQUESTED to each newly pending assignee;
  APPROVED, REJECTED or REVISION_REQUESTED to the submitter when the instance
  ends; WITHDRAWN to assignees whose tasks were cancelled. The project's Telegram
  group gets only final outcomes. Nobody is notified about their own action.

### 4.5 Reminders & notifications
Code: `src/server/modules/notifications/` and `src/server/jobs/`.

**Outbox.** Every notification is a `NotificationLogs` row written with
`enqueue()` inside the caller's transaction, so it exists only if the change
committed. Per recipient and channel:
- IN_APP is delivered at once (a `UserNotifications` row) and logged SENT.
- EMAIL and TELEGRAM rows start QUEUED. If the channel is turned off, or the user
  has no Telegram chat ID, the row is SKIPPED with the reason, so the log shows
  why nobody was reached. An inactive template for a channel means no row.
- `dedupKey` is unique; inserts use `skipDuplicates`, so the same reminder is
  never queued twice, also with several workers or a rerun scan.

**Delivery** (`delivery.ts`): claims up to 25 due rows with
`UPDATE … FOR UPDATE SKIP LOCKED` (status SENDING), sends, and records
`sentAt` or the error. Temporary failures retry after 1, 5, 15, 60 and 180
minutes, up to `GENERAL.NOTIFICATION_MAX_RETRIES` attempts (default 5).
Permanent failures fail at once: SMTP 5xx, Telegram 4xx other than 429. Telegram
429 waits for `retry_after`. Rows left in SENDING for 10 minutes (a crashed
worker) go back to the queue. The bot token is removed from stored error text.
An administrator can send a FAILED or SKIPPED row again from the delivery log.

**Scheduler** (`scheduler.ts`), in the worker or embedded in the web server:
- delivery every `JOBS.DELIVERY_POLL_SECONDS` (10 s), plus straight after a
  notification is queued in the same process;
- reminder scan every `JOBS.REMINDER_SCAN_MINUTES` (15 min). One scan at a time
  (`pg_advisory_xact_lock`); each run is a `JobRuns` row with its counts,
  kept 30 days;
- heartbeat each minute in `JOBS.WORKER_HEARTBEAT`, shown in Admin ›
  Notification settings › Scheduler, where scans and delivery can also be run now.

**Reminder rules** (`ReminderRules`, Admin › Reminders) apply to documents
(due date) or to approval tasks (`dueAt` from the level's SLA):
| Trigger | Fires |
|---|---|
| BEFORE_DUE | exactly `offsetDays` days before the due date |
| ON_DUE | on the due date |
| AFTER_DUE | `offsetDays` days overdue (at least 1), then every `repeatEveryDays`, at most `maxRepeats` times |
| ESCALATION | once per due date, when `offsetDays` days overdue |

Days are calendar days in `GENERAL.TIMEZONE` (Asia/Jakarta). Documents are
checked while not approved, submitted or under review (NOT_STARTED, PENDING,
DRAFT, REVISION_REQUIRED, REJECTED, OVERDUE) in PLANNING or ACTIVE projects.
Recipients: OWNER, OWNER_MANAGER, ASSIGNEE, ASSIGNEE_MANAGER, PROJECT_MANAGER,
PROJECT_SPONSOR, ROLE (holders of a role in the project, else everyone with it),
PROJECT_GROUP (Telegram: the project's group chat, else
`TELEGRAM.DEFAULT_CHAT_ID`). A rule can be limited to a project, document
category or workflow (matched by code across versions). Every matching rule
sends, but the dedup key leaves out the rule, so one person gets one reminder per
item, day and channel; when rules overlap, the most specific one's template is
used (project > category / workflow > role > global).

**Templates** (`NotificationTemplates`): one row per code and channel. Values
in `{{…}}` placeholders are HTML-escaped in email bodies, which are wrapped in a
plain table layout; the text body is sent alongside. Unknown placeholders are
reported when saving and previewing.

**Channels.** EMAIL: nodemailer with a pooled connection; Microsoft 365 is
`smtp.office365.com:587` STARTTLS with a licensed mailbox (or one allowed to
`Send As`) and SMTP AUTH enabled for it; Amazon SES SMTP works the same way.
CC/BCC defaults apply to every email. TELEGRAM: Bot API `sendMessage` (HTML
parse mode); each user enters their own chat ID on the Notifications page; a
project can have a group chat ID. IN_APP: the bell in the top bar and the
Notifications page.

### 4.5b Dashboard & reports
Code: `src/server/modules/reports/`.
- `portfolio.ts` loads the projects the user may see (`projectAccessWhere` plus
  the filters) and, in a fixed number of grouped queries whatever the portfolio
  size, their document counts by stage and status (OVERDUE derived from the due
  date in `GENERAL.TIMEZONE`), budget and actual, overdue milestones and WBS
  tasks, open risks and issues, and pending / overdue approvals. The dashboard
  (`executive.ts`) and the project summary report share it, so their numbers agree.
- Trends are computed from timestamps already stored: completion at each month
  end from `createdAt` / `approvedAt` of required documents (a document that was
  approved and later sent back counts from its current approval only); approval
  turnaround from `WorkflowTasks.createdAt` → `actedAt`, late when `actedAt > dueAt`.
- Reports (`reports.ts`) return one shape (columns with types, rows, summary), so
  the page, CSV and Excel (`export.ts`, exceljs) share one path. Every export is
  an EXPORT audit row with its filters and row count.
- UI: `/dashboard` (filters in the URL; every tile, bar and row links to the
  filtered list behind it; every chart has a table view), `/reports`,
  `/admin/audit` (activity with before/after diff, sign-ins).

### 4.5c Administration & master data

All configuration in spec §8 is database-driven and edited in Administration:

- **Codes are fixed** once a stage, document category, project category,
  department or role exists. Workflow conditions (`stage.code`,
  `document.categoryCode`, `project.categoryCode`, `project.departmentCode`)
  and `Projects.currentStageCode` refer to them.
- **Nothing in use is hard-deleted.** A stage in use can only be deactivated;
  a category with documents can neither change stage nor be deleted. New
  projects get only active stages and active categories; an existing project
  offers a newly activated stage on its Lifecycle tab (`POST /projects/:id/stages`).
- **Stage order** is unique; a reorder moves rows to negative sequences first,
  then to 1…n, in one transaction under an advisory lock.
- **Role grants** are replaced as a whole (`PUT /roles/:id/permissions`). Grants
  are read from the database on every request, so a change applies to the next
  request of every affected user. SYSTEM_ADMIN bypasses grants.
- **System parameters** go through a typed registry
  (`src/server/modules/admin/system-parameters.ts`): only listed keys, each with
  limits and the default the code falls back to. Values are cached 60 s per
  process, so a separate worker sees a change within a minute.
- **Blank forms** (DocumentTemplates) use the document storage provider and the
  same file checks as documents; downloads are audited.

### 4.6 Storage
`StorageProvider` interface: `put(stream, key)`, `get(key)`, `delete(key)`,
`signedUrl(key, ttl)`. Implementations: `LocalStorage` (dev, `STORAGE_LOCAL_DIR`),
`S3Storage`, `AzureBlobStorage`, chosen by `STORAGE_PROVIDER`. Keys:
`projects/{projectId}/documents/{documentId}/v{n}/{uuid}{ext}`.

### 4.7 Security controls
| Control | Where |
|---|---|
| Password hashing (bcrypt 12) | `src/server/auth/password.ts` |
| Secure session (httpOnly cookie, server-side revocation) | `src/server/auth/session.ts` |
| CSRF: `Origin`/`Host` check on non-GET + `SameSite=Lax` | `src/server/http/handler.ts` |
| Rate limiting (login: 10/min/IP; API: 300/min/user) | `src/server/security/rate-limit.ts` (per process; behind several web tasks also use AWS WAF rate rules) |
| Input validation (Zod on every body/query) | module `*.schema.ts` |
| SQL injection | Prisma parameterised queries only; no raw string SQL |
| File validation (extension, magic bytes, size) | storage/upload service (Phase 2) |
| Secrets encrypted at rest (AES-256-GCM) | `src/server/security/crypto.ts` |
| Audit trail (who, what, before/after, IP) | `src/server/audit/audit.service.ts` |
| Security headers (CSP, HSTS, X-Frame-Options) | `next.config.ts` |

### 4.8 API conventions
See [API.md](API.md): versioned `/api/v1`, JSON envelope, pagination, filtering,
sorting, standard error codes.

## 5. Folder structure

```
pdms/
├─ docs/                      ARCHITECTURE.md, ERD.md, API.md
├─ prisma/
│  ├─ schema.prisma           PostgreSQL data model
│  ├─ migrations/             generated by `prisma migrate dev`
│  └─ seed.ts                 roles, permissions, stages, categories, admin, templates
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login/        login page
│  │  ├─ (app)/               authenticated shell (sidebar, top bar, breadcrumb)
│  │  │  ├─ dashboard/        executive dashboard
│  │  │  ├─ projects/         portfolio, [id]/ detail, lifecycle, documents, schedule…
│  │  │  ├─ approvals/        approval inbox
│  │  │  ├─ notifications/
│  │  │  ├─ reports/
│  │  │  └─ admin/            users, roles, departments, workflows, reminders, config, audit
│  │  └─ api/v1/              REST route handlers (one folder per resource)
│  ├─ components/
│  │  ├─ ui/                  shadcn/ui primitives
│  │  └─ layout/              app shell pieces
│  ├─ hooks/                  reusable React hooks (useApiQuery, useCurrentUser…)
│  ├─ lib/                    client utilities (api client, cn, formatters)
│  ├─ providers/              QueryClient provider
│  ├─ proxy.ts                route protection for pages (Next.js 16 "proxy", formerly middleware)
│  ├─ server/                 server-only code (never imported by client components)
│  │  ├─ config/env.ts        Zod-validated environment
│  │  ├─ db/prisma.ts         Prisma singleton
│  │  ├─ http/                response, errors, handler, pagination
│  │  ├─ auth/                password, session, current user
│  │  ├─ rbac/                permission catalog, authorize, project access
│  │  ├─ security/            rate limit, crypto
│  │  ├─ audit/               audit service
│  │  ├─ domain/constants.ts  status/type value sets (VARCHAR, validated by Zod)
│  │  ├─ storage/             Local / S3 providers, upload validation (Phase 2)
│  │  ├─ workflow/            engine                                 (Phase 3)
│  │  ├─ jobs/                scheduler, job runs, jobs service      (Phase 4)
│  │  └─ modules/<module>/    *.schema.ts, *.repository.ts, *.service.ts
│  ├─ instrumentation.ts      starts the embedded scheduler (dev)
│  └─ worker/index.ts         standalone worker entry                (Phase 4)
├─ .env.example
├─ next.config.ts
├─ package.json
└─ tsconfig.json
```

## 6. Delivery plan

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture, ERD, Prisma schema, PostgreSQL connection, authentication, RBAC, user/role admin API | Done |
| 2 | Projects, lifecycle stages, document repository & upload, document mapping, scope/schedule/cost/risk/tracking/closure CRUD | Done (2a, 2b) |
| 3 | Workflow designer, workflow engine, approval inbox, version control UI | Done |
| 4 | Email (SMTP/M365), Telegram, reminder scheduler, escalation, delivery logs, notification center | Done (not yet tried against a real SMTP server or bot) |
| 5 | Executive dashboard, reports with CSV/Excel export, audit trail UI | Done |
| A | Administration panel: roles & permission matrix, departments, lifecycle stages, document categories & blank forms, project categories & templates, system parameters | Done |
| 6 | Tests (unit, API integration against PostgreSQL, e2e), security tests, performance, AWS production deployment (ECS, RDS, S3) | Done, except browser e2e tests; Docker/Terraform/CI written but not yet run against AWS ([DEPLOYMENT.md](DEPLOYMENT.md), [SECURITY.md](SECURITY.md)) |
