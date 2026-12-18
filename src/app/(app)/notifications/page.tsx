"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorMessage, errorText, Pager, Spinner } from "@/components/pdms/common";
import { EventIcon, useMarkRead, type UserNotification } from "@/components/pdms/notifications";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, qs, type PageMeta } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/utils";

type Meta = PageMeta & { unread: number };

function MyChannels() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["notifications", "settings"], queryFn: async () => (await api.get<{ email: string; telegramChatId: string | null }>("/notifications/settings")).data });
  const [chat, setChat] = useState<string | null>(null);
  const value = chat ?? settings.data?.telegramChatId ?? "";
  const save = useMutation({
    mutationFn: () => api.put("/notifications/settings", { telegramChatId: value.trim() || null }),
    onSuccess: () => {
      setChat(null);
      qc.invalidateQueries({ queryKey: ["notifications", "settings"] });
    },
  });
  const test = useMutation({
    mutationFn: async (channel: "EMAIL" | "TELEGRAM" | "IN_APP") => (await api.post<{ ok: boolean; to: string; error?: string | null }>("/notifications/test", { channel })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where you are notified</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <div>
          <p className="font-semibold">Email</p>
          <p className="text-muted-foreground">{settings.data?.email ?? "…"}</p>
        </div>
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Telegram chat ID" htmlFor="my-chat" hint="Send /start to the company bot, then ask your administrator for the number it shows, or use a chat-ID bot." error={save.isError ? errorText(save.error) : undefined}>
            <Input id="my-chat" inputMode="numeric" placeholder="e.g. 123456789" value={value} onChange={(e) => setChat(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={save.isPending || chat === null}>
              Save
            </Button>
            {save.isSuccess && chat === null ? <span className="self-center text-xs text-muted-foreground">Saved.</span> : null}
          </div>
        </form>
        <div className="grid gap-2 border-t border-border pt-4">
          <p className="font-semibold">Send yourself a test</p>
          <div className="flex flex-wrap gap-2">
            {(["IN_APP", "EMAIL", "TELEGRAM"] as const).map((c) => (
              <Button key={c} variant="outline" size="sm" disabled={test.isPending} onClick={() => test.mutate(c)}>
                <Send /> {c === "IN_APP" ? "In-app" : c === "EMAIL" ? "Email" : "Telegram"}
              </Button>
            ))}
          </div>
          {test.data ? (
            <p role="status" className={cn("text-xs", test.data.ok ? "text-muted-foreground" : "text-destructive")}>
              {test.data.ok ? `Sent to ${test.data.to}.` : `Not delivered: ${test.data.error}`}
            </p>
          ) : null}
          {test.isError ? <ErrorMessage error={test.error} /> : null}
        </div>
      </CardContent>
    </Card>
  );
}

export default function NotificationsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useQuery({
    queryKey: ["notifications", "list", page, unreadOnly],
    queryFn: async () => {
      const r = await api.get<UserNotification[]>(`/notifications${qs({ page, pageSize: 20, unread: unreadOnly || undefined })}`);
      return { rows: r.data, meta: r.meta as Meta };
    },
    placeholderData: keepPreviousData,
  });
  const markRead = useMarkRead();
  const readAll = useMutation({
    mutationFn: () => api.post("/notifications/read-all"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const unread = list.data?.meta.unread ?? 0;

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">Approval requests, results, reminders and escalations sent to you.</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 rounded-md bg-muted p-1 text-sm" role="tablist" aria-label="Filter">
              {[
                [false, "All"],
                [true, `Unread${unread ? ` (${unread})` : ""}`],
              ].map(([v, label]) => (
                <button
                  key={String(v)}
                  role="tab"
                  aria-selected={unreadOnly === v}
                  onClick={() => {
                    setUnreadOnly(v as boolean);
                    setPage(1);
                  }}
                  className={cn("rounded px-3 py-1", unreadOnly === v ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}
                >
                  {label as string}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" disabled={!unread || readAll.isPending} onClick={() => readAll.mutate()}>
              <CheckCheck /> Mark all read
            </Button>
          </CardHeader>
          <CardContent className="grid gap-4">
            {list.isLoading ? <Spinner /> : null}
            {list.isError ? <ErrorMessage error={list.error} /> : null}
            {list.data?.rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{unreadOnly ? "You have read everything." : "No notifications yet."}</p> : null}
            <ul className="divide-y divide-border">
              {list.data?.rows.map((n) => (
                <li key={n.id} className={cn("flex gap-3 py-3", !n.readAt && "-mx-2 rounded-md bg-primary/5 px-2")}>
                  <EventIcon eventType={n.eventType} className="mt-1 text-muted-foreground" />
                  <div className="grid min-w-0 flex-1 gap-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      {n.link ? (
                        <Link href={n.link} onClick={() => !n.readAt && markRead.mutate(n.id)} className={cn("hover:underline", !n.readAt && "font-semibold")}>
                          {n.title}
                        </Link>
                      ) : (
                        <span className={cn(!n.readAt && "font-semibold")}>{n.title}</span>
                      )}
                      <span className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                    </div>
                    {n.body ? <p className="whitespace-pre-line text-sm text-muted-foreground">{n.body}</p> : null}
                  </div>
                  {!n.readAt ? (
                    <Button variant="ghost" size="sm" className="shrink-0 self-start" onClick={() => markRead.mutate(n.id)}>
                      Mark read
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            {list.data && list.data.meta.total > 0 ? <Pager meta={list.data.meta} page={page} setPage={setPage} busy={list.isFetching} noun="notification" /> : null}
          </CardContent>
        </Card>
        <MyChannels />
      </div>
    </div>
  );
}
