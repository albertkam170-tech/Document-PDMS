"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Play, PlugZap, RefreshCw, RotateCcw, Send, X } from "lucide-react";
import { useState } from "react";
import { ErrorMessage, errorText, Pager, Spinner } from "@/components/pdms/common";
import { DeliveryStatus, sourceLabel } from "@/components/pdms/notifications";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, ApiError, qs, type PageMeta } from "@/lib/api-client";
import { cn, formatDateTime, humanize } from "@/lib/utils";

const textarea = "rounded-md border border-input bg-card p-3 font-mono text-xs sm:text-sm";

/** First field error of a 400, else the message. */
const fieldErr = (e: unknown, field: string) => (e instanceof ApiError ? (e.details?.fieldErrors?.[field]?.[0] ?? ((e.details as { field?: string })?.field === field ? e.message : undefined)) : undefined);

function TestSend({ channel, placeholder }: { channel: "EMAIL" | "TELEGRAM"; placeholder: string }) {
  const [to, setTo] = useState("");
  const test = useMutation({ mutationFn: async () => (await api.post<{ ok: boolean; to: string; error?: string | null }>("/notifications/test", { channel, to })).data });
  return (
    <div className="grid gap-2 rounded-md border border-border p-4">
      <p className="text-sm font-semibold">Send a test message</p>
      <p className="text-xs text-muted-foreground">Sent at once, even while the channel is turned off, and recorded in the delivery log. Leave empty to send it to yourself.</p>
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" aria-label="Recipient" placeholder={placeholder} value={to} onChange={(e) => setTo(e.target.value)} />
        <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
          <Send /> Send test
        </Button>
      </div>
      {test.data ? <p role="status" className={cn("text-sm", test.data.ok ? "text-green-700 dark:text-green-400" : "text-destructive")}>{test.data.ok ? `Delivered to ${test.data.to}.` : `Failed: ${test.data.error}`}</p> : null}
      {test.isError ? <ErrorMessage error={test.error} /> : null}
    </div>
  );
}

// ---- Email ----------------------------------------------------------------

type EmailDto = {
  enabled: boolean;
  managedByEnv: boolean;
  host: string | null;
  port: number;
  security: string;
  user: string | null;
  passwordSet: boolean;
  fromAddress: string | null;
  fromName: string;
  replyTo: string | null;
  defaultCc: string | null;
  defaultBcc: string | null;
  problem: string | null;
};

