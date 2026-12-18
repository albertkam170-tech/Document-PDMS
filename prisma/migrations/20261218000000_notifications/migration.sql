-- DropIndex
DROP INDEX "ReminderRules_triggerType_isActive_idx";

-- AlterTable
ALTER TABLE "NotificationLogs" ADD COLUMN     "source" VARCHAR(20) NOT NULL DEFAULT 'SYSTEM',
ADD COLUMN     "templateCode" VARCHAR(60);

-- AlterTable
ALTER TABLE "Projects" ADD COLUMN     "telegramChatId" VARCHAR(64);

-- AlterTable
ALTER TABLE "ReminderRules" ADD COLUMN     "appliesTo" VARCHAR(20) NOT NULL DEFAULT 'DOCUMENT';

-- CreateTable
CREATE TABLE "JobRuns" (
    "id" UUID NOT NULL,
    "job" VARCHAR(40) NOT NULL,
    "trigger" VARCHAR(20) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "summary" JSONB,
    "errorMessage" TEXT,
    "host" VARCHAR(120),
    "startedById" UUID,

    CONSTRAINT "JobRuns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobRuns_job_startedAt_idx" ON "JobRuns"("job", "startedAt");

-- CreateIndex
CREATE INDEX "NotificationLogs_createdAt_idx" ON "NotificationLogs"("createdAt");

-- CreateIndex
CREATE INDEX "ReminderRules_appliesTo_triggerType_isActive_idx" ON "ReminderRules"("appliesTo", "triggerType", "isActive");

