import "server-only";
import { prisma, type Db } from "@/server/db/prisma";
import { daysBetween, dayOf, todayIn } from "@/server/domain/dates";
import { getConfigString } from "@/server/modules/config/config.service";
import { adapterFor, ADAPTERS, type Subject } from "@/server/modules/workflows/workflow-adapters";
import type { EntityType } from "@/server/modules/workflows/workflow.schema";
import { CHANNELS, enqueue, type Channel, type Notice } from "./outbox";
import type { TemplateContext } from "./render";
import { telegramSettings } from "./settings";
import { formatDateTime } from "./workflow-events";

/*
 * Reminder scan (spec §7). Runs every JOBS.REMINDER_SCAN_MINUTES; safe to run
 * at any time and as often as wanted, because every message has a dedup key.
 *
 * Rules (ReminderRules) apply to one of two targets:
 *   DOCUMENT       project documents with a due date that are not yet
 *                  submitted, approved or archived, in PLANNING/ACTIVE projects
 *   APPROVAL_TASK  pending approval tasks with an SLA due time
 * and narrow by document category, project, workflow (by code, so every
 * version counts) and, for ROLE recipients, a role.
 *
 * Triggers, with d = days until the due date in GENERAL.TIMEZONE:
 *   BEFORE_DUE  d = offsetDays (offset ≥ 1)
 *   ON_DUE      d = 0
 *   AFTER_DUE   overdue = -d; first at max(offset, 1) days overdue, then every
 *               repeatEveryDays (none = once), at most maxRepeats repeats
 *   ESCALATION  once per due date, as soon as overdue ≥ max(offset, 1)
 * The dedup key holds the target, due date, trigger, offset, occurrence and
 * recipient, not the rule: two rules that would send the same reminder to the
 * same person send it once, and the most specific rule's template wins.
 *
 * Separately, workflow levels with "escalate after N hours" notify their
 * escalation target once per task, N hours after the task opened, and mark
 * the task escalated (escalationLevel 1).
 */

const OPEN_DOC_STATUSES = ["NOT_STARTED", "PENDING", "DRAFT", "REVISION_REQUIRED", "REJECTED", "OVERDUE"];
const LIVE_PROJECTS = ["PLANNING", "ACTIVE"];

type Rule = Awaited<ReturnType<typeof loadRules>>[number];

const loadRules = () =>
  prisma.reminderRule.findMany({
    where: { isActive: true, deletedAt: null },
    include: { notificationTemplate: { select: { code: true } }, workflowDefinition: { select: { code: true } } },
  });

const specificity = (r: Rule) => (r.projectId ? 4 : 0) + (r.documentCategoryId ? 2 : 0) + (r.workflowDefinitionId ? 2 : 0) + (r.roleId ? 1 : 0);

const DEFAULT_TEMPLATE: Record<string, Record<string, string>> = {
  DOCUMENT: { BEFORE_DUE: "DOCUMENT_DUE_SOON", ON_DUE: "DOCUMENT_DUE_TODAY", AFTER_DUE: "DOCUMENT_OVERDUE", ESCALATION: "ESCALATION" },
  APPROVAL_TASK: { BEFORE_DUE: "APPROVAL_DUE_SOON", ON_DUE: "APPROVAL_DUE_SOON", AFTER_DUE: "APPROVAL_OVERDUE", ESCALATION: "ESCALATION" },
};

/** The occurrence this rule fires for today, or null. */
export function fires(rule: Pick<Rule, "triggerType" | "offsetDays" | "repeatEveryDays" | "maxRepeats">, daysLeft: number): string | null {
  const overdue = -daysLeft;
  switch (rule.triggerType) {
    case "BEFORE_DUE":
      return rule.offsetDays >= 1 && daysLeft === rule.offsetDays ? "0" : null;
    case "ON_DUE":
      return daysLeft === 0 ? "0" : null;
    case "AFTER_DUE": {
      const start = Math.max(1, rule.offsetDays);
      if (overdue < start) return null;
      const n = overdue - start;
      if (!rule.repeatEveryDays) return n === 0 ? `d${overdue}` : null;
      if (n % rule.repeatEveryDays !== 0) return null;
      if (rule.maxRepeats != null && n / rule.repeatEveryDays > rule.maxRepeats) return null;
      return `d${overdue}`;
    }
    case "ESCALATION":
      return overdue >= Math.max(1, rule.offsetDays) ? "esc" : null;
    default:
      return null;
  }
}

const channelsOf = (r: Rule): Channel[] => r.channels.split(",").map((c) => c.trim()).filter((c): c is Channel => (CHANNELS as readonly string[]).includes(c));

