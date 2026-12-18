/**
 * Seeds configuration data required to run PDMS: permissions, default roles,
 * lifecycle stages, document categories, a default project template, reminder
 * rules, notification templates, a default document approval workflow,
 * system parameters and the first administrator.
 *
 * Idempotent: safe to run again; existing rows are matched by their codes and
 * left as administrators changed them (only missing rows are created).
 *
 *   npm run db:seed
 */
import { PrismaClient } from "@prisma/client";
import { ALL_PERMISSIONS, DEFAULT_ROLES, expandPermissionPatterns, SYSTEM_ADMIN_ROLE } from "../src/server/rbac/permissions";
import { hashPassword } from "../src/server/auth/password";

const prisma = new PrismaClient();

const STAGES = [
  { code: "INITIATION", name: "Initiation", sequence: 1, color: "#2563eb" },
  { code: "SCOPE", name: "Scope", sequence: 2, color: "#7c3aed" },
  { code: "SCHEDULE", name: "Schedule", sequence: 3, color: "#0891b2" },
  { code: "COST", name: "Cost", sequence: 4, color: "#059669" },
  { code: "RISK", name: "Risk", sequence: 5, color: "#dc2626" },
  { code: "TRACKING", name: "Tracking", sequence: 6, color: "#d97706" },
  { code: "CLOSURE", name: "Closure", sequence: 7, color: "#475569" },
] as const;

const CATEGORIES: Record<(typeof STAGES)[number]["code"], [code: string, name: string, prefix: string][]> = {
  INITIATION: [
    ["PROJECT_BRIEF", "Project Brief", "PBR"],
    ["BUSINESS_CASE", "Business Case", "BCS"],
    ["PROJECT_CHARTER", "Project Charter", "PCH"],
    ["STAKEHOLDER_MAP", "Stakeholder Map", "STK"],
  ],
  SCOPE: [
    ["SCOPE_STATEMENT", "Scope Statement", "SCS"],
    ["WBS", "Work Breakdown Structure (WBS)", "WBS"],
    ["WBS_DICTIONARY", "WBS Dictionary", "WBD"],
    ["RTM", "Requirements Traceability Matrix", "RTM"],
  ],
  SCHEDULE: [
    ["GANTT_CHART", "Gantt Chart", "GNT"],
    ["MILESTONE_LIST", "Milestone List", "MSL"],
    ["NETWORK_DIAGRAM", "Network Diagram", "NWD"],
    ["SCHEDULE_BASELINE", "Schedule Baseline", "SBL"],
  ],
  COST: [
    ["COST_ESTIMATE", "Cost Estimate", "CES"],
    ["BUDGET", "Budget", "BDG"],
    ["FORECAST", "Forecast", "FCS"],
    ["COST_REPORT", "Cost Report", "CRP"],
  ],
  RISK: [
    ["RISK_PLAN", "Risk Plan", "RPL"],
    ["RISK_LOG", "Risk Log", "RLG"],
    ["RISK_MATRIX", "Risk Matrix", "RMX"],
    ["RISK_REPORT", "Risk Report", "RRP"],
  ],
  TRACKING: [
    ["STATUS_REPORT", "Status Report", "STR"],
    ["ISSUE_LOG", "Issue Log", "ISL"],
    ["CHANGE_LOG", "Change Log", "CHL"],
    ["DECISION_LOG", "Decision Log", "DCL"],
  ],
  CLOSURE: [
    ["SIGN_OFF", "Sign-off", "SGN"],
    ["HANDOVER_PACK", "Handover Pack", "HOP"],
    ["LESSONS_LEARNED", "Lessons Learned Log", "LLL"],
    ["CLOSURE_REPORT", "Closure Report", "CLR"],
  ],
};

const DEPARTMENTS = [
  ["PMO", "Project Management Office"],
  ["IT", "Information Technology"],
  ["FIN", "Finance"],
  ["OPS", "Operations"],
  ["BOD", "Board of Directors"],
] as const;