function EmailForm({ data }: { data: EmailDto }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    enabled: data.enabled,
    host: data.host ?? "",
    port: String(data.port),
    security: data.security,
    user: data.user ?? "",
    password: "",
    clearPassword: false,
    fromAddress: data.fromAddress ?? "",
    fromName: data.fromName,
    replyTo: data.replyTo ?? "",
    defaultCc: data.defaultCc ?? "",
    defaultBcc: data.defaultBcc ?? "",
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV({ ...v, [k]: e.target instanceof HTMLInputElement && e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const save = useMutation({
    mutationFn: () =>
      api.put("/settings/email", {
        enabled: v.enabled,
        host: v.host || null,
        port: Number(v.port) || 587,
        security: v.security,
        user: v.user || null,
        ...(v.clearPassword ? { password: null } : v.password ? { password: v.password } : {}),
        fromAddress: v.fromAddress,
        fromName: v.fromName,
        replyTo: v.replyTo,
        defaultCc: v.defaultCc,
        defaultBcc: v.defaultBcc,
      }),
    onSuccess: () => {
      setV((x) => ({ ...x, password: "", clearPassword: false }));
      qc.invalidateQueries({ queryKey: ["settings", "email"] });
    },
  });
  const verify = useMutation({ mutationFn: async () => (await api.post<{ ok: boolean; error: string | null }>("/settings/email/verify")).data });
  const env = data.managedByEnv;
  const e = save.error;

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        save.mutate();
      }}
    >
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="size-4" checked={v.enabled} onChange={set("enabled")} />
        Send email notifications
      </label>
      {env ? (
        <p className="flex items-start gap-2 rounded-md bg-muted p-3 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          The SMTP connection is set by the server environment (SMTP_HOST, SMTP_USER, SMTP_PASSWORD…), for example from AWS Secrets Manager. Change it there.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Microsoft 365: server smtp.office365.com, port 587, STARTTLS, a licensed mailbox (or one with SMTP AUTH allowed) as user and sender.</p>
      )}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_7rem_10rem]">
        <Field label="SMTP server" htmlFor="e-host" error={fieldErr(e, "host")}>
          <Input id="e-host" disabled={env} placeholder="smtp.office365.com" value={v.host} onChange={set("host")} />
        </Field>
        <Field label="Port" htmlFor="e-port" error={fieldErr(e, "port")}>
          <Input id="e-port" disabled={env} inputMode="numeric" value={v.port} onChange={set("port")} />
        </Field>
        <Field label="Security" htmlFor="e-sec">
          <Select id="e-sec" disabled={env} value={v.security} onChange={set("security")}>
            <option value="STARTTLS">STARTTLS (587)</option>
            <option value="SSL">SSL/TLS (465)</option>
            <option value="NONE">None (internal relay)</option>
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="User name" htmlFor="e-user">
          <Input id="e-user" disabled={env} autoComplete="off" value={v.user} onChange={set("user")} />
        </Field>
        <Field label="Password" htmlFor="e-pw" hint={data.passwordSet ? "A password is stored (encrypted). Type a new one to replace it." : "Stored encrypted; never shown again."}>
          <Input id="e-pw" type="password" disabled={env || v.clearPassword} autoComplete="new-password" value={v.password} onChange={set("password")} placeholder={data.passwordSet ? "••••••••" : ""} />
        </Field>
        {data.passwordSet && !env ? (
          <label className="flex items-center gap-2 text-sm md:col-start-2">
            <input type="checkbox" checked={v.clearPassword} onChange={set("clearPassword")} /> Remove the stored password
          </label>
        ) : null}
        <Field label="Sender address" htmlFor="e-from" error={fieldErr(e, "fromAddress")}>
          <Input id="e-from" type="email" disabled={env} placeholder="pdms@company.co.id" value={v.fromAddress} onChange={set("fromAddress")} />
        </Field>
        <Field label="Sender name" htmlFor="e-fromname">
          <Input id="e-fromname" value={v.fromName} onChange={set("fromName")} />
        </Field>
        <Field label="Reply-To" htmlFor="e-reply" error={fieldErr(e, "replyTo")}>
          <Input id="e-reply" type="email" value={v.replyTo} onChange={set("replyTo")} />
        </Field>
        <div />
        <Field label="Always CC" htmlFor="e-cc" hint="Comma-separated" error={fieldErr(e, "defaultCc")}>
          <Input id="e-cc" value={v.defaultCc} onChange={set("defaultCc")} />
        </Field>
        <Field label="Always BCC" htmlFor="e-bcc" hint="Comma-separated, e.g. an archive mailbox" error={fieldErr(e, "defaultBcc")}>
          <Input id="e-bcc" value={v.defaultBcc} onChange={set("defaultBcc")} />
        </Field>
      </div>
      {data.problem ? <p className="text-sm text-amber-700 dark:text-amber-400">{data.problem}.</p> : null}
      {save.isError ? <ErrorMessage error={save.error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
        <Button type="button" variant="outline" disabled={verify.isPending} onClick={() => verify.mutate()}>
          <PlugZap /> Check connection
        </Button>
        {save.isSuccess ? <span className="text-sm text-muted-foreground">Saved.</span> : null}
        {verify.data ? <span role="status" className={cn("text-sm", verify.data.ok ? "text-green-700 dark:text-green-400" : "text-destructive")}>{verify.data.ok ? "Connected and signed in." : verify.data.error}</span> : null}
      </div>
      <TestSend channel="EMAIL" placeholder="name@company.co.id" />
    </form>
  );
}

export function EmailSettings() {
  const q = useQuery({ queryKey: ["settings", "email"], queryFn: async () => (await api.get<EmailDto>("/settings/email")).data });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorMessage error={q.error} />;
  return <EmailForm key={JSON.stringify(q.data)} data={q.data!} />;
}