/** Cached people lookups for one scan. */
function people(db: Db) {
  const managers = new Map<string, string | null>();
  const roleHolders = new Map<string, string[]>();
  return {
    async managerOf(userId: string | null | undefined) {
      if (!userId) return null;
      if (!managers.has(userId)) {
        const u = await db.user.findUnique({ where: { id: userId }, select: { managerId: true, department: { select: { managerId: true } } } });
        const deptManager = u?.department?.managerId && u.department.managerId !== userId ? u.department.managerId : null;
        managers.set(userId, u?.managerId ?? deptManager);
      }
      return managers.get(userId)!;
    },
    /** Holders of the role who take part in the project; all holders when none do. */
    async roleHolders(roleId: string, project: { id: string; managerId: string | null; sponsorId: string | null }) {
      const key = `${roleId}:${project.id}`;
      if (!roleHolders.has(key)) {
        const holders = await db.user.findMany({ where: { isActive: true, deletedAt: null, userRoles: { some: { roleId } } }, select: { id: true } });
        const members = new Set(
          (await db.projectMember.findMany({ where: { projectId: project.id, leftAt: null }, select: { userId: true } })).map((m) => m.userId),
        );
        if (project.managerId) members.add(project.managerId);
        if (project.sponsorId) members.add(project.sponsorId);
        const inProject = holders.filter((h) => members.has(h.id)).map((h) => h.id);
        roleHolders.set(key, inProject.length ? inProject : holders.map((h) => h.id));
      }
      return roleHolders.get(key)!;
    },
  };
}

type Who = {
  owner: string | null;
  assignee: string | null;
  project: { id: string; managerId: string | null; sponsorId: string | null; telegramChatId: string | null };
};

/** Recipients of a rule: user ids, or a group chat for PROJECT_GROUP. */
async function recipients(rule: Rule, who: Who, p: ReturnType<typeof people>, defaultChat: string | null): Promise<{ users: (string | null)[]; chat?: string | null }> {
  switch (rule.recipientType) {
    case "OWNER":
      return { users: [who.owner] };
    case "ASSIGNEE":
      return { users: [who.assignee] };
    case "OWNER_MANAGER":
      return { users: [await p.managerOf(who.owner)] };
    case "ASSIGNEE_MANAGER":
      return { users: [await p.managerOf(who.assignee)] };
    case "PROJECT_MANAGER":
      return { users: [who.project.managerId] };
    case "PROJECT_SPONSOR":
      return { users: [who.project.sponsorId] };
    case "ROLE":
      return { users: rule.roleId ? await p.roleHolders(rule.roleId, who.project) : [] };
    case "PROJECT_GROUP":
      return { users: [], chat: who.project.telegramChatId ?? defaultChat };
    default:
      return { users: [] };
  }
}

export type ScanResult = {
  today: string;
  rules: number;
  documentsChecked: number;
  tasksChecked: number;
  escalated: number;
  created: number;
  queued: number;
  duplicates: number;
};

