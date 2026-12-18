# PDMS — Entity Relationship Diagram

Source of truth: [`prisma/schema.prisma`](../prisma/schema.prisma). The diagram is
split by area for readability; table names match the PostgreSQL tables (`@@map`, quoted PascalCase).

Common columns on most tables, omitted below: `CreatedAt`, `UpdatedAt`,
`CreatedById`, `UpdatedById` (audit columns, no FK), `DeletedAt` (soft delete).
All keys are `UUID`; timestamps are `TIMESTAMPTZ`; JSON columns are `JSONB`.

## Identity & access

```mermaid
erDiagram
  Departments ||--o{ Departments : "parent of"
  Departments ||--o{ Users : employs
  Users |o--o{ Departments : manages
  Users ||--o{ Users : "manager of"
  Users ||--o{ UserRoles : has
  Roles ||--o{ UserRoles : "assigned in"
  Roles ||--o{ RolePermissions : grants
  Permissions ||--o{ RolePermissions : "granted in"
  RolePermissions }o--o| Departments : "scoped to"
  RolePermissions }o--o| LifecycleStages : "scoped to"
  RolePermissions }o--o| DocumentCategories : "scoped to"
  Users ||--o{ Sessions : opens
  Users |o--o{ LoginHistory : attempts

  Users { uuid Id PK varchar Email UK varchar Username UK varchar PasswordHash uuid DepartmentId FK uuid ManagerId FK varchar TelegramChatId boolean IsActive }
  Roles { uuid Id PK varchar Code UK boolean IsSystem }
  Permissions { uuid Id PK varchar Code UK varchar Module varchar Action }
  RolePermissions { uuid Id PK uuid RoleId FK uuid PermissionId FK uuid DepartmentId FK uuid LifecycleStageId FK uuid DocumentCategoryId FK }
  Sessions { uuid Id PK uuid UserId FK timestamptz ExpiresAt timestamptz RevokedAt }
```

## Projects, lifecycle & documents

```mermaid
erDiagram
  ProjectCategories ||--o{ Projects : classifies
  ProjectCategories ||--o{ ProjectTemplates : groups
  ProjectTemplates ||--o{ ProjectTemplateDocuments : requires
  DocumentCategories ||--o{ ProjectTemplateDocuments : "required by"
  ProjectTemplates |o--o{ Projects : "instantiated as"
  Departments |o--o{ Projects : owns
  Users |o--o{ Projects : "sponsors / manages"
  Projects ||--o{ ProjectMembers : has
  Users ||--o{ ProjectMembers : "member of"
  Projects ||--o{ ProjectStakeholders : maps
  Projects ||--o{ ProjectStages : "goes through"
  LifecycleStages ||--o{ ProjectStages : "instance of"
  LifecycleStages ||--o{ DocumentCategories : contains
  DocumentCategories ||--o{ DocumentTemplates : "blank forms"
  Projects ||--o{ ProjectDocuments : owns
  ProjectStages ||--o{ ProjectDocuments : contains
  DocumentCategories ||--o{ ProjectDocuments : types
  ProjectDocuments ||--o{ DocumentVersions : "versioned as"
  ProjectDocuments ||--o{ DocumentApprovals : "history of"
  DocumentVersions |o--o{ DocumentApprovals : "decided on"
  Users ||--o{ DocumentVersions : uploads

  Projects { uuid Id PK varchar Code UK varchar Status varchar Health decimal BudgetAmount decimal CompletionPct uuid SponsorId FK uuid ManagerId FK }
  ProjectStages { uuid Id PK uuid ProjectId FK uuid LifecycleStageId FK varchar Status decimal CompletionPct }
  LifecycleStages { uuid Id PK varchar Code UK int Sequence UK }
  DocumentCategories { uuid Id PK varchar Code UK uuid LifecycleStageId FK boolean IsRequired varchar AllowedExtensions int MaxFileSizeMb }
  ProjectDocuments { uuid Id PK varchar DocumentNumber UK uuid ProjectId FK uuid ProjectStageId FK uuid DocumentCategoryId FK uuid OwnerId FK varchar Status int CurrentVersionNo date DueDate }
  DocumentVersions { uuid Id PK uuid DocumentId FK int VersionNo varchar StorageProvider varchar StorageKey varchar ChecksumSha256 bigint SizeBytes }
  DocumentApprovals { uuid Id PK uuid DocumentId FK uuid WorkflowTaskId FK uuid ActorId FK varchar Action varchar Comment }
```

