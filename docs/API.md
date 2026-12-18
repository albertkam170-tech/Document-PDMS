# PDMS — REST API Specification (v1)

Base URL: `/api/v1`. JSON over HTTPS. All endpoints except `POST /auth/login` and
`GET /health` require an authenticated session (httpOnly cookie `pdms_session`).

## 1. Conventions

### Response envelope
```jsonc
// success
{ "success": true, "data": { ... } }
// success, list
{ "success": true, "data": [ ... ], "meta": { "page": 1, "pageSize": 20, "total": 134, "totalPages": 7 } }
// error
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Invalid request", "details": { "fieldErrors": { "email": ["Invalid email"] } } }, "requestId": "b1f…" }
```

### Status codes & error codes
| HTTP | `error.code` | When |
|---|---|---|
| 200 / 201 / 204 | – | OK / created / no content |
| 400 | `VALIDATION_ERROR`, `BAD_REQUEST` | Zod validation failed, malformed JSON |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `SESSION_EXPIRED` | no/invalid session, wrong login |
| 403 | `FORBIDDEN`, `CSRF_REJECTED` | missing permission, project access denied, cross-origin write |
| 404 | `NOT_FOUND` | record absent or soft-deleted |
| 409 | `CONFLICT`, `INVALID_STATE` | unique violation, illegal status transition |
| 413 | `FILE_TOO_LARGE` | upload exceeds category limit |
| 413 | `PAYLOAD_TOO_LARGE` | JSON body over 1 MB |
| 415 | `UNSUPPORTED_FILE_TYPE` | extension/MIME not allowed |
| 423 | `ACCOUNT_LOCKED` | too many failed logins |
| 429 | `RATE_LIMITED` | rate limit hit (`Retry-After` header) |
| 500 | `INTERNAL_ERROR` | unexpected; details logged with `requestId` |

### Lists: pagination, sorting, filtering, search
`?page=1&pageSize=20` (max 100) · `?sort=createdAt:desc,name:asc` (whitelisted
fields per resource) · filters as plain params, e.g. `?status=ACTIVE&departmentId=…`;
multi-value with commas `?status=SUBMITTED,UNDER_REVIEW` · date ranges
`?dueFrom=2027-01-01&dueTo=2027-03-31` · free text `?q=charter`.

### Headers
`X-Request-Id` is returned on every response (and accepted if sent). Writes
(POST/PUT/PATCH/DELETE) must come from the same origin (checked via `Origin`).

## 2. Endpoints

Legend — **Perm**: permission code required (`module:action`); *project* = also
requires access to the project. *scoped*: also checked against the grant's department / lifecycle stage / document category scope. **Ph**: delivery phase. ✅ = implemented now.

### Health & auth
| Method | Path | Perm | Ph | |
|---|---|---|---|---|
| GET | `/health` | public | 1 | ✅ DB connectivity check |
| POST | `/auth/login` | public | 1 | ✅ `{ identifier, password }` → user + permissions, sets cookie |
| POST | `/auth/logout` | session | 1 | ✅ revokes session, clears cookie |
| GET | `/auth/me` | session | 1 | ✅ current user, roles, permissions |
| POST | `/auth/change-password` | session | 1 | ✅ `{ currentPassword, newPassword }` |

### Administration: users, roles, departments
| Method | Path | Perm | Ph | |
|---|---|---|---|---|
| GET | `/users` | `user:view` | 1 | ✅ filters: `q, departmentId, roleId, isActive` |
| POST | `/users` | `user:create` | 1 | ✅ |
| GET | `/users/:id` | `user:view` | 1 | ✅ |
| PUT | `/users/:id` | `user:edit` | 1 | ✅ includes `roleIds[]` |
| DELETE | `/users/:id` | `user:delete` | 1 | ✅ soft delete + revoke sessions |
| GET | `/roles` | `role:view` | 1 | ✅ |
| POST | `/roles` | `role:configure` | 1 | ✅ |
| GET | `/roles/:id` | `role:view` | 1 | ✅ with grants |
| PUT | `/roles/:id` | `role:configure` | 1 | ✅ |
| DELETE | `/roles/:id` | `role:configure` | 1 | ✅ system roles refused |
| PUT | `/roles/:id/permissions` | `role:configure` | 1 | ✅ replace grants `[{ permissionCode, departmentId?, lifecycleStageId?, documentCategoryId? }]` |
| GET | `/permissions` | `role:view` | 1 | ✅ catalog |
| GET/POST | `/departments` | `department:view` / `department:configure` | 1 | ✅ |
| GET/PUT/DELETE | `/departments/:id` | `department:view` / `department:configure` | 1 | ✅ code fixed after creation; delete refused while it has users or sub-departments |

