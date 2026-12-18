import "server-only";
import type { Tx } from "@/server/db/prisma";
import { getConfigString } from "@/server/modules/config/config.service";
import { adapterFor, ADAPTERS } from "@/server/modules/workflows/workflow-adapters";
import type { EntityType } from "@/server/modules/workflows/workflow.schema";
import { CHANNELS, enqueue, type Notice } from "./outbox";
import type { TemplateContext } from "./render";

/*
 * Workflow events → notifications. Called at the end of every workflow
 * transaction (submit, decide, delegate, withdraw) with the instance's new
 * state, so it needs no knowledge of what just happened:
 *  - every PENDING task gets APPROVAL_REQUESTED, once per task and assignee
 *    (a delegated task notifies the new assignee; a level reopened by
 *    "return to previous" creates new tasks, so those approvers hear again);
 *  - a finished instance tells the submitter APPROVED / REJECTED /
 *    REVISION_REQUESTED; approvals and rejections also go to the project's
 *    Telegram group if it has one;
 *  - a withdrawn instance tells the approvers whose tasks were cancelled.
 * Nobody is notified about their own action.
 */

export function formatDateTime(d: Date, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

const END_TEMPLATE: Record<string, string> = { APPROVED: "APPROVED", REJECTED: "REJECTED", REVISION: "REVISION_REQUESTED" };

export async function notifyWorkflow(tx: Tx, instanceId: string, actorId: string, comment?: string | null) {
  const i = await tx.workflowInstance.findUniqueOrThrow({
    where: { id: instanceId },
    include: {
      project: { select: { id: true, code: true, name: true, telegramChatId: true } },
      startedBy: { select: { id: true, fullName: true } },
      tasks: { include: { workflowStage: { select: { name: true } } } },
    },
  });
  const subject = await adapterFor(i.entityType).load(tx, i.entityId);
  const actor = await tx.user.findUnique({ where: { id: actorId }, select: { fullName: true } });
  const tz = await getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta");
  const label = ADAPTERS[i.entityType as EntityType]?.label ?? i.entityType;

  const base: TemplateContext = {
    project: { code: i.project.code, name: i.project.name },
    subject: { type: label, title: subject.title, number: subject.subtitle, status: subject.status },
    document: { name: subject.title, number: subject.subtitle },
    submitter: { name: i.startedBy.fullName },
    actor: { name: actor?.fullName ?? "" },
    comment: comment ?? "",
  };
  const common = { source: "WORKFLOW" as const, entityType: i.entityType, entityId: i.entityId, projectId: i.projectId };
  const notices: Notice[] = [];

  if (i.status === "IN_PROGRESS") {
    for (const t of i.tasks.filter((x) => x.status === "PENDING")) {
      notices.push({
        ...common,
        templateCode: "APPROVAL_REQUESTED",
        userId: t.assigneeId,
        channels: CHANNELS,
        dedupKey: `wf:req:${t.id}:${t.assigneeId}`,
        ctx: { ...base, level: t.sequence, levelName: t.workflowStage.name, dueDate: t.dueAt ? formatDateTime(t.dueAt, tz) : "no due date" },
        path: "/approvals",
      });
    }
  } else if (END_TEMPLATE[i.status]) {
    notices.push({
      ...common,
      templateCode: END_TEMPLATE[i.status]!,
      userId: i.startedById,
      channels: CHANNELS,
      dedupKey: `wf:end:${i.id}:${i.status}`,
      ctx: base,
      path: subject.link,
    });
    // The project group hears final outcomes only; a revision request is between submitter and approver.
    if (i.project.telegramChatId && i.status !== "REVISION") {
      notices.push({
        ...common,
        templateCode: END_TEMPLATE[i.status]!,
        chatId: i.project.telegramChatId,
        channels: ["TELEGRAM"],
        dedupKey: `wf:end:${i.id}:${i.status}:group`,
        ctx: { ...base, recipient: { name: i.project.name } },
        path: subject.link,
      });
    }
  } else if (i.status === "CANCELLED") {
    for (const t of i.tasks.filter((x) => x.status === "CANCELLED" && x.comment === "Withdrawn")) {
      notices.push({
        ...common,
        templateCode: "WITHDRAWN",
        userId: t.assigneeId,
        channels: CHANNELS,
        dedupKey: `wf:wd:${t.id}`,
        ctx: { ...base, level: t.sequence, levelName: t.workflowStage.name },
        path: subject.link,
      });
    }
  }
  return enqueue(
    tx,
    notices.filter((n) => n.userId !== actorId),
  );
}