Unique: `ProjectMembers(ProjectId, UserId)`, `ProjectStages(ProjectId, LifecycleStageId)`,
`DocumentVersions(DocumentId, VersionNo)`, `ProjectTemplateDocuments(TemplateId, DocumentCategoryId)`.

## Workflow engine

```mermaid
erDiagram
  WorkflowDefinitions ||--o{ WorkflowStages : "levels"
  WorkflowStages ||--o{ WorkflowApprovers : "approved by"
  WorkflowDefinitions }o--o| LifecycleStages : "applies to"
  WorkflowDefinitions }o--o| DocumentCategories : "applies to"
  WorkflowApprovers }o--o| Users : user
  WorkflowApprovers }o--o| Roles : role
  WorkflowApprovers }o--o| Departments : department
  WorkflowStages }o--o| Roles : "escalate to"
  WorkflowStages }o--o| Users : "escalate to"
  WorkflowDefinitions ||--o{ WorkflowInstances : runs
  Projects ||--o{ WorkflowInstances : "has"
  WorkflowInstances ||--o{ WorkflowTasks : creates
  WorkflowStages ||--o{ WorkflowTasks : "task of"
  Users ||--o{ WorkflowTasks : "assigned"
  WorkflowTasks |o--o{ DocumentApprovals : records

  WorkflowDefinitions { uuid Id PK varchar Code int Version varchar Category varchar Status varchar OnReject varchar OnRevision }
  WorkflowStages { uuid Id PK uuid WorkflowDefinitionId FK int Sequence varchar ApprovalMode varchar ConditionJson int SlaHours int EscalationAfterHours }
  WorkflowApprovers { uuid Id PK uuid WorkflowStageId FK varchar ApproverType varchar ProjectRole }
  WorkflowInstances { uuid Id PK varchar EntityType uuid EntityId varchar Status int CurrentSequence }
  WorkflowTasks { uuid Id PK uuid InstanceId FK uuid AssigneeId FK varchar Status timestamptz DueAt int EscalationLevel }
```

`WorkflowInstances.EntityId` is polymorphic (document, project stage, change
request, budget, closure), resolved by `EntityType`; no FK by design.

## Scope, schedule, cost, risk, tracking, closure

```mermaid
erDiagram
  Projects ||--o{ ProjectTasks : "WBS"
  ProjectTasks ||--o{ ProjectTasks : "parent of"
  ProjectTasks ||--o{ TaskDependencies : predecessor
  ProjectTasks ||--o{ TaskDependencies : successor
  Projects ||--o{ ProjectMilestones : has
  ProjectStages |o--o{ ProjectMilestones : "gates"
  Projects ||--o{ ProjectRequirements : "RTM"
  ProjectTasks |o--o{ ProjectRequirements : "traces to"
  ProjectDocuments |o--o{ ProjectRequirements : "traces to"
  Projects ||--o{ ScheduleBaselines : freezes
  Projects ||--o{ ProjectBudgets : budgets
  ProjectBudgets |o--o{ ProjectCosts : "spent against"
  Projects ||--o{ ProjectCosts : incurs
  Projects ||--o{ ProjectRisks : risks
  Projects ||--o{ ProjectIssues : issues
  Projects ||--o{ ChangeRequests : changes
  ChangeRequests |o--o{ ProjectDecisions : "decided by"
  Projects ||--o{ ProjectDecisions : decisions
  Projects ||--o{ ProjectStatusReports : reports
  Projects ||--o{ ProjectLessonsLearned : lessons
  Projects ||--o| ProjectClosures : "closed by"

  ProjectTasks { uuid Id PK uuid ProjectId FK uuid ParentId FK varchar WbsCode date PlannedStart date PlannedEnd date BaselineStart date BaselineEnd date ActualStart date ActualEnd decimal ProgressPct }
  TaskDependencies { uuid Id PK uuid PredecessorId FK uuid SuccessorId FK varchar Type int LagDays }
  ProjectBudgets { uuid Id PK varchar CostCategory decimal EstimateAmount decimal BudgetAmount decimal ForecastAmount }
  ProjectCosts { uuid Id PK uuid BudgetId FK decimal Amount date CostDate }
  ProjectRisks { uuid Id PK int Probability int Impact int Score varchar Level uuid OwnerId FK }
```