const SYSTEM_CONFIG = [
  ["SECURITY", "SECURITY.LOGIN_MAX_ATTEMPTS", "5", "Failed logins before the account is locked"],
  ["SECURITY", "SECURITY.LOGIN_LOCK_MINUTES", "15", "Lock duration after too many failed logins"],
  ["STORAGE", "STORAGE.MAX_UPLOAD_MB", "50", "Global upper limit for a single upload"],
  ["JOBS", "JOBS.REMINDER_SCAN_MINUTES", "15", "Minutes between reminder scans"],
  ["JOBS", "JOBS.DELIVERY_POLL_SECONDS", "10", "Seconds between checks of the delivery queue"],
  ["EMAIL", "EMAIL.SMTP_PORT", "587", "SMTP port (Microsoft 365: 587)"],
  ["EMAIL", "EMAIL.SMTP_SECURITY", "STARTTLS", "STARTTLS, SSL or NONE"],
  ["EMAIL", "EMAIL.FROM_NAME", "PDMS", "Sender display name"],
  ["GENERAL", "GENERAL.NOTIFICATION_MAX_RETRIES", "5", "Delivery attempts before a notification is marked FAILED"],
  ["GENERAL", "GENERAL.TIMEZONE", "Asia/Jakarta", "Time zone for due dates and reminder days"],
  ["EMAIL", "EMAIL.ENABLED", "false", "Send email notifications"],
  ["TELEGRAM", "TELEGRAM.ENABLED", "false", "Send Telegram notifications"],
  ["WORKFLOW", "WORKFLOW.ALLOW_SELF_APPROVAL", "false", "Let a submitter approve their own submission (when false, a level whose only approver is the submitter is skipped)"],
] as const;

/*
 * Notification templates, one row per channel. Placeholders: see
 * src/server/modules/notifications/render.ts. subject.* works for every
 * record type (documents, change requests, budget lines, stage gates,
 * closure); document.* is kept as an alias for older templates.
 */
const TEMPLATES: { code: string; eventType: string; subject: string; text: string }[] = [
  {
    code: "DOCUMENT_DUE_SOON",
    eventType: "DOCUMENT_DUE_SOON",
    subject: "[PDMS] {{subject.title}} is due in {{daysLeft}} day(s)",
    text: "Reminder: {{subject.title}} ({{subject.number}}) for project {{project.name}} is due on {{dueDate}}.\n{{link}}",
  },
  {
    code: "DOCUMENT_DUE_TODAY",
    eventType: "DOCUMENT_DUE_SOON",
    subject: "[PDMS] {{subject.title}} is due today",
    text: "{{subject.title}} ({{subject.number}}) for project {{project.name}} is due today.\n{{link}}",
  },
  {
    code: "DOCUMENT_OVERDUE",
    eventType: "DOCUMENT_OVERDUE",
    subject: "[PDMS] Overdue: {{subject.title}} ({{daysOverdue}} day(s))",
    text: "{{subject.title}} ({{subject.number}}) for project {{project.name}} was due on {{dueDate}} and is {{daysOverdue}} day(s) overdue.\n{{link}}",
  },
  {
    code: "APPROVAL_REQUESTED",
    eventType: "APPROVAL_REQUESTED",
    subject: "[PDMS] Approval needed: {{subject.title}}",
    text: "{{submitter.name}} submitted {{subject.type}} \"{{subject.title}}\" for project {{project.name}}. Your approval is needed at level {{level}} ({{levelName}}), due {{dueDate}}.\n{{link}}",
  },
  {
    code: "APPROVAL_DUE_SOON",
    eventType: "APPROVAL_DUE_SOON",
    subject: "[PDMS] Approval due {{dueDate}}: {{subject.title}}",
    text: "Your approval of {{subject.type}} \"{{subject.title}}\" (project {{project.name}}, level {{levelName}}) is due on {{dueDate}}.\n{{link}}",
  },
  {
    code: "APPROVAL_OVERDUE",
    eventType: "APPROVAL_OVERDUE",
    subject: "[PDMS] Approval overdue: {{subject.title}}",
    text: "Your approval of {{subject.type}} \"{{subject.title}}\" (project {{project.name}}, level {{levelName}}) was due on {{dueDate}} and is {{daysOverdue}} day(s) overdue.\n{{link}}",
  },
  {
    code: "APPROVED",
    eventType: "APPROVED",
    subject: "[PDMS] Approved: {{subject.title}}",
    text: "{{subject.type}} \"{{subject.title}}\" for project {{project.name}} has been approved. Final decision by {{actor.name}}.\n{{link}}",
  },
  {
    code: "REJECTED",
    eventType: "REJECTED",
    subject: "[PDMS] Rejected: {{subject.title}}",
    text: "{{subject.type}} \"{{subject.title}}\" for project {{project.name}} was rejected by {{actor.name}}: {{comment}}\n{{link}}",
  },
  {
    code: "REVISION_REQUESTED",
    eventType: "REVISION_REQUESTED",
    subject: "[PDMS] Revision requested: {{subject.title}}",
    text: "{{actor.name}} asked for a revision of {{subject.type}} \"{{subject.title}}\" (project {{project.name}}): {{comment}}\n{{link}}",
  },
  {
    code: "WITHDRAWN",
    eventType: "WITHDRAWN",
    subject: "[PDMS] Withdrawn: {{subject.title}}",
    text: "{{submitter.name}} withdrew {{subject.type}} \"{{subject.title}}\" (project {{project.name}}). Your approval is no longer needed.\n{{link}}",
  },
  {
    code: "ESCALATION",
    eventType: "ESCALATION",
    subject: "[PDMS] Escalation: {{subject.title}}",
    text: "Escalation: {{subject.type}} \"{{subject.title}}\" for project {{project.name}} needs attention. {{reason}}\n{{link}}",
  },
];