### Master data & configuration (Administration)
Admin lists include inactive records and usage counts. Codes are fixed once a
record exists (workflow conditions refer to stage, category and department
codes); update bodies ignore `code`. Records in use are never hard-deleted:
the API answers 409 `INVALID_STATE` and says to deactivate instead.

| Method | Path | Perm | Ph | |
|---|---|---|---|---|
| GET/POST | `/admin/lifecycle-stages` | `config:view` / `config:configure` | A ✅ | new stages go last |
| PUT/DELETE | `/admin/lifecycle-stages/:id` | `config:configure` | A ✅ | at least one stage stays active; DELETE only for a stage nothing refers to |
| PUT | `/admin/lifecycle-stages/order` | `config:configure` | A ✅ | `{ ids: [every stage id, new order] }` |
| GET/POST | `/admin/document-categories` | `config:view` / `config:configure` | A ✅ | filters `lifecycleStageId, isActive, q`; returns `{ categories, globalMaxUploadMb }`; `allowedExtensions` is normalised (".PDF; docx" → ".pdf,.docx") and limited to types the server verifies by content |
| PUT/DELETE | `/admin/document-categories/:id` | `config:configure` | A ✅ | a category with documents cannot change stage or be deleted |
| GET/POST | `/admin/project-categories`, PUT/DELETE `/:id` | `config:*` | A ✅ | delete refused while projects or templates use it |
| GET/POST | `/admin/project-templates`, GET/PUT/DELETE `/:id` | `config:*` | A ✅ | `documents: [{ documentCategoryId, isRequired, dueOffsetDays }]` replaces the list; affects projects created afterwards |
| GET/POST | `/admin/document-templates` | `config:view` / `config:configure` | A ✅ | POST multipart: `file, documentCategoryId, name, version`; same type/signature/size checks as documents |
| PUT/DELETE | `/admin/document-templates/:id` | `config:configure` | A ✅ | `name, version, isActive`; DELETE is soft, the file is kept |
| GET | `/document-templates?documentCategoryId=` | `document:view` | A ✅ | active blank forms |
| GET | `/document-templates/:id/download` | `document:download` | A ✅ | audited; inactive forms only for `config:view` |
| GET/PUT | `/admin/system-parameters` | `config:view` / `config:configure` | A ✅ | registry of 9 typed parameters (limits, defaults); PUT `{ values: { key: value \| null } }`, null = default; one bad value saves nothing; email/Telegram keys are not accepted here |
| GET | `/lifecycle-stages`, `/document-categories?stage=`, `/project-categories`, `/project-templates` (active only, for forms) | `lifecycle:view`, `document:view`, `project:view` | 2a ✅ | |
| GET | `/lookups/users?q=` (people picker, max 50, name/email/department only), `/lookups/departments` | session | 2a ✅ | |