// ---- Telegram -------------------------------------------------------------

type TelegramDto = { enabled: boolean; tokenSet: boolean; tokenFromEnv: boolean; defaultChatId: string | null; chatFromEnv: boolean; apiBase: string | null; problem: string | null };
type BotCheck = { ok: boolean; error?: string; bot: { username: string; name: string } | null; chats: { chatId: string; type: string; name: string }[]; chatsError: string | null };

function TelegramForm({ data }: { data: TelegramDto }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ enabled: data.enabled, token: "", clearToken: false, defaultChatId: data.defaultChatId ?? "", apiBase: data.apiBase ?? "" });
  const save = useMutation({
    mutationFn: () =>
      api.put("/settings/telegram", {
        enabled: v.enabled,
        ...(v.clearToken ? { botToken: null } : v.token ? { botToken: v.token } : {}),
        ...(data.chatFromEnv ? {} : { defaultChatId: v.defaultChatId }),
        apiBase: v.apiBase,
      }),
    onSuccess: () => {
      setV((x) => ({ ...x, token: "", clearToken: false }));
      qc.invalidateQueries({ queryKey: ["settings", "telegram"] });
    },
  });
  const bot = useMutation({ mutationFn: async () => (await api.get<BotCheck>("/settings/telegram/bot")).data });
  const e = save.error;
  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        save.mutate();
      }}
    >
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="size-4" checked={v.enabled} onChange={(ev) => setV({ ...v, enabled: ev.target.checked })} />
        Send Telegram notifications
      </label>
      <p className="text-sm text-muted-foreground">
        Create a bot with @BotFather and paste its token. Each person sends /start to the bot and enters their chat ID under Notifications; for a project group, add the bot to the group and set the group&apos;s chat ID on the project.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Bot token" htmlFor="t-token" error={fieldErr(e, "botToken")} hint={data.tokenFromEnv ? "Set by the server environment (TELEGRAM_BOT_TOKEN)." : data.tokenSet ? "A token is stored (encrypted). Paste a new one to replace it." : "Stored encrypted; never shown again."}>
          <Input id="t-token" type="password" autoComplete="off" disabled={data.tokenFromEnv || v.clearToken} placeholder={data.tokenSet ? "••••••••" : "123456789:AA…"} value={v.token} onChange={(ev) => setV({ ...v, token: ev.target.value })} />
        </Field>
        <Field label="Default group chat" htmlFor="t-chat" error={fieldErr(e, "defaultChatId")} hint={data.chatFromEnv ? "Set by the server environment." : "Used by group reminders for projects without their own group."}>
          <Input id="t-chat" disabled={data.chatFromEnv} placeholder="-1001234567890" value={v.defaultChatId} onChange={(ev) => setV({ ...v, defaultChatId: ev.target.value })} />
        </Field>
        {data.tokenSet && !data.tokenFromEnv ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.clearToken} onChange={(ev) => setV({ ...v, clearToken: ev.target.checked })} /> Remove the stored token
          </label>
        ) : null}
        <Field label="Bot API URL" htmlFor="t-api" error={fieldErr(e, "apiBase")} hint="Leave empty for https://api.telegram.org (change only for a proxy).">
          <Input id="t-api" value={v.apiBase} onChange={(ev) => setV({ ...v, apiBase: ev.target.value })} />
        </Field>
      </div>
      {data.problem ? <p className="text-sm text-amber-700 dark:text-amber-400">{data.problem}.</p> : null}
      {save.isError ? <ErrorMessage error={save.error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
        <Button type="button" variant="outline" disabled={bot.isPending} onClick={() => bot.mutate()}>
          <PlugZap /> Check bot and find chat IDs
        </Button>
        {save.isSuccess ? <span className="text-sm text-muted-foreground">Saved.</span> : null}
      </div>
      {bot.data ? (
        <div className="grid gap-2 rounded-md border border-border p-4 text-sm" role="status">
          {bot.data.ok ? (
            <>
              <p>
                Bot <span className="font-semibold">@{bot.data.bot?.username}</span> answers.
              </p>
              {bot.data.chatsError ? <p className="text-destructive">{bot.data.chatsError}</p> : null}
              {bot.data.chats.length ? (
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1 font-semibold">Chat</th>
                      <th className="py-1 font-semibold">Type</th>
                      <th className="py-1 font-semibold">Chat ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bot.data.chats.map((c) => (
                      <tr key={c.chatId} className="border-t border-border">
                        <td className="py-1">{c.name}</td>
                        <td className="py-1">{c.type}</td>
                        <td className="py-1 font-mono">{c.chatId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-muted-foreground">No recent chats. Send /start to the bot (or add it to a group), then check again.</p>
              )}
            </>
          ) : (
            <p className="text-destructive">{bot.data.error}</p>
          )}
        </div>
      ) : null}
      <TestSend channel="TELEGRAM" placeholder="Chat ID" />
    </form>
  );
}

export function TelegramSettings() {
  const q = useQuery({ queryKey: ["settings", "telegram"], queryFn: async () => (await api.get<TelegramDto>("/settings/telegram")).data });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorMessage error={q.error} />;
  return <TelegramForm key={JSON.stringify(q.data)} data={q.data!} />;
}

// ---- Templates ------------------------------------------------------------

type Tpl = { id: string; code: string; channel: string; eventType: string; subject: string | null; bodyHtml: string | null; bodyText: string; isActive: boolean; updatedAt: string };
type TplGroup = { code: string; eventType: string; rules: number; channels: Tpl[] };

function TemplateEditor({ tpl, placeholders, onClose }: { tpl: Tpl; placeholders: { key: string; description: string }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ subject: tpl.subject ?? "", bodyHtml: tpl.bodyHtml ?? "", bodyText: tpl.bodyText, isActive: tpl.isActive });
  const save = useMutation({
    mutationFn: async () => (await api.put<Tpl & { unknownPlaceholders: string[] }>(`/notification-templates/${tpl.id}`, v)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notification-templates"] }),
  });
  const preview = useMutation({ mutationFn: async () => (await api.post<{ subject: string; text: string; html: string | null; unknownPlaceholders: string[] }>("/notification-templates/preview", { ...v, channel: tpl.channel })).data });
  const isEmail = tpl.channel === "EMAIL";
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>
            {humanize(tpl.code)} · {tpl.channel === "IN_APP" ? "In-app" : humanize(tpl.channel)}
          </CardTitle>
          <p className="text-sm text-muted-foreground">Turn a channel off here to stop this message on that channel.</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} /> Send on this channel
          </label>
          {tpl.channel !== "TELEGRAM" ? (
            <Field label={isEmail ? "Subject" : "Title"} htmlFor="tp-subject" error={fieldErr(save.error, "subject")}>
              <Input id="tp-subject" value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} />
            </Field>
          ) : null}
          {isEmail ? (
            <Field label="HTML body" htmlFor="tp-html" hint="Values are HTML-escaped. Wrapped in the PDMS email layout.">
              <textarea id="tp-html" rows={6} className={textarea} value={v.bodyHtml} onChange={(e) => setV({ ...v, bodyHtml: e.target.value })} />
            </Field>
          ) : null}
          <Field label={isEmail ? "Text body (for mail clients without HTML)" : "Message"} htmlFor="tp-text" error={fieldErr(save.error, "bodyText")}>
            <textarea id="tp-text" rows={5} className={textarea} value={v.bodyText} onChange={(e) => setV({ ...v, bodyText: e.target.value })} />
          </Field>
          {save.isError ? <ErrorMessage error={save.error} /> : null}
          {save.data?.unknownPlaceholders.length ? <p className="text-sm text-amber-700 dark:text-amber-400">Saved, but PDMS does not fill {save.data.unknownPlaceholders.map((p) => `{{${p}}}`).join(", ")}; they will be empty.</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
            <Button type="button" variant="outline" disabled={preview.isPending} onClick={() => preview.mutate()}>
              Preview
            </Button>
            {save.isSuccess && !save.data.unknownPlaceholders.length ? <span className="text-sm text-muted-foreground">Saved.</span> : null}
          </div>
          {preview.data ? (
            <div className="grid gap-2">
              <p className="text-sm font-semibold">Preview with sample values</p>
              {preview.data.unknownPlaceholders.length ? <p className="text-sm text-amber-700 dark:text-amber-400">Unknown: {preview.data.unknownPlaceholders.join(", ")}</p> : null}
              {preview.data.subject ? <p className="text-sm">{preview.data.subject}</p> : null}
              {preview.data.html ? (
                // sandbox without allow-scripts: template HTML can never run script inside PDMS
                <iframe title="Email preview" sandbox="" srcDoc={preview.data.html} className="h-80 w-full rounded-md border border-border bg-white" />
              ) : (
                <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{preview.data.text}</pre>
              )}
            </div>
          ) : null}
        </form>
        <div className="grid content-start gap-1 text-xs">
          <p className="text-sm font-semibold">Placeholders</p>
          {placeholders.map((p) => (
            <p key={p.key}>
              <code className="rounded bg-muted px-1">{`{{${p.key}}}`}</code> <span className="text-muted-foreground">{p.description}</span>
            </p>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function TemplateList() {
  const q = useQuery({ queryKey: ["notification-templates"], queryFn: async () => (await api.get<{ templates: TplGroup[]; placeholders: { key: string; description: string }[] }>("/notification-templates")).data });
  const [editing, setEditing] = useState<Tpl | null>(null);
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorMessage error={q.error} />;
  if (editing) return <TemplateEditor key={editing.id} tpl={editing} placeholders={q.data!.placeholders} onClose={() => setEditing(null)} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-2 font-semibold">Message</th>
            <th className="py-2 font-semibold">Email</th>
            <th className="py-2 font-semibold">Telegram</th>
            <th className="py-2 font-semibold">In-app</th>
            <th className="py-2 font-semibold">Used by rules</th>
          </tr>
        </thead>
        <tbody>
          {q.data!.templates.map((g) => (
            <tr key={g.code} className="border-t border-border">
              <td className="py-2">
                <p className="font-semibold">{humanize(g.code)}</p>
                <p className="max-w-md truncate text-xs text-muted-foreground">{g.channels.find((c) => c.channel === "EMAIL")?.subject ?? g.channels[0]?.bodyText}</p>
              </td>
              {["EMAIL", "TELEGRAM", "IN_APP"].map((ch) => {
                const t = g.channels.find((c) => c.channel === ch);
                return (
                  <td key={ch} className="py-2">
                    {t ? (
                      <button onClick={() => setEditing(t)} className="rounded hover:underline">
                        <Badge tone={t.isActive ? "green" : "gray"}>{t.isActive ? "On" : "Off"}</Badge> <span className="text-xs text-primary">Edit</span>
                      </button>
                    ) : (
                      "—"
                    )}
                  </td>
                );
              })}
              <td className="py-2">{g.rules || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- Delivery log -----------------------------------------------------------

type LogRow = {
  id: string;
  channel: string;
  eventType: string;
  templateCode: string | null;
  source: string;
  recipientAddress: string;
  recipientUser: { id: string; fullName: string; email: string } | null;
  subject: string | null;
  status: string;
  retryCount: number;
  nextRetryAt: string | null;
  sentAt: string | null;
  errorMessage: string | null;
  createdAt: string;
};
type LogMeta = PageMeta & { last24h: Record<string, number> };

function LogDetail({ id, onClose, canRetry }: { id: string; onClose: () => void; canRetry: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notification-log", id], queryFn: async () => (await api.get<LogRow & { messageText: string; cc: string | null; bcc: string | null }>(`/notifications/logs/${id}`)).data });
  const retry = useMutation({
    mutationFn: () => api.post(`/notifications/logs/${id}/retry`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notification-log"] }),
  });
  const r = q.data;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <CardTitle>{r ? (r.subject ?? humanize(r.templateCode ?? r.eventType)) : "Message"}</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {q.isLoading ? <Spinner /> : null}
        {r ? (
          <>
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <DeliveryStatus status={r.status} /> {r.retryCount ? <span className="text-muted-foreground">after {r.retryCount} attempt(s)</span> : null}
              </dd>
              <dt className="text-muted-foreground">Channel</dt>
              <dd>{r.channel === "IN_APP" ? "In-app" : humanize(r.channel)}</dd>
              <dt className="text-muted-foreground">To</dt>
              <dd className="break-all">
                {r.recipientUser ? `${r.recipientUser.fullName} · ` : ""}
                {r.recipientAddress}
                {r.cc ? ` · CC ${r.cc}` : ""}
                {r.bcc ? ` · BCC ${r.bcc}` : ""}
              </dd>
              <dt className="text-muted-foreground">Source</dt>
              <dd>
                {sourceLabel(r.source)} · {humanize(r.templateCode ?? r.eventType)}
              </dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{formatDateTime(r.createdAt)}</dd>
              <dt className="text-muted-foreground">Sent</dt>
              <dd>{r.sentAt ? formatDateTime(r.sentAt) : r.nextRetryAt ? `next attempt ${formatDateTime(r.nextRetryAt)}` : "—"}</dd>
              {r.errorMessage ? (
                <>
                  <dt className="text-muted-foreground">Error</dt>
                  <dd className="text-destructive">{r.errorMessage}</dd>
                </>
              ) : null}
            </dl>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{r.messageText}</pre>
            {canRetry && r.channel !== "IN_APP" && ["FAILED", "SKIPPED"].includes(r.status) ? (
              <div className="flex items-center gap-2">
                <Button variant="outline" disabled={retry.isPending} onClick={() => retry.mutate()}>
                  <RotateCcw /> Send again
                </Button>
                {retry.isError ? <span className="text-destructive">{errorText(retry.error)}</span> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function DeliveryLog({ canRetry }: { canRetry: boolean }) {
  const [f, setF] = useState({ status: "", channel: "", source: "", q: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF({ ...f, [k]: e.target.value });
    setPage(1);
  };
  const q = useQuery({
    queryKey: ["notification-log", "list", f, page],
    queryFn: async () => {
      const r = await api.get<LogRow[]>(`/notifications/logs${qs({ ...f, page, pageSize: 25 })}`);
      return { rows: r.data, meta: r.meta as LogMeta };
    },
    placeholderData: keepPreviousData,
  });
  if (open) return <LogDetail id={open} canRetry={canRetry} onClose={() => setOpen(null)} />;
  const last = q.data?.meta.last24h ?? {};
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Last 24 hours: {["SENT", "QUEUED", "FAILED", "SKIPPED"].map((s) => `${last[s] ?? 0} ${s.toLowerCase()}`).join(" · ")}
      </p>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Input aria-label="Search" placeholder="Recipient or subject" value={f.q} onChange={set("q")} className="lg:col-span-2" />
        <Select aria-label="Status" value={f.status} onChange={set("status")}>
          <option value="">All statuses</option>
          {["SENT", "QUEUED", "SENDING", "FAILED", "SKIPPED"].map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
        <Select aria-label="Channel" value={f.channel} onChange={set("channel")}>
          <option value="">All channels</option>
          <option value="EMAIL">Email</option>
          <option value="TELEGRAM">Telegram</option>
          <option value="IN_APP">In-app</option>
        </Select>
        <Select aria-label="Source" value={f.source} onChange={set("source")}>
          <option value="">All sources</option>
          {["WORKFLOW", "REMINDER", "ESCALATION", "TEST"].map((s) => (
            <option key={s} value={s}>
              {sourceLabel(s)}
            </option>
          ))}
        </Select>
        <div className="flex gap-2">
          <Input type="date" aria-label="From" value={f.from} onChange={set("from")} />
        </div>
      </div>
      {q.isError ? <ErrorMessage error={q.error} /> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[48rem] text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-2 font-semibold">Created</th>
              <th className="py-2 font-semibold">Recipient</th>
              <th className="py-2 font-semibold">Message</th>
              <th className="py-2 font-semibold">Channel</th>
              <th className="py-2 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.rows.map((r) => (
              <tr key={r.id} className="cursor-pointer border-t border-border hover:bg-muted" onClick={() => setOpen(r.id)}>
                <td className="whitespace-nowrap py-2">{formatDateTime(r.createdAt)}</td>
                <td className="py-2">
                  <p>{r.recipientUser?.fullName ?? r.recipientAddress}</p>
                  {r.recipientUser ? <p className="text-xs text-muted-foreground">{r.recipientAddress}</p> : null}
                </td>
                <td className="max-w-xs py-2">
                  <button className="truncate text-left hover:underline" onClick={() => setOpen(r.id)}>
                    {r.subject ?? humanize(r.templateCode ?? r.eventType)}
                  </button>
                  <p className="text-xs text-muted-foreground">{sourceLabel(r.source)}</p>
                </td>
                <td className="py-2">{r.channel === "IN_APP" ? "In-app" : humanize(r.channel)}</td>
                <td className="py-2">
                  <DeliveryStatus status={r.status} />
                  {r.errorMessage ? <p className="max-w-[14rem] truncate text-xs text-muted-foreground" title={r.errorMessage}>{r.errorMessage}</p> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {q.isLoading ? <Spinner /> : null}
      {q.data?.rows.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No messages match.</p> : null}
      {q.data && q.data.meta.total > 0 ? <Pager meta={q.data.meta} page={page} setPage={setPage} busy={q.isFetching} noun="message" /> : null}
    </div>
  );
}

// ---- Scheduler --------------------------------------------------------------

type JobRun = { id: string; trigger: string; status: string; startedAt: string; finishedAt: string | null; summary: Record<string, number | string> | null; errorMessage: string | null; host: string | null };
type JobStatus = {
  scheduler: { alive: boolean; heartbeat: { host: string; mode: string; at: string; since: string } | null };
  queue: { queued: number; sending: number; oldestQueuedAt: string | null };
  settings: { reminderScanMinutes: number; deliveryPollSeconds: number; maxAttempts: number; timezone: string };
  runs: JobRun[];
};

function JobSettingsForm({ s }: { s: JobStatus["settings"] }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ ...s, reminderScanMinutes: String(s.reminderScanMinutes), deliveryPollSeconds: String(s.deliveryPollSeconds), maxAttempts: String(s.maxAttempts) });
  const save = useMutation({ mutationFn: () => api.put("/jobs", v), onSuccess: () => qc.invalidateQueries({ queryKey: ["jobs"] }) });
  return (
    <form
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Reminder scan every (minutes)" htmlFor="j-scan" error={fieldErr(save.error, "reminderScanMinutes")}>
        <Input id="j-scan" inputMode="numeric" value={v.reminderScanMinutes} onChange={(e) => setV({ ...v, reminderScanMinutes: e.target.value })} />
      </Field>
      <Field label="Check the queue every (seconds)" htmlFor="j-poll" error={fieldErr(save.error, "deliveryPollSeconds")}>
        <Input id="j-poll" inputMode="numeric" value={v.deliveryPollSeconds} onChange={(e) => setV({ ...v, deliveryPollSeconds: e.target.value })} />
      </Field>
      <Field label="Delivery attempts" htmlFor="j-max" hint="Then the message is marked failed" error={fieldErr(save.error, "maxAttempts")}>
        <Input id="j-max" inputMode="numeric" value={v.maxAttempts} onChange={(e) => setV({ ...v, maxAttempts: e.target.value })} />
      </Field>
      <Field label="Time zone for due dates" htmlFor="j-tz" error={fieldErr(save.error, "timezone")}>
        <Input id="j-tz" value={v.timezone} onChange={(e) => setV({ ...v, timezone: e.target.value })} />
      </Field>
      <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
        {save.isSuccess ? <span className="text-sm text-muted-foreground">Saved. Workers pick it up within a minute.</span> : null}
        {save.isError && !fieldErr(save.error, "timezone") ? <ErrorMessage error={save.error} /> : null}
      </div>
    </form>
  );
}

export function SchedulerPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["jobs"], queryFn: async () => (await api.get<JobStatus>("/jobs")).data, refetchInterval: 15_000 });
  const run = useMutation({
    mutationFn: async (job: "reminder-scan" | "delivery") => (await api.post<{ skipped: string | null; run: JobRun | null; delivery: Record<string, number> }>(`/jobs/${job}/run`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["jobs"] }),
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorMessage error={q.error} />;
  const d = q.data!;
  const hb = d.scheduler.heartbeat;
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-md border border-border p-4">
          <p className="text-xs text-muted-foreground">Scheduler</p>
          <p className="mt-1 flex items-center gap-2 font-semibold">
            <span className={cn("size-2.5 rounded-full", d.scheduler.alive ? "bg-green-600" : "bg-destructive")} aria-hidden />
            {d.scheduler.alive ? "Running" : "Not running"}
          </p>
          <p className="text-xs text-muted-foreground">{hb ? `${hb.mode === "worker" ? "Worker" : "Inside the web server"} on ${hb.host}, last seen ${formatDateTime(hb.at)}` : "Never started. Run npm run worker."}</p>
        </div>
        <div className="rounded-md border border-border p-4">
          <p className="text-xs text-muted-foreground">Waiting to be sent</p>
          <p className="mt-1 text-2xl font-bold">{d.queue.queued + d.queue.sending}</p>
          <p className="text-xs text-muted-foreground">{d.queue.oldestQueuedAt ? `oldest since ${formatDateTime(d.queue.oldestQueuedAt)}` : "queue is empty"}</p>
        </div>
        <div className="rounded-md border border-border p-4">
          <p className="text-xs text-muted-foreground">Last reminder scan</p>
          <p className="mt-1 font-semibold">{d.runs[0] ? formatDateTime(d.runs[0].startedAt) : "—"}</p>
          <p className="text-xs text-muted-foreground">every {d.settings.reminderScanMinutes} minutes</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate("reminder-scan")}>
          <Play /> Run reminder scan now
        </Button>
        <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate("delivery")}>
          <RefreshCw /> Send queued messages now
        </Button>
        {run.data ? (
          <span role="status" className="text-sm text-muted-foreground">
            {run.data.skipped ?? (run.data.run ? `Scan ${run.data.run.status.toLowerCase()}: ${run.data.run.summary?.created ?? 0} new message(s).` : "")} Sent {run.data.delivery.sent}, failed {run.data.delivery.failed}, retrying {run.data.delivery.retrying}.
          </span>
        ) : null}
        {run.isError ? <ErrorMessage error={run.error} /> : null}
      </div>
      <JobSettingsForm key={JSON.stringify(d.settings)} s={d.settings} />
      <div className="overflow-x-auto">
        <p className="mb-2 text-sm font-semibold">Recent reminder scans</p>
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-2 font-semibold">Started</th>
              <th className="py-2 font-semibold">Trigger</th>
              <th className="py-2 font-semibold">Result</th>
              <th className="py-2 font-semibold">Checked</th>
              <th className="py-2 font-semibold">New messages</th>
            </tr>
          </thead>
          <tbody>
            {d.runs.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="py-2">{formatDateTime(r.startedAt)}</td>
                <td className="py-2">{humanize(r.trigger)}</td>
                <td className="py-2">
                  <Badge tone={r.status === "SUCCEEDED" ? "green" : r.status === "RUNNING" ? "blue" : "red"}>{humanize(r.status)}</Badge>
                  {r.errorMessage ? <p className="text-xs text-destructive">{r.errorMessage}</p> : null}
                </td>
                <td className="py-2">{r.summary ? `${r.summary.documentsChecked} documents, ${r.summary.tasksChecked} approvals` : "—"}</td>
                <td className="py-2">
                  {r.summary ? `${r.summary.created}` : "—"}
                  {r.summary && Number(r.summary.escalated) ? ` (${r.summary.escalated} escalated)` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