/** Phase 1–3 default texts; rows still holding them (never edited) are updated to the texts above. */
const OLD_DEFAULT_TEXTS = new Set([
  "Reminder: {{document.name}} ({{document.number}}) for project {{project.name}} is due on {{dueDate}}.\n{{link}}",
  "{{document.name}} ({{document.number}}) for project {{project.name}} is due today.\n{{link}}",
  "{{document.name}} ({{document.number}}) for project {{project.name}} was due on {{dueDate}} and is {{daysOverdue}} day(s) overdue.\n{{link}}",
  "{{submitter.name}} submitted {{document.name}} for project {{project.name}}. Your approval is needed (level {{level}}).\n{{link}}",
  "{{document.name}} for project {{project.name}} has been approved.\n{{link}}",
  "{{document.name}} for project {{project.name}} was rejected by {{actor.name}}: {{comment}}\n{{link}}",
  "{{actor.name}} requested a revision of {{document.name}}: {{comment}}\n{{link}}",
  "Escalation: {{document.name}} for project {{project.name}} needs attention. {{reason}}\n{{link}}",
]);
const RENAMED_TEMPLATES: [string, string][] = [
  ["DOCUMENT_APPROVED", "APPROVED"],
  ["DOCUMENT_REJECTED", "REJECTED"],
];

const htmlOf = (text: string) =>
  `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a">${text
    .replace(/\n\{\{link\}\}/, '<p><a href="{{link}}" style="color:#2563eb">Open in PDMS</a></p>')
    .replace(/\n/g, "<br>")}</div>`;

