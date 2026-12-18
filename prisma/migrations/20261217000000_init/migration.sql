-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Departments" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "parentId" UUID,
    "managerId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "username" VARCHAR(80) NOT NULL,
    "passwordHash" VARCHAR(200),
    "fullName" VARCHAR(150) NOT NULL,
    "jobTitle" VARCHAR(150),
    "phone" VARCHAR(40),
    "telegramChatId" VARCHAR(64),
    "externalId" VARCHAR(200),
    "departmentId" UUID,
    "managerId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastLoginAt" TIMESTAMPTZ(3),
    "passwordChangedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Roles" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "module" VARCHAR(40) NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "description" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRoles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "UserRoles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermissions" (
    "id" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "permissionId" UUID NOT NULL,
    "departmentId" UUID,
    "lifecycleStageId" UUID,
    "documentCategoryId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "RolePermissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(500),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginHistory" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "identifier" VARCHAR(200) NOT NULL,
    "success" BOOLEAN NOT NULL,
    "reason" VARCHAR(200),
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectCategories" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectCategories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTemplates" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "categoryId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectTemplates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTemplateDocuments" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "documentCategoryId" UUID NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "dueOffsetDays" INTEGER NOT NULL DEFAULT 14,

    CONSTRAINT "ProjectTemplateDocuments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LifecycleStages" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "sequence" INTEGER NOT NULL,
    "color" VARCHAR(20),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "LifecycleStages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentCategories" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "lifecycleStageId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "numberPrefix" VARCHAR(20),
    "allowedExtensions" VARCHAR(300) NOT NULL DEFAULT '.pdf,.docx,.xlsx,.pptx,.png,.jpg',
    "maxFileSizeMb" INTEGER NOT NULL DEFAULT 25,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DocumentCategories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentTemplates" (
    "id" UUID NOT NULL,
    "documentCategoryId" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "version" VARCHAR(20) NOT NULL DEFAULT '1.0',
    "storageProvider" VARCHAR(20) NOT NULL,
    "storageKey" VARCHAR(500) NOT NULL,
    "mimeType" VARCHAR(150) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DocumentTemplates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemConfigurations" (
    "id" UUID NOT NULL,
    "group" VARCHAR(50) NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    "value" TEXT,
    "isSecret" BOOLEAN NOT NULL DEFAULT false,
    "description" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "SystemConfigurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Projects" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "objectives" TEXT,
    "businessJustification" TEXT,
    "categoryId" UUID,
    "templateId" UUID,
    "departmentId" UUID,
    "sponsorId" UUID,
    "managerId" UUID,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PLANNING',
    "health" VARCHAR(10) NOT NULL DEFAULT 'GREEN',
    "priority" VARCHAR(10) NOT NULL DEFAULT 'MEDIUM',
    "plannedStart" DATE,
    "plannedEnd" DATE,
    "actualStart" DATE,
    "actualEnd" DATE,
    "budgetAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'IDR',
    "completionPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "currentStageCode" VARCHAR(30),
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMembers" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "projectRole" VARCHAR(30) NOT NULL,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "ProjectMembers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStakeholders" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID,
    "name" VARCHAR(150) NOT NULL,
    "organization" VARCHAR(150),
    "roleTitle" VARCHAR(150),
    "influence" INTEGER NOT NULL DEFAULT 3,
    "interest" INTEGER NOT NULL DEFAULT 3,
    "strategy" VARCHAR(30),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectStakeholders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStages" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "lifecycleStageId" UUID NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED',
    "plannedStart" DATE,
    "plannedEnd" DATE,
    "actualStart" DATE,
    "actualEnd" DATE,
    "completionPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "approvedAt" TIMESTAMPTZ(3),
    "remarks" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "ProjectStages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDocuments" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "projectStageId" UUID NOT NULL,
    "documentCategoryId" UUID NOT NULL,
    "documentNumber" VARCHAR(60) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "ownerId" UUID,
    "departmentId" UUID,
    "currentVersionNo" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED',
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "dueDate" DATE,
    "submittedAt" TIMESTAMPTZ(3),
    "approvedAt" TIMESTAMPTZ(3),
    "approvedById" UUID,
    "remarks" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectDocuments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersions" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "originalName" VARCHAR(260) NOT NULL,
    "mimeType" VARCHAR(150) NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "checksumSha256" VARCHAR(64) NOT NULL,
    "storageProvider" VARCHAR(20) NOT NULL,
    "storageKey" VARCHAR(500) NOT NULL,
    "changeNote" VARCHAR(1000),
    "uploadedById" UUID NOT NULL,
    "uploadedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentVersions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentApprovals" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionId" UUID,
    "workflowTaskId" UUID,
    "actorId" UUID NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "levelNo" INTEGER,
    "comment" TEXT,
    "actedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentApprovals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowDefinitions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" VARCHAR(150) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "description" TEXT,
    "lifecycleStageId" UUID,
    "documentCategoryId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "onReject" VARCHAR(30) NOT NULL DEFAULT 'TERMINATE',
    "onRevision" VARCHAR(30) NOT NULL DEFAULT 'RETURN_TO_SUBMITTER',
    "restartFrom" VARCHAR(30) NOT NULL DEFAULT 'FIRST_LEVEL',
    "activatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "WorkflowDefinitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowStages" (
    "id" UUID NOT NULL,
    "workflowDefinitionId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "approvalMode" VARCHAR(20) NOT NULL DEFAULT 'ALL',
    "conditionJson" JSONB,
    "slaHours" INTEGER,
    "escalationAfterHours" INTEGER,
    "escalateToType" VARCHAR(30),
    "escalateToRoleId" UUID,
    "escalateToUserId" UUID,
    "isFinal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "WorkflowStages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowApprovers" (
    "id" UUID NOT NULL,
    "workflowStageId" UUID NOT NULL,
    "approverType" VARCHAR(30) NOT NULL,
    "userId" UUID,
    "roleId" UUID,
    "departmentId" UUID,
    "projectRole" VARCHAR(30),
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WorkflowApprovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowInstances" (
    "id" UUID NOT NULL,
    "workflowDefinitionId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "entityType" VARCHAR(30) NOT NULL,
    "entityId" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'IN_PROGRESS',
    "currentSequence" INTEGER NOT NULL DEFAULT 1,
    "startedById" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WorkflowInstances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowTasks" (
    "id" UUID NOT NULL,
    "instanceId" UUID NOT NULL,
    "workflowStageId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "assigneeId" UUID NOT NULL,
    "delegatedFromId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "dueAt" TIMESTAMPTZ(3),
    "actedAt" TIMESTAMPTZ(3),
    "comment" TEXT,
    "escalationLevel" INTEGER NOT NULL DEFAULT 0,
    "escalatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WorkflowTasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTasks" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "parentId" UUID,
    "wbsCode" VARCHAR(40) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "deliverable" TEXT,
    "acceptanceCriteria" TEXT,
    "ownerId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED',
    "plannedStart" DATE,
    "plannedEnd" DATE,
    "baselineStart" DATE,
    "baselineEnd" DATE,
    "actualStart" DATE,
    "actualEnd" DATE,
    "progressPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "weight" DECIMAL(9,2) NOT NULL DEFAULT 1,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectTasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskDependencies" (
    "id" UUID NOT NULL,
    "predecessorId" UUID NOT NULL,
    "successorId" UUID NOT NULL,
    "type" VARCHAR(2) NOT NULL DEFAULT 'FS',
    "lagDays" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "TaskDependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMilestones" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "projectStageId" UUID,
    "name" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "ownerId" UUID,
    "plannedDate" DATE NOT NULL,
    "baselineDate" DATE,
    "actualDate" DATE,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectMilestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRequirements" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "source" VARCHAR(150),
    "priority" VARCHAR(10) NOT NULL DEFAULT 'MEDIUM',
    "acceptanceCriteria" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PROPOSED',
    "ownerId" UUID,
    "taskId" UUID,
    "documentId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectRequirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBaselines" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "snapshotJson" JSONB NOT NULL,
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "ScheduleBaselines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectBudgets" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "costCategory" VARCHAR(40) NOT NULL,
    "lineItem" VARCHAR(250) NOT NULL,
    "fiscalYear" INTEGER,
    "estimateAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "budgetAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "forecastAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectBudgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectCosts" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "budgetId" UUID,
    "description" VARCHAR(500) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "costDate" DATE NOT NULL,
    "vendor" VARCHAR(200),
    "invoiceNo" VARCHAR(80),
    "status" VARCHAR(20) NOT NULL DEFAULT 'RECORDED',
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectCosts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRisks" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(40) NOT NULL,
    "probability" INTEGER NOT NULL,
    "impact" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "level" VARCHAR(10) NOT NULL,
    "mitigationPlan" TEXT,
    "contingencyPlan" TEXT,
    "ownerId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "identifiedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewDate" DATE,
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectRisks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectIssues" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "severity" VARCHAR(10) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "ownerId" UUID,
    "raisedById" UUID NOT NULL,
    "dueDate" DATE,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMPTZ(3),
    "escalationLevel" INTEGER NOT NULL DEFAULT 0,
    "escalatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectIssues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequests" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "reason" TEXT,
    "impactScope" TEXT,
    "impactScheduleDays" INTEGER NOT NULL DEFAULT 0,
    "impactCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ChangeRequests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDecisions" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "context" TEXT,
    "decision" TEXT NOT NULL,
    "alternatives" TEXT,
    "decidedById" UUID,
    "decisionDate" DATE NOT NULL,
    "changeRequestId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectDecisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStatusReports" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "periodType" VARCHAR(10) NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "health" VARCHAR(10) NOT NULL,
    "progressPct" DECIMAL(5,2) NOT NULL,
    "summary" TEXT,
    "accomplishments" TEXT,
    "nextSteps" TEXT,
    "preparedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectStatusReports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectLessonsLearned" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "whatWentWell" TEXT,
    "whatToImprove" TEXT,
    "recommendation" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProjectLessonsLearned_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectClosures" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "finalReview" TEXT,
    "deliverablesVerified" BOOLEAN NOT NULL DEFAULT false,
    "uatSignedOffAt" TIMESTAMPTZ(3),
    "uatSignedOffById" UUID,
    "handoverNotes" TEXT,
    "closureSummary" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    "approvedAt" TIMESTAMPTZ(3),
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "ProjectClosures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderRules" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "triggerType" VARCHAR(20) NOT NULL,
    "offsetDays" INTEGER NOT NULL DEFAULT 0,
    "repeatEveryDays" INTEGER,
    "maxRepeats" INTEGER,
    "recipientType" VARCHAR(30) NOT NULL,
    "channels" VARCHAR(60) NOT NULL DEFAULT 'EMAIL,TELEGRAM,IN_APP',
    "notificationTemplateId" UUID,
    "documentCategoryId" UUID,
    "projectId" UUID,
    "workflowDefinitionId" UUID,
    "roleId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReminderRules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplates" (
    "id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "eventType" VARCHAR(40) NOT NULL,
    "subject" VARCHAR(300),
    "bodyHtml" TEXT,
    "bodyText" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,

    CONSTRAINT "NotificationTemplates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLogs" (
    "id" UUID NOT NULL,
    "dedupKey" VARCHAR(300) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "eventType" VARCHAR(40) NOT NULL,
    "recipientUserId" UUID,
    "recipientAddress" VARCHAR(300) NOT NULL,
    "cc" VARCHAR(1000),
    "bcc" VARCHAR(1000),
    "subject" VARCHAR(300),
    "message" TEXT NOT NULL,
    "entityType" VARCHAR(30),
    "entityId" UUID,
    "projectId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationLogs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserNotifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "body" TEXT,
    "link" VARCHAR(500),
    "eventType" VARCHAR(40) NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserNotifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLogs" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "action" VARCHAR(40) NOT NULL,
    "entityType" VARCHAR(60) NOT NULL,
    "entityId" VARCHAR(100),
    "projectId" UUID,
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(500),
    "requestId" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLogs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Departments_code_key" ON "Departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Users_email_key" ON "Users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Users_username_key" ON "Users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Users_externalId_key" ON "Users"("externalId");

-- CreateIndex
CREATE INDEX "Users_departmentId_idx" ON "Users"("departmentId");

-- CreateIndex
CREATE INDEX "Users_managerId_idx" ON "Users"("managerId");

-- CreateIndex
CREATE UNIQUE INDEX "Roles_code_key" ON "Roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Permissions_code_key" ON "Permissions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Permissions_module_action_key" ON "Permissions"("module", "action");

-- CreateIndex
CREATE INDEX "UserRoles_roleId_idx" ON "UserRoles"("roleId");

-- CreateIndex
CREATE UNIQUE INDEX "UserRoles_userId_roleId_key" ON "UserRoles"("userId", "roleId");

-- CreateIndex
CREATE INDEX "RolePermissions_roleId_idx" ON "RolePermissions"("roleId");

-- CreateIndex
CREATE INDEX "RolePermissions_permissionId_idx" ON "RolePermissions"("permissionId");

-- CreateIndex
CREATE INDEX "Sessions_userId_idx" ON "Sessions"("userId");

-- CreateIndex
CREATE INDEX "Sessions_expiresAt_idx" ON "Sessions"("expiresAt");

-- CreateIndex
CREATE INDEX "LoginHistory_userId_createdAt_idx" ON "LoginHistory"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "LoginHistory_createdAt_idx" ON "LoginHistory"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectCategories_code_key" ON "ProjectCategories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTemplates_code_key" ON "ProjectTemplates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTemplateDocuments_templateId_documentCategoryId_key" ON "ProjectTemplateDocuments"("templateId", "documentCategoryId");

-- CreateIndex
CREATE UNIQUE INDEX "LifecycleStages_code_key" ON "LifecycleStages"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LifecycleStages_sequence_key" ON "LifecycleStages"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentCategories_code_key" ON "DocumentCategories"("code");

-- CreateIndex
CREATE INDEX "DocumentCategories_lifecycleStageId_idx" ON "DocumentCategories"("lifecycleStageId");

-- CreateIndex
CREATE INDEX "DocumentTemplates_documentCategoryId_idx" ON "DocumentTemplates"("documentCategoryId");

-- CreateIndex
CREATE UNIQUE INDEX "SystemConfigurations_key_key" ON "SystemConfigurations"("key");

-- CreateIndex
CREATE INDEX "SystemConfigurations_group_idx" ON "SystemConfigurations"("group");

-- CreateIndex
CREATE UNIQUE INDEX "Projects_code_key" ON "Projects"("code");

-- CreateIndex
CREATE INDEX "Projects_status_idx" ON "Projects"("status");

-- CreateIndex
CREATE INDEX "Projects_managerId_idx" ON "Projects"("managerId");

-- CreateIndex
CREATE INDEX "Projects_sponsorId_idx" ON "Projects"("sponsorId");

-- CreateIndex
CREATE INDEX "Projects_departmentId_idx" ON "Projects"("departmentId");

-- CreateIndex
CREATE INDEX "Projects_deletedAt_status_idx" ON "Projects"("deletedAt", "status");

-- CreateIndex
CREATE INDEX "ProjectMembers_userId_idx" ON "ProjectMembers"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMembers_projectId_userId_key" ON "ProjectMembers"("projectId", "userId");

-- CreateIndex
CREATE INDEX "ProjectStakeholders_projectId_idx" ON "ProjectStakeholders"("projectId");

-- CreateIndex
CREATE INDEX "ProjectStages_lifecycleStageId_idx" ON "ProjectStages"("lifecycleStageId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStages_projectId_lifecycleStageId_key" ON "ProjectStages"("projectId", "lifecycleStageId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectDocuments_documentNumber_key" ON "ProjectDocuments"("documentNumber");

-- CreateIndex
CREATE INDEX "ProjectDocuments_projectId_status_idx" ON "ProjectDocuments"("projectId", "status");

-- CreateIndex
CREATE INDEX "ProjectDocuments_projectStageId_idx" ON "ProjectDocuments"("projectStageId");

-- CreateIndex
CREATE INDEX "ProjectDocuments_documentCategoryId_idx" ON "ProjectDocuments"("documentCategoryId");

-- CreateIndex
CREATE INDEX "ProjectDocuments_ownerId_idx" ON "ProjectDocuments"("ownerId");

-- CreateIndex
CREATE INDEX "ProjectDocuments_status_dueDate_idx" ON "ProjectDocuments"("status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersions_documentId_versionNo_key" ON "DocumentVersions"("documentId", "versionNo");

-- CreateIndex
CREATE INDEX "DocumentApprovals_documentId_actedAt_idx" ON "DocumentApprovals"("documentId", "actedAt");

-- CreateIndex
CREATE INDEX "WorkflowDefinitions_category_status_idx" ON "WorkflowDefinitions"("category", "status");

-- CreateIndex
CREATE INDEX "WorkflowDefinitions_documentCategoryId_status_idx" ON "WorkflowDefinitions"("documentCategoryId", "status");

-- CreateIndex
CREATE INDEX "WorkflowDefinitions_lifecycleStageId_status_idx" ON "WorkflowDefinitions"("lifecycleStageId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowDefinitions_code_version_key" ON "WorkflowDefinitions"("code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowStages_workflowDefinitionId_sequence_key" ON "WorkflowStages"("workflowDefinitionId", "sequence");

-- CreateIndex
CREATE INDEX "WorkflowApprovers_workflowStageId_idx" ON "WorkflowApprovers"("workflowStageId");

-- CreateIndex
CREATE INDEX "WorkflowInstances_entityType_entityId_idx" ON "WorkflowInstances"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "WorkflowInstances_projectId_status_idx" ON "WorkflowInstances"("projectId", "status");

-- CreateIndex
CREATE INDEX "WorkflowTasks_assigneeId_status_idx" ON "WorkflowTasks"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "WorkflowTasks_instanceId_sequence_idx" ON "WorkflowTasks"("instanceId", "sequence");

-- CreateIndex
CREATE INDEX "WorkflowTasks_status_dueAt_idx" ON "WorkflowTasks"("status", "dueAt");

-- CreateIndex
CREATE INDEX "ProjectTasks_parentId_idx" ON "ProjectTasks"("parentId");

-- CreateIndex
CREATE INDEX "ProjectTasks_ownerId_status_idx" ON "ProjectTasks"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTasks_projectId_wbsCode_key" ON "ProjectTasks"("projectId", "wbsCode");

-- CreateIndex
CREATE INDEX "TaskDependencies_successorId_idx" ON "TaskDependencies"("successorId");

-- CreateIndex
CREATE UNIQUE INDEX "TaskDependencies_predecessorId_successorId_key" ON "TaskDependencies"("predecessorId", "successorId");

-- CreateIndex
CREATE INDEX "ProjectMilestones_projectId_plannedDate_idx" ON "ProjectMilestones"("projectId", "plannedDate");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRequirements_projectId_code_key" ON "ProjectRequirements"("projectId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleBaselines_projectId_versionNo_key" ON "ScheduleBaselines"("projectId", "versionNo");

-- CreateIndex
CREATE INDEX "ProjectBudgets_projectId_idx" ON "ProjectBudgets"("projectId");

-- CreateIndex
CREATE INDEX "ProjectCosts_projectId_costDate_idx" ON "ProjectCosts"("projectId", "costDate");

-- CreateIndex
CREATE INDEX "ProjectCosts_budgetId_idx" ON "ProjectCosts"("budgetId");

-- CreateIndex
CREATE INDEX "ProjectRisks_projectId_level_status_idx" ON "ProjectRisks"("projectId", "level", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRisks_projectId_code_key" ON "ProjectRisks"("projectId", "code");

-- CreateIndex
CREATE INDEX "ProjectIssues_projectId_status_idx" ON "ProjectIssues"("projectId", "status");

-- CreateIndex
CREATE INDEX "ProjectIssues_ownerId_status_idx" ON "ProjectIssues"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectIssues_projectId_code_key" ON "ProjectIssues"("projectId", "code");

-- CreateIndex
CREATE INDEX "ChangeRequests_projectId_status_idx" ON "ChangeRequests"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRequests_projectId_code_key" ON "ChangeRequests"("projectId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectDecisions_projectId_code_key" ON "ProjectDecisions"("projectId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStatusReports_projectId_periodType_periodStart_key" ON "ProjectStatusReports"("projectId", "periodType", "periodStart");

-- CreateIndex
CREATE INDEX "ProjectLessonsLearned_projectId_idx" ON "ProjectLessonsLearned"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectClosures_projectId_key" ON "ProjectClosures"("projectId");

-- CreateIndex
CREATE INDEX "ReminderRules_triggerType_isActive_idx" ON "ReminderRules"("triggerType", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplates_code_channel_key" ON "NotificationTemplates"("code", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationLogs_dedupKey_key" ON "NotificationLogs"("dedupKey");

-- CreateIndex
CREATE INDEX "NotificationLogs_status_nextRetryAt_idx" ON "NotificationLogs"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "NotificationLogs_recipientUserId_createdAt_idx" ON "NotificationLogs"("recipientUserId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationLogs_entityType_entityId_idx" ON "NotificationLogs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "UserNotifications_userId_readAt_idx" ON "UserNotifications"("userId", "readAt");

-- CreateIndex
CREATE INDEX "AuditLogs_entityType_entityId_idx" ON "AuditLogs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLogs_userId_createdAt_idx" ON "AuditLogs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLogs_projectId_createdAt_idx" ON "AuditLogs"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLogs_createdAt_idx" ON "AuditLogs"("createdAt");

-- AddForeignKey
ALTER TABLE "Departments" ADD CONSTRAINT "Departments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Departments" ADD CONSTRAINT "Departments_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Users" ADD CONSTRAINT "Users_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Users" ADD CONSTRAINT "Users_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "UserRoles" ADD CONSTRAINT "UserRoles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "UserRoles" ADD CONSTRAINT "UserRoles_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permissions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_lifecycleStageId_fkey" FOREIGN KEY ("lifecycleStageId") REFERENCES "LifecycleStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_documentCategoryId_fkey" FOREIGN KEY ("documentCategoryId") REFERENCES "DocumentCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Sessions" ADD CONSTRAINT "Sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "LoginHistory" ADD CONSTRAINT "LoginHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectTemplates" ADD CONSTRAINT "ProjectTemplates_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ProjectCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectTemplateDocuments" ADD CONSTRAINT "ProjectTemplateDocuments_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProjectTemplates"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectTemplateDocuments" ADD CONSTRAINT "ProjectTemplateDocuments_documentCategoryId_fkey" FOREIGN KEY ("documentCategoryId") REFERENCES "DocumentCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentCategories" ADD CONSTRAINT "DocumentCategories_lifecycleStageId_fkey" FOREIGN KEY ("lifecycleStageId") REFERENCES "LifecycleStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentTemplates" ADD CONSTRAINT "DocumentTemplates_documentCategoryId_fkey" FOREIGN KEY ("documentCategoryId") REFERENCES "DocumentCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Projects" ADD CONSTRAINT "Projects_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ProjectCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Projects" ADD CONSTRAINT "Projects_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ProjectTemplates"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Projects" ADD CONSTRAINT "Projects_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Projects" ADD CONSTRAINT "Projects_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Projects" ADD CONSTRAINT "Projects_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMembers" ADD CONSTRAINT "ProjectMembers_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMembers" ADD CONSTRAINT "ProjectMembers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectStakeholders" ADD CONSTRAINT "ProjectStakeholders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectStakeholders" ADD CONSTRAINT "ProjectStakeholders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectStages" ADD CONSTRAINT "ProjectStages_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectStages" ADD CONSTRAINT "ProjectStages_lifecycleStageId_fkey" FOREIGN KEY ("lifecycleStageId") REFERENCES "LifecycleStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDocuments" ADD CONSTRAINT "ProjectDocuments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDocuments" ADD CONSTRAINT "ProjectDocuments_projectStageId_fkey" FOREIGN KEY ("projectStageId") REFERENCES "ProjectStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDocuments" ADD CONSTRAINT "ProjectDocuments_documentCategoryId_fkey" FOREIGN KEY ("documentCategoryId") REFERENCES "DocumentCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDocuments" ADD CONSTRAINT "ProjectDocuments_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDocuments" ADD CONSTRAINT "ProjectDocuments_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDocuments" ADD CONSTRAINT "ProjectDocuments_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentVersions" ADD CONSTRAINT "DocumentVersions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ProjectDocuments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentVersions" ADD CONSTRAINT "DocumentVersions_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentApprovals" ADD CONSTRAINT "DocumentApprovals_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ProjectDocuments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentApprovals" ADD CONSTRAINT "DocumentApprovals_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "DocumentVersions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentApprovals" ADD CONSTRAINT "DocumentApprovals_workflowTaskId_fkey" FOREIGN KEY ("workflowTaskId") REFERENCES "WorkflowTasks"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentApprovals" ADD CONSTRAINT "DocumentApprovals_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowDefinitions" ADD CONSTRAINT "WorkflowDefinitions_lifecycleStageId_fkey" FOREIGN KEY ("lifecycleStageId") REFERENCES "LifecycleStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowDefinitions" ADD CONSTRAINT "WorkflowDefinitions_documentCategoryId_fkey" FOREIGN KEY ("documentCategoryId") REFERENCES "DocumentCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowStages" ADD CONSTRAINT "WorkflowStages_workflowDefinitionId_fkey" FOREIGN KEY ("workflowDefinitionId") REFERENCES "WorkflowDefinitions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowStages" ADD CONSTRAINT "WorkflowStages_escalateToRoleId_fkey" FOREIGN KEY ("escalateToRoleId") REFERENCES "Roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowStages" ADD CONSTRAINT "WorkflowStages_escalateToUserId_fkey" FOREIGN KEY ("escalateToUserId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowApprovers" ADD CONSTRAINT "WorkflowApprovers_workflowStageId_fkey" FOREIGN KEY ("workflowStageId") REFERENCES "WorkflowStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowApprovers" ADD CONSTRAINT "WorkflowApprovers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowApprovers" ADD CONSTRAINT "WorkflowApprovers_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowApprovers" ADD CONSTRAINT "WorkflowApprovers_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowInstances" ADD CONSTRAINT "WorkflowInstances_workflowDefinitionId_fkey" FOREIGN KEY ("workflowDefinitionId") REFERENCES "WorkflowDefinitions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowInstances" ADD CONSTRAINT "WorkflowInstances_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowInstances" ADD CONSTRAINT "WorkflowInstances_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowTasks" ADD CONSTRAINT "WorkflowTasks_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "WorkflowInstances"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowTasks" ADD CONSTRAINT "WorkflowTasks_workflowStageId_fkey" FOREIGN KEY ("workflowStageId") REFERENCES "WorkflowStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowTasks" ADD CONSTRAINT "WorkflowTasks_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkflowTasks" ADD CONSTRAINT "WorkflowTasks_delegatedFromId_fkey" FOREIGN KEY ("delegatedFromId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectTasks" ADD CONSTRAINT "ProjectTasks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectTasks" ADD CONSTRAINT "ProjectTasks_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ProjectTasks"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectTasks" ADD CONSTRAINT "ProjectTasks_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskDependencies" ADD CONSTRAINT "TaskDependencies_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "ProjectTasks"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskDependencies" ADD CONSTRAINT "TaskDependencies_successorId_fkey" FOREIGN KEY ("successorId") REFERENCES "ProjectTasks"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMilestones" ADD CONSTRAINT "ProjectMilestones_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMilestones" ADD CONSTRAINT "ProjectMilestones_projectStageId_fkey" FOREIGN KEY ("projectStageId") REFERENCES "ProjectStages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMilestones" ADD CONSTRAINT "ProjectMilestones_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRequirements" ADD CONSTRAINT "ProjectRequirements_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRequirements" ADD CONSTRAINT "ProjectRequirements_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRequirements" ADD CONSTRAINT "ProjectRequirements_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ProjectTasks"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRequirements" ADD CONSTRAINT "ProjectRequirements_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ProjectDocuments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ScheduleBaselines" ADD CONSTRAINT "ScheduleBaselines_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ScheduleBaselines" ADD CONSTRAINT "ScheduleBaselines_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectBudgets" ADD CONSTRAINT "ProjectBudgets_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectBudgets" ADD CONSTRAINT "ProjectBudgets_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectCosts" ADD CONSTRAINT "ProjectCosts_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectCosts" ADD CONSTRAINT "ProjectCosts_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "ProjectBudgets"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectCosts" ADD CONSTRAINT "ProjectCosts_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRisks" ADD CONSTRAINT "ProjectRisks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRisks" ADD CONSTRAINT "ProjectRisks_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectIssues" ADD CONSTRAINT "ProjectIssues_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectIssues" ADD CONSTRAINT "ProjectIssues_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectIssues" ADD CONSTRAINT "ProjectIssues_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ChangeRequests" ADD CONSTRAINT "ChangeRequests_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ChangeRequests" ADD CONSTRAINT "ChangeRequests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ChangeRequests" ADD CONSTRAINT "ChangeRequests_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDecisions" ADD CONSTRAINT "ProjectDecisions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDecisions" ADD CONSTRAINT "ProjectDecisions_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectDecisions" ADD CONSTRAINT "ProjectDecisions_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "ChangeRequests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectStatusReports" ADD CONSTRAINT "ProjectStatusReports_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectStatusReports" ADD CONSTRAINT "ProjectStatusReports_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectLessonsLearned" ADD CONSTRAINT "ProjectLessonsLearned_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectClosures" ADD CONSTRAINT "ProjectClosures_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectClosures" ADD CONSTRAINT "ProjectClosures_uatSignedOffById_fkey" FOREIGN KEY ("uatSignedOffById") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReminderRules" ADD CONSTRAINT "ReminderRules_notificationTemplateId_fkey" FOREIGN KEY ("notificationTemplateId") REFERENCES "NotificationTemplates"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReminderRules" ADD CONSTRAINT "ReminderRules_documentCategoryId_fkey" FOREIGN KEY ("documentCategoryId") REFERENCES "DocumentCategories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReminderRules" ADD CONSTRAINT "ReminderRules_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReminderRules" ADD CONSTRAINT "ReminderRules_workflowDefinitionId_fkey" FOREIGN KEY ("workflowDefinitionId") REFERENCES "WorkflowDefinitions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReminderRules" ADD CONSTRAINT "ReminderRules_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "NotificationLogs" ADD CONSTRAINT "NotificationLogs_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "UserNotifications" ADD CONSTRAINT "UserNotifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AuditLogs" ADD CONSTRAINT "AuditLogs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