### Projects & lifecycle
| Method | Path | Perm | Ph |
|---|---|---|---|
| GET | `/projects` (filters `status, health, departmentId, managerId, sponsorId, categoryId, q`; only projects the user can access) | `project:view` | 2 ✅ |
| POST | `/projects` (always creates one stage per active lifecycle stage, dated by splitting the planned window; with `templateId` also the template's documents) | `project:create` | 2 ✅ |
| GET/PUT/DELETE | `/projects/:id` (DELETE is a soft delete, refused while ACTIVE) | `project:view/edit/delete` *project* | 2 ✅ |
| GET/POST | `/projects/:id/members`, PUT/DELETE `/projects/:id/members/:memberId` | `project:view` / `project:edit` *project* | 2 ✅ |
| GET/POST | `/projects/:id/stakeholders`, PUT/DELETE `/projects/:id/stakeholders/:stakeholderId` (strategy derived from influence × interest) | `project:view` / `project:edit` *project* | 2 ✅ |
| GET | `/projects/:id/stages` (with document summary per stage) | `lifecycle:view` *project* | 2 ✅ |
| POST | `/projects/:id/stages` (adds stages for lifecycle stages activated later) | `lifecycle:edit` *project* | 2 ✅ |
| PUT | `/stages/:id` (dates, status, remarks; APPROVED also needs `lifecycle:approve` until stage gates arrive) | `lifecycle:edit` *project* | 2 ✅ |
| POST | `/stages/:id/submit` (stage-gate approval) | `lifecycle:submit` *project* | 3 |
| GET | `/projects/:id/document-map` (matrix per stage with counts and %) | `document:view` *project* | 2 ✅ |

### Documents
| Method | Path | Perm | Ph |
|---|---|---|---|
| GET | `/documents` (filters `projectId, stage, documentCategoryId, departmentId, ownerId, status` (comma list; OVERDUE/PENDING are date-derived), `mine=true`, `q`; scoped grants narrow the result) | `document:view` | 2 ✅ |
| POST | `/documents` (number generated as `<project>-<prefix>-NNN`) | `document:create` *scoped* | 2 ✅ |
| GET/PUT/DELETE | `/documents/:id` (GET includes versions, approval history and `can` flags; DELETE refused while submitted, in review or approved) | `document:view/edit/delete` *scoped* | 2 ✅ |
| POST | `/documents/:id/upload` (multipart `file`, `changeNote`) → new version; extension + content signature checked, size limit per category and global; status becomes DRAFT; refused while in review | `document:upload` *scoped* | 2 ✅ |
| GET | `/documents/:id/versions` | `document:view` *scoped* | 2 ✅ |
| GET | `/documents/:id/versions/:versionId/download` (`?inline=1` previews PDF/images/text; audited) | `document:download` *scoped* | 2 ✅ |
| POST | `/documents/:id/submit` `{ comment? }` → starts the document's workflow (needs an uploaded version; status DRAFT, REVISION_REQUIRED or REJECTED) | `document:submit` *scoped* | 3 ✅ |
| GET | `/documents/:id/approvals` (history: SUBMIT, APPROVE, REJECT, REVISION, DELEGATE, WITHDRAW) | `document:view` *scoped* | 3 ✅ |

### Workflow & approvals
| Method | Path | Perm | Ph |
|---|---|---|---|
| GET | `/workflows` (filters `q, category, status`, `allVersions=true`; default newest version per code, with `activeVersion`) | `workflow:view` | 3 ✅ |
| GET | `/workflows/meta` (enums, condition fields, roles, departments, stages, document categories for the designer) | `workflow:view` | 3 ✅ |
| POST | `/workflows` (header + ordered `levels[]` with approvers and optional condition; created as DRAFT) | `workflow:configure` | 3 ✅ |
| GET/PUT/DELETE | `/workflows/:id` (PUT edits a DRAFT in place; on ACTIVE/INACTIVE creates the next version as DRAFT and returns `newVersion: true`; DELETE only an unused DRAFT) | `workflow:view/configure` | 3 ✅ |
| POST | `/workflows/:id/activate` (other versions of the code become INACTIVE; 409 when another code covers the same category + scope), `/workflows/:id/deactivate` | `workflow:configure` | 3 ✅ |
| GET | `/workflow-instances` (monitoring; filters `status, projectId, entityType, entityId, overdue=true, mine=true`) | `workflow:view` | 3 ✅ |
| GET | `/workflow-instances/:id` (tasks + level timeline; visible to workflow viewers, the submitter and the assignees) | session | 3 ✅ |
| GET | `/workflow-instances/entity?entityType=&entityId=` (history of one record, the governing workflow, `canSubmit`) | the record's view permission | 3 ✅ |
| POST | `/workflow-instances/:id/cancel` `{ comment? }` (withdraw; the submitter or `workflow:configure`) | session | 3 ✅ |
| GET | `/approvals/pending` (my open tasks; filters `entityType, overdue=true`), `/approvals/count` | `approval:view` / session | 3 ✅ |
| POST | `/approvals/:taskId/approve` `{ comment? }` | `approval:approve` (assignee only) | 3 ✅ |
| POST | `/approvals/:taskId/reject` `{ comment }`, `/approvals/:taskId/revision` `{ comment }` | `approval:reject` (assignee only) | 3 ✅ |
| POST | `/approvals/:taskId/delegate` `{ userId, comment? }` (not to the submitter or someone already on the level) | `approval:approve` (assignee or admin) | 3 ✅ |
| POST | `/stages/:id/submit` (stage gate: STAGE_GATE workflow, otherwise → PENDING_APPROVAL) | `lifecycle:submit` *project* | 3 ✅ |

Submitting a change request (`POST /projects/:id/change-requests/:itemId/submit`), a budget line
(`POST /projects/:id/budgets/:itemId/submit`) or the closure (`POST /projects/:id/closure/submit`)
starts its workflow when an ACTIVE one covers it; otherwise the record keeps its manual decision.
While a workflow covers a record, its manual decision paths (PUT status APPROVED/REJECTED,
`/closure/decision`, stage PUT APPROVED) return 409, and records under review cannot be edited.
Validation errors (400) now also carry `details.issues[]` with nested paths such as
`levels.1.approvers.0.roleId`.

### Scope, schedule, cost, risk, tracking, closure
All under `/projects/:id/...`, *project* access required. Every register
offers `GET` (list: `q`, register filters, `page`, `pageSize`) · `POST` ·
`GET/PUT/DELETE /:register/:itemId`, served by one register engine
(`src/server/modules/registers`). Codes (`REQ-001`, `RSK-001` …) are generated.
Writes are refused with 409 once the project is ARCHIVED.

| Resource | Path | Perm module | Ph |
|---|---|---|---|
| WBS tasks (+ dictionary) | `/tasks` (unpaged, WBS order, each row has `depth`; `wbsCode` generated; cycle and date checks; a parent with subtasks cannot be deleted) | `schedule` | 2b ✅ |
| Dependencies | `GET/POST /tasks/:taskId/dependencies` (loop → 400, duplicate → 409), `DELETE /dependencies/:depId` | `schedule` | 2b ✅ |
| Milestones | `/milestones` (ACHIEVED fills `actualDate`) | `schedule` | 2b ✅ |
| Baselines | `GET/POST /baselines` (POST snapshots the schedule and copies planned → baseline dates) | `schedule:view` / `schedule:submit` | 2b ✅ |
| Gantt data | `GET /gantt` (tasks with variance days and late flag, deps, milestones, latest baseline, range, summary with SPI) | `schedule:view` | 2b ✅ |
| Requirements (RTM) | `/requirements` (links owner, WBS task, document) | `scope` | 2b ✅ |
| Budget lines | `/budgets`, `POST /budgets/:itemId/submit` (APPROVED/REJECTED needs `budget:approve`; changing money on an approved line returns it to DRAFT; refused delete while costs exist) | `budget` | 2b ✅ |
| Actual costs | `/costs` | `budget` | 2b ✅ |
| Cost summary | `GET /cost-summary` (per line and totals: budget, actual, remaining, forecast, variance; by category; monthly cumulative) | `budget:view` | 2b ✅ |
| Risks | `/risks` (score = probability × impact, level derived), `GET /risk-matrix` (5×5, by level/category, top 5) | `risk` | 2b ✅ |
| Status reports | `/status-reports` (progress defaults to weighted WBS progress; one per period → 409) | `tracking` | 2b ✅ |
| Issues | `/issues`, `POST /issues/:itemId/escalate` (only way to ESCALATED; raises level) | `tracking` | 2b ✅ |
| Change requests | `/change-requests`, `POST /change-requests/:itemId/submit` (workflow when active); manual approve/reject via PUT `status` needs `approval:approve` and no active workflow; decided requests are frozen except APPROVED → IMPLEMENTED | `tracking` | 2b/3 ✅ |
| Decisions | `/decisions` | `tracking` | 2b ✅ |
| Lessons learned | `/lessons-learned` | `closure` | 2b ✅ |
| Closure | `GET/PUT /closure` (readiness checks; editable in DRAFT), `POST /closure/submit` (needs verified deliverables, UAT sign-off, summary), `POST /closure/decision` `{ decision: APPROVE\|RETURN, comment }`, `POST /archive` (`closure:approve`; archives approved docs and the project) | `closure` | 2b ✅ |

### Notifications & reminders
| Method | Path | Perm | Ph |
|---|---|---|---|
| GET | `/notifications` (my in-app; `?unread=1`, paged) | session | 4 ✅ |
| GET | `/notifications/unread-count` | session | 4 ✅ |
| POST | `/notifications/:id/read`, `/notifications/read-all` | session | 4 ✅ |
| GET/PUT | `/notifications/settings` (my channels; PUT `{ telegramChatId }`) | session | 4 ✅ |
| POST | `/notifications/test` `{ channel: EMAIL\|TELEGRAM\|IN_APP, to? }`: sent at once, logged. Without `to` it goes to the caller; another recipient needs `notification:configure`. 10/min | session | 4 ✅ |
| GET | `/notifications/logs` (filters `status, channel, source, eventType, recipientUserId, from, to, q`; `meta.last24h` counts) | `notification:configure` or `audit:view` | 4 ✅ |
| GET | `/notifications/logs/:id` (with the message text) | `notification:configure` or `audit:view` | 4 ✅ |
| POST | `/notifications/logs/:id/retry` (FAILED/SKIPPED → QUEUED, attempts reset) | `notification:configure` | 4 ✅ |
| GET | `/reminder-rules` (`?appliesTo=DOCUMENT\|APPROVAL_TASK`), `/reminder-rules/meta` (triggers, recipients, templates, scopes), `/reminder-rules/:id` | `notification:configure` or `notification:view` | 4 ✅ |
| POST/PUT/DELETE | `/reminder-rules` (`/:id`; soft delete). Body `{ name, appliesTo, triggerType: BEFORE_DUE\|ON_DUE\|AFTER_DUE\|ESCALATION, offsetDays, repeatEveryDays?, maxRepeats?, recipientType, roleId? (only with recipient ROLE), channels[], templateCode?, documentCategoryId?, projectId?, workflowDefinitionId?, isActive }` | `notification:configure` | 4 ✅ |
| GET | `/notification-templates` (grouped by code, one row per channel, with placeholder list) | `notification:configure` | 4 ✅ |
| PUT | `/notification-templates/:id` `{ subject?, bodyHtml?, bodyText, isActive }` (email needs a subject; unknown placeholders are reported) | `notification:configure` | 4 ✅ |
| POST | `/notification-templates/preview` `{ channel, subject?, bodyHtml?, bodyText }` → rendered with sample values | `notification:configure` | 4 ✅ |
| GET/PUT | `/settings/email` (SMTP; password never returned, `passwordSet`; read-only when `SMTP_HOST` is set in the environment) | GET `notification:configure` or `config:view`; PUT `notification:configure` | 4 ✅ |
| POST | `/settings/email/verify` (SMTP connect + login, 10/min) | `notification:configure` | 4 ✅ |
| GET/PUT | `/settings/telegram` (token never returned, `tokenSet`) | as email | 4 ✅ |
| GET | `/settings/telegram/bot` (`getMe` + chat IDs from recent updates, 20/min) | `notification:configure` | 4 ✅ |
| GET/PUT | `/jobs` (scheduler heartbeat, queue size, recent scans; PUT `{ reminderScanMinutes, deliveryPollSeconds, maxAttempts, timezone }`) | `notification:configure` | 4 ✅ |
| POST | `/jobs/reminder-scan/run`, `/jobs/delivery/run` (6/min) | `notification:configure` | 4 ✅ |

Notifications are also created by the workflow engine (approval requested,
approved, rejected, revision requested, withdrawn) and by the reminder scan; no
endpoint is needed for those.

### Reports & dashboard
Portfolio filters on every endpoint below: `departmentId, categoryId, managerId, projectId` (UUIDs) and `status` (project statuses, comma-separated). Data is always limited to the projects the caller can see (`project:view_all`, or sponsor / manager / member / assigned approver).

| Method | Path | Perm | Ph |
|---|---|---|---|
| GET | `/reports/executive-summary`: KPI cards (projects total / active / completed / delayed, budget and actual in the main currency, documents approved, pending and overdue approvals, overdue documents, overall completion) and chart series (status distribution, 12-month completion trend, budget vs actual, documents by stage, approval performance for 6 months, open risks by level and top 5, timeline, attention list) | `dashboard:view` | 5 ✅ |
| GET | `/reports` (list) | `report:view` | 5 ✅ |
| GET | `/reports/project-summary` | `report:view` | 5 ✅ |
| GET | `/reports/document-status` (+ `docStatus` csv incl. derived OVERDUE, `stage` code, `documentCategoryId`) | `report:view` | 5 ✅ |
| GET | `/reports/workflow-performance` (+ `from, to` YYYY-MM-DD, default last 90 days): per workflow level decided / approved / rejected / revision, within SLA %, median / average / longest hours, escalated, open and overdue now | `report:view` | 5 ✅ |
| GET | `/reports/project-overdue`: overdue documents, approvals, milestones, WBS tasks and issues in open projects | `report:view` | 5 ✅ |
| GET | `/reports/:name/export?format=xlsx\|csv` (same filters; audit action EXPORT; 20/min) | `report:download` | 5 ✅ |

Report body: `{ name, title, description, generatedAt, filters, columns: [{ key, label, type: text|number|money|percent|date|datetime|bool }], rows, truncated, summary }`; at most 10,000 rows. CSV is UTF-8 with BOM; text that a spreadsheet would run as a formula (`= + - @`) is prefixed with `'`. Excel adds an "About" sheet with the filters, the user and the time.

"Delayed" project: open (PLANNING, ACTIVE, ON_HOLD) and past its planned end, or with a milestone past its date not achieved, or a WBS task past its planned end not completed. Budget: the project envelope, else the sum of its budget lines; actual: costs not VOID. Amounts in different currencies are never added together.

### Audit
| Method | Path | Perm | Ph |
|---|---|---|---|
| GET | `/audit-logs` (filters `userId, entityType` csv`, entityId, projectId, action` csv`, from, to` (a bare day covers the whole day)`, q` (user name or email, record ID, record type, request ID, IP prefix); rows include the project code) | `audit:view` | 5 ✅ |
| GET | `/audit-logs/:id` | `audit:view` | 5 ✅ |
| GET | `/audit-logs/meta` (actions and record types with counts; one option per record type covers both spellings, e.g. `CHANGE_REQUEST,ChangeRequest`) | `audit:view` | 5 ✅ |
| GET | `/audit-logs/export?format=xlsx\|csv` (same filters, at most 50,000 rows, before/after as JSON; audited; 10/min) | `audit:view` | 5 ✅ |
| GET | `/login-history` (filters `userId, success, q` (typed identifier or IP)`, from, to`) | `audit:view` | 5 ✅ |

## 3. Examples

```http
POST /api/v1/auth/login
Content-Type: application/json

{ "identifier": "admin@pdms.local", "password": "••••••••" }
```
```json
{ "success": true, "data": { "user": { "id": "…", "fullName": "System Administrator", "email": "admin@pdms.local", "roles": ["SYSTEM_ADMIN"] }, "permissions": ["user:view", "…"] } }
```

```http
GET /api/v1/users?page=1&pageSize=20&sort=fullName:asc&q=rina&isActive=true
```