async function main() {
  // 1. Permissions
  for (const p of ALL_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: p.code },
      update: {},
      create: { code: p.code, module: p.module, action: p.action, description: `${p.action} ${p.module}` },
    });
  }
  const permIdByCode = new Map((await prisma.permission.findMany()).map((p) => [p.code, p.id]));

  // 2. Roles with default grants (only for roles created now)
  for (const r of DEFAULT_ROLES) {
    const existing = await prisma.role.findUnique({ where: { code: r.code } });
    if (existing) continue;
    const role = await prisma.role.create({
      data: { code: r.code, name: r.name, description: r.description, isSystem: true },
    });
    const codes = expandPermissionPatterns(r.grants);
    await prisma.rolePermission.createMany({
      data: codes.map((c) => ({ roleId: role.id, permissionId: permIdByCode.get(c)! })),
    });
  }
  // The administrator role always holds every permission, including ones added later.
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: SYSTEM_ADMIN_ROLE } });
  const adminHas = new Set(
    (await prisma.rolePermission.findMany({ where: { roleId: adminRole.id }, select: { permissionId: true } })).map((x) => x.permissionId),
  );
  const missingForAdmin = [...permIdByCode.values()].filter((id) => !adminHas.has(id));
  if (missingForAdmin.length) {
    await prisma.rolePermission.createMany({ data: missingForAdmin.map((permissionId) => ({ roleId: adminRole.id, permissionId })) });
  }

  // 3. Departments
  for (const [code, name] of DEPARTMENTS) {
    await prisma.department.upsert({ where: { code }, update: {}, create: { code, name } });
  }

  // 4. Lifecycle stages and document categories
  for (const s of STAGES) {
    const stage = await prisma.lifecycleStage.upsert({
      where: { code: s.code },
      update: {},
      create: { code: s.code, name: s.name, sequence: s.sequence, color: s.color },
    });
    let seq = 1;
    for (const [code, name, prefix] of CATEGORIES[s.code]) {
      await prisma.documentCategory.upsert({
        where: { code },
        update: {},
        create: { code, name, numberPrefix: prefix, lifecycleStageId: stage.id, sequence: seq++, isRequired: true },
      });
    }
  }

  // 5. Project category and a standard template requiring all 28 documents
  const category = await prisma.projectCategory.upsert({
    where: { code: "IT" },
    update: {},
    create: { code: "IT", name: "IT / Digital Project" },
  });
  const template = await prisma.projectTemplate.upsert({
    where: { code: "STANDARD" },
    update: {},
    create: {
      code: "STANDARD",
      name: "Standard project (7 stages, 28 documents)",
      categoryId: category.id,
      description: "Requires every lifecycle document.",
    },
  });
  const allCategories = await prisma.documentCategory.findMany({ include: { lifecycleStage: true } });
  for (const c of allCategories) {
    await prisma.projectTemplateDocument.upsert({
      where: { templateId_documentCategoryId: { templateId: template.id, documentCategoryId: c.id } },
      update: {},
      create: { templateId: template.id, documentCategoryId: c.id, isRequired: true, dueOffsetDays: 7 + c.sequence * 3 },
    });
  }

  // 6. Notification templates (email + telegram + in-app per event)
  for (const [from, to] of RENAMED_TEMPLATES) {
    if (!(await prisma.notificationTemplate.count({ where: { code: to } }))) {
      await prisma.notificationTemplate.updateMany({ where: { code: from }, data: { code: to } });
    }
  }
  for (const t of TEMPLATES) {
    // Refresh rows that still hold an old default text; edited rows are left alone.
    for (const row of await prisma.notificationTemplate.findMany({ where: { code: t.code } })) {
      if (!OLD_DEFAULT_TEXTS.has(row.bodyText)) continue;
      await prisma.notificationTemplate.update({
        where: { id: row.id },
        data: {
          bodyText: t.text,
          subject: row.channel === "TELEGRAM" ? null : t.subject,
          bodyHtml: row.channel === "EMAIL" ? htmlOf(t.text) : null,
          eventType: t.eventType,
        },
      });
    }
    for (const channel of ["EMAIL", "TELEGRAM", "IN_APP"] as const) {
      await prisma.notificationTemplate.upsert({
        where: { code_channel: { code: t.code, channel } },
        update: {},
        create: {
          code: t.code,
          channel,
          eventType: t.eventType,
          subject: channel === "TELEGRAM" ? null : t.subject,
          bodyHtml: channel === "EMAIL" ? htmlOf(t.text) : null,
          bodyText: t.text,
        },
      });
    }
  }
  const tpl = async (code: string) =>
    (await prisma.notificationTemplate.findFirstOrThrow({ where: { code, channel: "EMAIL" } })).id;

  // 7. Default reminder rules (spec §7): 7/3/1 days before, on due date,
  //    daily after overdue, escalation to manager (3 days) and sponsor (7 days).
  if ((await prisma.reminderRule.count()) === 0) {
    const dueSoon = await tpl("DOCUMENT_DUE_SOON");
    await prisma.reminderRule.createMany({
      data: [
        { name: "7 days before due", triggerType: "BEFORE_DUE", offsetDays: 7, recipientType: "OWNER", notificationTemplateId: dueSoon },
        { name: "3 days before due", triggerType: "BEFORE_DUE", offsetDays: 3, recipientType: "OWNER", notificationTemplateId: dueSoon },
        { name: "1 day before due", triggerType: "BEFORE_DUE", offsetDays: 1, recipientType: "OWNER", notificationTemplateId: dueSoon },
        { name: "On due date", triggerType: "ON_DUE", offsetDays: 0, recipientType: "OWNER", notificationTemplateId: await tpl("DOCUMENT_DUE_TODAY") },
        {
          name: "Daily while overdue",
          triggerType: "AFTER_DUE",
          offsetDays: 1,
          repeatEveryDays: 1,
          recipientType: "OWNER",
          notificationTemplateId: await tpl("DOCUMENT_OVERDUE"),
        },
        { name: "Escalate to manager after 3 days overdue", triggerType: "ESCALATION", offsetDays: 3, recipientType: "OWNER_MANAGER", notificationTemplateId: await tpl("ESCALATION") },
        { name: "Escalate to sponsor after 7 days overdue", triggerType: "ESCALATION", offsetDays: 7, recipientType: "PROJECT_SPONSOR", notificationTemplateId: await tpl("ESCALATION") },
      ],
    });
  }

  // 7b. Approval SLA reminders (phase 4): on the due day, daily once
  //     overdue, and the approver's manager after 3 days overdue.
  if (!(await prisma.reminderRule.count({ where: { appliesTo: "APPROVAL_TASK" } }))) {
    await prisma.reminderRule.createMany({
      data: [
        { name: "Approval due today", appliesTo: "APPROVAL_TASK", triggerType: "ON_DUE", offsetDays: 0, recipientType: "ASSIGNEE", notificationTemplateId: await tpl("APPROVAL_DUE_SOON") },
        {
          name: "Approval overdue, daily",
          appliesTo: "APPROVAL_TASK",
          triggerType: "AFTER_DUE",
          offsetDays: 1,
          repeatEveryDays: 1,
          recipientType: "ASSIGNEE",
          notificationTemplateId: await tpl("APPROVAL_OVERDUE"),
        },
        { name: "Escalate to the approver's manager after 3 days overdue", appliesTo: "APPROVAL_TASK", triggerType: "ESCALATION", offsetDays: 3, recipientType: "ASSIGNEE_MANAGER", notificationTemplateId: await tpl("ESCALATION") },
      ],
    });
  }
  await prisma.systemConfiguration.deleteMany({ where: { key: "GENERAL.REMINDER_SCAN_CRON" } });

  // 8. Default document approval workflow: PM → IT Manager → Finance Manager → Director
  if (!(await prisma.workflowDefinition.findFirst({ where: { code: "DOC_DEFAULT" } }))) {
    const dept = async (code: string) => (await prisma.department.findUniqueOrThrow({ where: { code } })).id;
    const director = await prisma.role.findUniqueOrThrow({ where: { code: "EXECUTIVE" } });
    const wf = await prisma.workflowDefinition.create({
      data: {
        code: "DOC_DEFAULT",
        version: 1,
        name: "Default document approval",
        category: "DOCUMENT",
        description: "Project Manager → IT Manager → Finance Manager → Director. Finance level only for documents of the COST stage or projects ≥ IDR 500,000,000.",
        status: "ACTIVE",
        activatedAt: new Date(),
        onReject: "RETURN_TO_SUBMITTER",
        onRevision: "RETURN_TO_SUBMITTER",
      },
    });
    const levels = [
      { sequence: 1, name: "Project Manager review", approvers: [{ approverType: "PROJECT_MANAGER" }], condition: null },
      { sequence: 2, name: "IT Manager", approvers: [{ approverType: "DEPARTMENT_MANAGER", departmentId: await dept("IT") }], condition: null },
      {
        sequence: 3,
        name: "Finance Manager",
        approvers: [{ approverType: "DEPARTMENT_MANAGER", departmentId: await dept("FIN") }],
        condition: {
          any: [
            { field: "stage.code", op: "eq", value: "COST" },
            { field: "project.budgetAmount", op: "gte", value: 500000000 },
          ],
        },
      },
      { sequence: 4, name: "Director (final)", approvers: [{ approverType: "ROLE", roleId: director.id }], condition: null, isFinal: true, mode: "ANY" },
    ];
    for (const l of levels) {
      await prisma.workflowStage.create({
        data: {
          workflowDefinitionId: wf.id,
          sequence: l.sequence,
          name: l.name,
          approvalMode: "mode" in l ? l.mode : "ALL",
          conditionJson: l.condition ?? undefined, // JSONB; omitted = NULL (no condition)
          slaHours: 48,
          escalationAfterHours: 72,
          escalateToType: "APPROVER_MANAGER",
          isFinal: "isFinal" in l ? l.isFinal : false,
          approvers: { create: l.approvers },
        },
      });
    }
  }

  // 8b. Workflow templates for the other categories, as DRAFTS: until an
  // administrator activates one, those records keep their manual decision.
  const sponsorRole = await prisma.role.findUniqueOrThrow({ where: { code: "EXECUTIVE" } });
  const drafts = [
    { code: "CR_DEFAULT", name: "Change request approval", category: "CHANGE_REQUEST", levels: [["Project Manager", [{ approverType: "PROJECT_MANAGER" }]], ["Project Sponsor", [{ approverType: "PROJECT_SPONSOR" }]]] },
    { code: "BUDGET_DEFAULT", name: "Budget line approval", category: "BUDGET", levels: [["Finance Manager", [{ approverType: "DEPARTMENT_MANAGER", departmentId: (await prisma.department.findUniqueOrThrow({ where: { code: "FIN" } })).id }]]] },
    { code: "STAGE_GATE_DEFAULT", name: "Stage gate review", category: "STAGE_GATE", levels: [["Project Manager", [{ approverType: "PROJECT_MANAGER" }]], ["Project Sponsor", [{ approverType: "PROJECT_SPONSOR" }]]] },
    { code: "CLOSURE_DEFAULT", name: "Project closure approval", category: "CLOSURE", levels: [["Project Sponsor", [{ approverType: "PROJECT_SPONSOR" }]], ["Executive (final)", [{ approverType: "ROLE", roleId: sponsorRole.id }]]] },
  ] as const;
  for (const w of drafts) {
    if (await prisma.workflowDefinition.findFirst({ where: { code: w.code } })) continue;
    const def = await prisma.workflowDefinition.create({
      data: { code: w.code, version: 1, name: w.name, category: w.category, status: "DRAFT", onReject: "RETURN_TO_SUBMITTER", description: "Template; activate it in Workflow designer." },
    });
    for (const [i, [name, approvers]] of w.levels.entries()) {
      await prisma.workflowStage.create({
        data: {
          workflowDefinitionId: def.id,
          sequence: i + 1,
          name,
          approvalMode: name.startsWith("Executive") ? "ANY" : "ALL",
          slaHours: 48,
          isFinal: i === w.levels.length - 1,
          approvers: { create: approvers.map((a) => ({ ...a })) },
        },
      });
    }
  }

  // 9. System parameters
  for (const [group, key, value, description] of SYSTEM_CONFIG) {
    await prisma.systemConfiguration.upsert({ where: { key }, update: {}, create: { group, key, value, description } });
  }

  // 10. First administrator
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@pdms.local").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!(await prisma.user.findUnique({ where: { email } }))) {
    if (!password || password.length < 10) {
      throw new Error("Set SEED_ADMIN_PASSWORD (min 10 characters, upper/lower case and a digit) in .env before seeding");
    }
    const admin = await prisma.user.create({
      data: {
        email,
        username: "admin",
        fullName: "System Administrator",
        passwordHash: await hashPassword(password),
        passwordChangedAt: new Date(),
        departmentId: (await prisma.department.findUniqueOrThrow({ where: { code: "PMO" } })).id,
      },
    });
    await prisma.userRole.create({ data: { userId: admin.id, roleId: adminRole.id } });
    console.log(`Created administrator ${email}`);
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
