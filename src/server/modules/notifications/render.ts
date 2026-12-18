/*
 * Template rendering for notifications. Templates use {{placeholder}} or
 * {{object.field}}; unknown placeholders render as empty text. Values are
 * HTML-escaped when the template is HTML, so a document title cannot inject
 * markup into an email.
 *
 * No "server-only" import: the seed script uses PLACEHOLDERS.
 */

export type TemplateContext = {
  appName?: string;
  recipient?: { name?: string | null };
  project?: { code?: string | null; name?: string | null };
  subject?: { type?: string | null; title?: string | null; number?: string | null; status?: string | null };
  /** Alias of subject for documents, kept so older templates keep working. */
  document?: { name?: string | null; number?: string | null };
  submitter?: { name?: string | null };
  actor?: { name?: string | null };
  level?: number | string | null;
  levelName?: string | null;
  dueDate?: string | null;
  daysLeft?: number | null;
  daysOverdue?: number | null;
  comment?: string | null;
  reason?: string | null;
  link?: string | null;
  [key: string]: unknown;
};

/** Placeholders shown in the template editor. */
export const PLACEHOLDERS: { key: string; description: string }[] = [
  { key: "recipient.name", description: "Person receiving the message" },
  { key: "project.code", description: "Project code" },
  { key: "project.name", description: "Project name" },
  { key: "subject.type", description: "Kind of record: Document, Change request, Budget line…" },
  { key: "subject.title", description: "Record title (document name, change request title…)" },
  { key: "subject.number", description: "Document number or record reference" },
  { key: "document.name", description: "Same as subject.title (older templates)" },
  { key: "document.number", description: "Same as subject.number (older templates)" },
  { key: "submitter.name", description: "Who submitted it for approval" },
  { key: "actor.name", description: "Who approved, rejected or returned it" },
  { key: "level", description: "Approval level number" },
  { key: "levelName", description: "Approval level name" },
  { key: "dueDate", description: "Due date (document) or approval due date" },
  { key: "daysLeft", description: "Days until the due date" },
  { key: "daysOverdue", description: "Days past the due date" },
  { key: "comment", description: "Approver's comment" },
  { key: "reason", description: "Why an escalation was sent" },
  { key: "link", description: "Link to the record in PDMS" },
];

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function lookup(ctx: TemplateContext, path: string): string {
  let cur: unknown = ctx;
  for (const part of path.split(".")) {
    if (cur == null || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[part];
  }
  if (cur == null) return "";
  return typeof cur === "object" ? "" : String(cur);
}

export function render(template: string | null | undefined, ctx: TemplateContext, mode: "text" | "html" = "text"): string {
  if (!template) return "";
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, path: string) => {
    const v = lookup(ctx, path);
    // Escaping is also correct inside href="…" (links are built by PDMS from APP_URL).
    return mode === "html" ? escapeHtml(v) : v;
  });
}

/** Wraps rendered HTML in a simple, email-client-safe layout. */
export function emailLayout(innerHtml: string, opts: { appName: string; link?: string | null }) {
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f1f5f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;border:1px solid #e2e8f0">
<tr><td style="padding:16px 24px;border-bottom:1px solid #e2e8f0;font-family:Segoe UI,Arial,sans-serif;font-size:15px;font-weight:700;color:#0f172a">${escapeHtml(opts.appName)}</td></tr>
<tr><td style="padding:24px;font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.55;color:#0f172a">${innerHtml}</td></tr>
<tr><td style="padding:12px 24px;border-top:1px solid #e2e8f0;font-family:Segoe UI,Arial,sans-serif;font-size:12px;color:#64748b">You receive this because of your role in a project. This is an automated message; replies are not monitored.</td></tr>
</table></td></tr></table></body></html>`;
}

/** Plain text from HTML, for the text part of an email and for log previews. */
export function htmlToText(html: string): string {
  return html
    .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "$2: $1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Sample values for template previews. */
export const SAMPLE_CONTEXT: TemplateContext = {
  appName: "PDMS",
  recipient: { name: "Rina Wijaya" },
  project: { code: "ERP-2027", name: "ERP Implementation" },
  subject: { type: "Document", title: "Project Charter", number: "PC-ERP-2027-001", status: "UNDER_REVIEW" },
  document: { name: "Project Charter", number: "PC-ERP-2027-001" },
  submitter: { name: "Budi Santoso" },
  actor: { name: "Fitri Handayani" },
  level: 2,
  levelName: "IT Manager",
  dueDate: "2027-01-15",
  daysLeft: 3,
  daysOverdue: 2,
  comment: "Please add the stakeholder sign-off page.",
  reason: "Overdue for 3 days.",
  link: "https://pdms.example.com/documents/123",
};