Unique: `ProjectTasks(ProjectId, WbsCode)`, `TaskDependencies(PredecessorId, SuccessorId)`,
`ProjectRisks/ProjectIssues/ChangeRequests/ProjectDecisions/ProjectRequirements(ProjectId, Code)`,
`ScheduleBaselines(ProjectId, VersionNo)`, `ProjectClosures(ProjectId)`.

## Notifications, configuration & audit

```mermaid
erDiagram
  NotificationTemplates ||--o{ ReminderRules : "rendered by"
  ReminderRules }o--o| DocumentCategories : "scoped to"
  ReminderRules }o--o| Projects : "scoped to"
  ReminderRules }o--o| WorkflowDefinitions : "scoped to"
  ReminderRules }o--o| Roles : "scoped to"
  Users |o--o{ NotificationLogs : receives
  Users ||--o{ UserNotifications : "in-app"
  Users |o--o{ AuditLogs : performs

  ReminderRules { uuid Id PK varchar TriggerType int OffsetDays int RepeatEveryDays varchar RecipientType varchar Channels }
  NotificationTemplates { uuid Id PK varchar Code varchar Channel varchar EventType varchar Subject }
  NotificationLogs { uuid Id PK varchar DedupKey UK varchar Channel varchar RecipientAddress varchar Status int RetryCount varchar ErrorMessage timestamptz SentAt }
  SystemConfigurations { uuid Id PK varchar Group varchar Key UK varchar Value boolean IsSecret }
  AuditLogs { uuid Id PK uuid UserId FK varchar Action varchar EntityType varchar EntityId varchar BeforeJson varchar AfterJson }
```

## Mapping to the required entity list

| # | Required | Table | # | Required | Table |
|---|---|---|---|---|---|
| 1 | Users | Users | 17 | ProjectTasks | ProjectTasks |
| 2 | Roles | Roles | 18 | ProjectMilestones | ProjectMilestones |
| 3 | Permissions | Permissions (+ RolePermissions, UserRoles) | 19 | ProjectBudgets | ProjectBudgets |
| 4 | Departments | Departments | 20 | ProjectCosts | ProjectCosts |
| 5 | Projects | Projects | 21 | ProjectRisks | ProjectRisks |
| 6 | ProjectMembers | ProjectMembers | 22 | ProjectIssues | ProjectIssues |
| 7 | ProjectStages | ProjectStages (+ LifecycleStages master) | 23 | ChangeRequests | ChangeRequests |
| 8 | DocumentCategories | DocumentCategories | 24 | ProjectDecisions | ProjectDecisions |
| 9 | ProjectDocuments | ProjectDocuments | 25 | ProjectLessonsLearned | ProjectLessonsLearned |
| 10 | DocumentVersions | DocumentVersions | 26 | ProjectClosures | ProjectClosures |
| 11 | DocumentApprovals | DocumentApprovals | 27 | ReminderRules | ReminderRules |
| 12 | WorkflowDefinitions | WorkflowDefinitions | 28 | NotificationTemplates | NotificationTemplates |
| 13 | WorkflowStages | WorkflowStages | 29 | NotificationLogs | NotificationLogs |
| 14 | WorkflowApprovers | WorkflowApprovers | 30 | SystemConfigurations | SystemConfigurations |
| 15 | WorkflowInstances | WorkflowInstances | 31 | AuditLogs | AuditLogs |
| 16 | WorkflowTasks | WorkflowTasks | | | |

Added to cover the specification: UserRoles, RolePermissions, Sessions,
LoginHistory, ProjectCategories, ProjectTemplates, ProjectTemplateDocuments,
LifecycleStages, DocumentTemplates, ProjectStakeholders (stakeholder map),
TaskDependencies (network diagram), ProjectRequirements (RTM), ScheduleBaselines,
ProjectStatusReports, UserNotifications (notification center).