export async function scanReminders(now = new Date()): Promise<ScanResult> {
  const tz = await getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta");
  const today = todayIn(tz, now);
  const rules = (await loadRules()).sort((a, b) => specificity(b) - specificity(a));
  const defaultChat = (await telegramSettings()).defaultChatId;
  const p = people(prisma);
  const result: ScanResult = { today, rules: rules.length, documentsChecked: 0, tasksChecked: 0, escalated: 0, created: 0, queued: 0, duplicates: 0 };
  const add = (r: { created: number; queued: number; duplicates: number }) => {
    result.created += r.created;
    result.queued += r.queued;
    result.duplicates += r.duplicates;
  };

  // ---- Documents ------------------------------------------------------------
  const docRules = rules.filter((r) => r.appliesTo === "DOCUMENT");
  if (docRules.length) {
    const maxBefore = Math.max(0, ...docRules.filter((r) => r.triggerType === "BEFORE_DUE").map((r) => r.offsetDays));
    const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + maxBefore * 86_400_000);
    const docs = await prisma.projectDocument.findMany({
      where: {
        deletedAt: null,
        dueDate: { not: null, lte: horizon },
        status: { in: OPEN_DOC_STATUSES },
        project: { deletedAt: null, status: { in: LIVE_PROJECTS } },
      },
      select: {
        id: true,
        name: true,
        documentNumber: true,
        status: true,
        dueDate: true,
        ownerId: true,
        documentCategoryId: true,
        owner: { select: { fullName: true } },
        project: { select: { id: true, code: true, name: true, managerId: true, sponsorId: true, telegramChatId: true } },
      },
    });
    result.documentsChecked = docs.length;
    let batch: Notice[] = [];
    for (const d of docs) {
      const due = dayOf(d.dueDate!);
      const daysLeft = daysBetween(today, due);
      const owner = d.ownerId ?? d.project.managerId; // no owner: the PM is responsible
      const who: Who = { owner, assignee: owner, project: d.project };
      const ctx: TemplateContext = {
        project: { code: d.project.code, name: d.project.name },
        subject: { type: "Document", title: d.name, number: d.documentNumber, status: d.status },
        document: { name: d.name, number: d.documentNumber },
        dueDate: due,
        daysLeft: Math.max(0, daysLeft),
        daysOverdue: Math.max(0, -daysLeft),
        reason: daysLeft < 0 ? `It is ${-daysLeft} day(s) overdue${d.owner ? `; owner: ${d.owner.fullName}` : ""}.` : "",
      };
      for (const rule of docRules) {
        if (rule.documentCategoryId && rule.documentCategoryId !== d.documentCategoryId) continue;
        if (rule.projectId && rule.projectId !== d.project.id) continue;
        const occ = fires(rule, daysLeft);
        if (!occ) continue;
        const to = await recipients(rule, who, p, defaultChat);
        const code = rule.notificationTemplate?.code ?? DEFAULT_TEMPLATE.DOCUMENT![rule.triggerType]!;
        const key = (r: string) => `rem:doc:${d.id}:${due}:${rule.triggerType}:${rule.offsetDays}:${occ}:${r}`;
        const common = { templateCode: code, source: (rule.triggerType === "ESCALATION" ? "ESCALATION" : "REMINDER") as Notice["source"], ctx, path: `/documents/${d.id}`, entityType: "ProjectDocument", entityId: d.id, projectId: d.project.id };
        for (const u of new Set(to.users.filter((x): x is string => !!x))) batch.push({ ...common, userId: u, channels: channelsOf(rule), dedupKey: key(u) });
        if (to.chat) batch.push({ ...common, chatId: to.chat, channels: ["TELEGRAM"], dedupKey: key(`chat:${to.chat}`), ctx: { ...ctx, recipient: { name: d.project.name } } });
      }
      if (batch.length >= 200) {
        add(await prisma.$transaction((tx) => enqueue(tx, batch)));
        batch = [];
      }
    }
    if (batch.length) add(await prisma.$transaction((tx) => enqueue(tx, batch)));
  }

  // ---- Approval tasks (SLA) ---------------------------------------------------
  const taskRules = rules.filter((r) => r.appliesTo === "APPROVAL_TASK");
  const subjects = new Map<string, Subject | null>();
  const subjectOf = async (entityType: string, entityId: string) => {
    const k = `${entityType}:${entityId}`;
    if (!subjects.has(k)) subjects.set(k, await adapterFor(entityType).load(prisma, entityId).catch(() => null));
    return subjects.get(k)!;
  };
  const taskInclude = {
    workflowStage: { select: { name: true, escalationAfterHours: true, escalateToType: true, escalateToRoleId: true, escalateToUserId: true } },
    assignee: { select: { fullName: true } },
    instance: {
      select: {
        id: true,
        entityType: true,
        entityId: true,
        startedById: true,
        startedBy: { select: { fullName: true } },
        workflowDefinition: { select: { code: true } },
        project: { select: { id: true, code: true, name: true, managerId: true, sponsorId: true, telegramChatId: true } },
      },
    },
  } as const;
  const taskCtx = (t: { sequence: number; dueAt: Date | null; workflowStage: { name: string }; assignee: { fullName: string }; instance: { entityType: string; startedBy: { fullName: string }; project: { code: string; name: string } } }, s: Subject) => ({
    project: { code: t.instance.project.code, name: t.instance.project.name },
    subject: { type: ADAPTERS[t.instance.entityType as EntityType]?.label ?? t.instance.entityType, title: s.title, number: s.subtitle, status: s.status },
    document: { name: s.title, number: s.subtitle },
    submitter: { name: t.instance.startedBy.fullName },
    actor: { name: t.assignee.fullName },
    level: t.sequence,
    levelName: t.workflowStage.name,
    dueDate: t.dueAt ? formatDateTime(t.dueAt, tz) : "",
  });

  if (taskRules.length) {
    const maxBefore = Math.max(0, ...taskRules.filter((r) => r.triggerType === "BEFORE_DUE").map((r) => r.offsetDays));
    const tasks = await prisma.workflowTask.findMany({
      where: {
        status: "PENDING",
        dueAt: { not: null, lte: new Date(now.getTime() + (maxBefore + 1) * 86_400_000) },
        instance: { status: "IN_PROGRESS", project: { deletedAt: null, status: { notIn: ["ARCHIVED", "CANCELLED", "COMPLETED"] } } },
      },
      include: taskInclude,
    });
    result.tasksChecked = tasks.length;
    const batch: Notice[] = [];
    for (const t of tasks) {
      const s = await subjectOf(t.instance.entityType, t.instance.entityId);
      if (!s) continue;
      const due = todayIn(tz, t.dueAt!);
      const daysLeft = daysBetween(today, due);
      const ctx: TemplateContext = { ...taskCtx(t, s), daysLeft: Math.max(0, daysLeft), daysOverdue: Math.max(0, -daysLeft), reason: daysLeft < 0 ? `The approval by ${t.assignee.fullName} is ${-daysLeft} day(s) overdue.` : "" };
      const who: Who = { owner: t.instance.startedById, assignee: t.assigneeId, project: t.instance.project };
      for (const rule of taskRules) {
        if (rule.workflowDefinition && rule.workflowDefinition.code !== t.instance.workflowDefinition.code) continue;
        if (rule.projectId && rule.projectId !== t.instance.project.id) continue;
        if (rule.documentCategoryId && rule.documentCategoryId !== s.documentCategoryId) continue;
        const occ = fires(rule, daysLeft);
        if (!occ) continue;
        const to = await recipients(rule, who, p, defaultChat);
        const code = rule.notificationTemplate?.code ?? DEFAULT_TEMPLATE.APPROVAL_TASK![rule.triggerType]!;
        const key = (r: string) => `rem:task:${t.id}:${t.assigneeId}:${due}:${rule.triggerType}:${rule.offsetDays}:${occ}:${r}`;
        const common = { templateCode: code, source: (rule.triggerType === "ESCALATION" ? "ESCALATION" : "REMINDER") as Notice["source"], entityType: s.entityType, entityId: s.id, projectId: t.instance.project.id };
        for (const u of new Set(to.users.filter((x): x is string => !!x))) {
          batch.push({ ...common, ctx, userId: u, channels: channelsOf(rule), dedupKey: key(u), path: u === t.assigneeId ? "/approvals" : s.link });
        }
        if (to.chat) batch.push({ ...common, ctx: { ...ctx, recipient: { name: t.instance.project.name } }, chatId: to.chat, channels: ["TELEGRAM"], dedupKey: key(`chat:${to.chat}`), path: s.link });
      }
    }
    if (batch.length) add(await prisma.$transaction((tx) => enqueue(tx, batch)));
  }

  // ---- Workflow level escalation ("escalate after N hours") -------------------
  const candidates = await prisma.workflowTask.findMany({
    where: { status: "PENDING", escalationLevel: 0, workflowStage: { escalationAfterHours: { not: null } }, instance: { status: "IN_PROGRESS" } },
    include: taskInclude,
  });
  for (const t of candidates) {
    const hours = t.workflowStage.escalationAfterHours!;
    if (t.createdAt.getTime() + hours * 3_600_000 > now.getTime()) continue;
    const s = await subjectOf(t.instance.entityType, t.instance.entityId);
    if (!s) continue;
    const stage = t.workflowStage;
    let targets: string[] = [];
    if (stage.escalateToType === "APPROVER_MANAGER") targets = [await p.managerOf(t.assigneeId)].filter((x): x is string => !!x);
    else if (stage.escalateToType === "PROJECT_SPONSOR") targets = t.instance.project.sponsorId ? [t.instance.project.sponsorId] : [];
    else if (stage.escalateToType === "USER") targets = stage.escalateToUserId ? [stage.escalateToUserId] : [];
    else if (stage.escalateToType === "ROLE") targets = stage.escalateToRoleId ? await p.roleHolders(stage.escalateToRoleId, t.instance.project) : [];
    targets = targets.filter((x) => x !== t.assigneeId);
    const ctx: TemplateContext = { ...taskCtx(t, s), reason: `Waiting for ${t.assignee.fullName} at level ${t.sequence} (${stage.name}) for more than ${hours} hour(s).` };
    const r = await prisma.$transaction(async (tx) => {
      // Re-check inside the transaction: another worker may have escalated it already.
      const claimed = await tx.workflowTask.updateMany({ where: { id: t.id, status: "PENDING", escalationLevel: 0 }, data: { escalationLevel: 1, escalatedAt: now } });
      if (!claimed.count) return null;
      await tx.auditLog.create({
        data: {
          action: "UPDATE",
          entityType: "WorkflowTask",
          entityId: t.id,
          projectId: t.instance.project.id,
          afterJson: { escalated: true, escalateToType: stage.escalateToType, notified: targets.length, reason: ctx.reason as string },
          requestId: "scheduler",
        },
      });
      return enqueue(
        tx,
        targets.map((u) => ({
          templateCode: "ESCALATION",
          source: "ESCALATION" as const,
          userId: u,
          channels: CHANNELS,
          dedupKey: `esc:task:${t.id}:${u}`,
          ctx,
          path: s.link,
          entityType: s.entityType,
          entityId: s.id,
          projectId: t.instance.project.id,
        })),
      );
    });
    if (r) {
      result.escalated++;
      add(r);
    }
  }
  return result;
}
