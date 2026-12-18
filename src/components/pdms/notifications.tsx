"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Bell, CheckCheck, CheckCircle2, CircleAlert, Inbox, RotateCcw, Undo2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/utils";

export type UserNotification = { id: string; title: string; body: string | null; link: string | null; eventType: string; readAt: string | null; createdAt: string };

/** Icon per event, so the kind of message reads without colour. */
export function EventIcon({ eventType, className }: { eventType: string; className?: string }) {
  const cls = cn("size-4 shrink-0", className);
  switch (eventType) {
    case "APPROVAL_REQUESTED":
      return <Inbox className={cls} aria-hidden />;
    case "APPROVED":
      return <CheckCircle2 className={cls} aria-hidden />;
    case "REJECTED":
      return <XCircle className={cls} aria-hidden />;
    case "REVISION_REQUESTED":
      return <RotateCcw className={cls} aria-hidden />;
    case "WITHDRAWN":
      return <Undo2 className={cls} aria-hidden />;
    case "ESCALATION":
    case "DOCUMENT_OVERDUE":
    case "APPROVAL_OVERDUE":
      return <CircleAlert className={cls} aria-hidden />;
    case "DOCUMENT_DUE_SOON":
    case "APPROVAL_DUE_SOON":
      return <AlarmClock className={cls} aria-hidden />;
    default:
      return <Bell className={cls} aria-hidden />;
  }
}

export const unreadKey = ["notifications", "unread"] as const;

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/** Bell in the top bar: unread count and the latest messages. */
export function NotificationBell() {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const unread = useQuery({
    queryKey: unreadKey,
    queryFn: async () => (await api.get<{ unread: number }>("/notifications/unread-count")).data.unread,
    refetchInterval: 30_000,
  });
  const latest = useQuery({
    queryKey: ["notifications", "latest"],
    queryFn: async () => (await api.get<UserNotification[]>("/notifications?pageSize=8")).data,
    enabled: open,
  });
  const markRead = useMarkRead();
  const readAll = useMutation({
    mutationFn: () => api.post("/notifications/read-all"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const count = unread.data ?? 0;
  const go = (n: UserNotification) => {
    if (!n.readAt) markRead.mutate(n.id);
    setOpen(false);
    router.push(n.link ?? "/notifications");
  };

  return (
    <div className="relative" ref={box}>
      <Button variant="ghost" size="icon" aria-label={count ? `Notifications, ${count} unread` : "Notifications"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Bell />
        {count ? (
          <span className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-4 text-white">{count > 99 ? "99+" : count}</span>
        ) : null}
      </Button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-border bg-card shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-4 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            <Button variant="ghost" size="sm" disabled={!count || readAll.isPending} onClick={() => readAll.mutate()}>
              <CheckCheck /> Mark all read
            </Button>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {latest.isLoading ? <li className="px-4 py-6 text-center text-sm text-muted-foreground">Loading…</li> : null}
            {latest.data?.length === 0 ? <li className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing yet.</li> : null}
            {latest.data?.map((n) => (
              <li key={n.id}>
                <button onClick={() => go(n)} className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-muted", !n.readAt && "bg-primary/5")}>
                  <EventIcon eventType={n.eventType} className="mt-0.5 text-muted-foreground" />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className={cn("truncate text-sm", !n.readAt && "font-semibold")}>{n.title}</span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                  </span>
                  {!n.readAt ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                </button>
              </li>
            ))}
          </ul>
          <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t border-border px-4 py-2 text-center text-sm font-semibold text-primary hover:bg-muted">
            View all
          </Link>
        </div>
      ) : null}
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { WORKFLOW: "Workflow", REMINDER: "Reminder", ESCALATION: "Escalation", TEST: "Test", SYSTEM: "System" };
export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s;

const STATUS_TONE: Record<string, "green" | "blue" | "red" | "gray" | "yellow"> = { SENT: "green", QUEUED: "blue", SENDING: "blue", FAILED: "red", SKIPPED: "gray" };
export const DeliveryStatus = ({ status }: { status: string }) => <Badge tone={STATUS_TONE[status] ?? "gray"}>{status.charAt(0) + status.slice(1).toLowerCase()}</Badge>;
