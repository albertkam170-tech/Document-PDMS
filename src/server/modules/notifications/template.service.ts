import "server-only";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, notFound } from "@/server/http/errors";
import { emailLayout, PLACEHOLDERS, render, SAMPLE_CONTEXT } from "./render";

export const templateSchema = z.object({
  subject: z.string().trim().max(300).nullable().optional(),
  bodyHtml: z.string().max(50_000).nullable().optional(),
  bodyText: z.string().trim().min(1, "The text body is required").max(10_000),
  isActive: z.boolean(),
});

export const previewSchema = templateSchema.extend({ channel: z.enum(["EMAIL", "TELEGRAM", "IN_APP"]), isActive: z.boolean().optional() });

const KNOWN = new Set(PLACEHOLDERS.map((p) => p.key).concat(["appName"]));

/** Placeholders used in the text that PDMS does not fill (typos render as empty text). */
export function unknownPlaceholders(...texts: (string | null | undefined)[]) {
  const out = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) if (!KNOWN.has(m[1]!)) out.add(m[1]!);
  return [...out];
}

export const notificationTemplates = {
  async list() {
    const rows = await prisma.notificationTemplate.findMany({ orderBy: [{ code: "asc" }, { channel: "asc" }] });
    const used = await prisma.reminderRule.groupBy({ by: ["notificationTemplateId"], where: { deletedAt: null }, _count: { _all: true } });
    const usedById = new Map(used.map((u) => [u.notificationTemplateId, u._count._all]));
    const byCode = new Map<string, { code: string; eventType: string; rules: number; channels: typeof rows }>();
    for (const r of rows) {
      const g = byCode.get(r.code) ?? { code: r.code, eventType: r.eventType, rules: 0, channels: [] };
      g.channels.push(r);
      g.rules += usedById.get(r.id) ?? 0;
      byCode.set(r.code, g);
    }
    return { templates: [...byCode.values()], placeholders: PLACEHOLDERS };
  },

  async update(id: string, input: z.infer<typeof templateSchema>, actor: AuthUser, meta: RequestMeta) {
    const before = await prisma.notificationTemplate.findUnique({ where: { id } });
    if (!before) throw notFound("Template");
    if (before.channel === "EMAIL" && !input.subject) throw badRequest("An email needs a subject", { field: "subject" });
    const data = {
      subject: before.channel === "TELEGRAM" ? null : (input.subject ?? null),
      bodyHtml: before.channel === "EMAIL" ? input.bodyHtml || null : null,
      bodyText: input.bodyText,
      isActive: input.isActive,
    };
    return prisma.$transaction(async (tx) => {
      const t = await tx.notificationTemplate.update({ where: { id }, data: { ...data, updatedById: actor.id } });
      await audit({ action: "UPDATE", entityType: "NotificationTemplate", entityId: id, before, after: data }, meta, tx);
      return { ...t, unknownPlaceholders: unknownPlaceholders(data.subject, data.bodyHtml, data.bodyText) };
    });
  },

  /** Renders a template (saved or not) with sample values. */
  preview(input: z.infer<typeof previewSchema>) {
    const ctx = SAMPLE_CONTEXT;
    const subject = render(input.subject, ctx);
    const text = render(input.bodyText, ctx);
    const html =
      input.channel === "EMAIL"
        ? emailLayout(input.bodyHtml ? render(input.bodyHtml, ctx, "html") : text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>"), { appName: "PDMS" })
        : null;
    return { subject, text, html, unknownPlaceholders: unknownPlaceholders(input.subject, input.bodyHtml, input.bodyText) };
  },
};
