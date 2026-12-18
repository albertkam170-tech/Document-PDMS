"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Spinner } from "@/components/pdms/common";
import { DeliveryLog, EmailSettings, SchedulerPanel, TelegramSettings, TemplateList } from "@/components/pdms/notification-admin";
import { Card, CardContent } from "@/components/ui/card";
import { useCurrentUser } from "@/hooks/use-current-user";
import { cn } from "@/lib/utils";

const TABS = [
  ["email", "Email"],
  ["telegram", "Telegram"],
  ["templates", "Templates"],
  ["log", "Delivery log"],
  ["scheduler", "Scheduler"],
] as const;
type Tab = (typeof TABS)[number][0];

function NotificationAdmin() {
  const router = useRouter();
  const params = useSearchParams();
  const { can } = useCurrentUser();
  const configure = can("notification:configure");
  // Auditors (audit:view) see the delivery log only.
  const tabs = configure ? TABS : TABS.filter(([k]) => k === "log");
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = tabs.some(([k]) => k === asked) ? asked! : tabs[0]![0];

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Notification settings</h1>
        <p className="text-sm text-muted-foreground">Email and Telegram channels, message templates, what was sent, and the background scheduler.</p>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label="Notification settings">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => router.replace(`/admin/notifications?tab=${k}`)}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm", tab === k ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      <Card>
        <CardContent className="pt-6">
          {tab === "email" ? <EmailSettings /> : null}
          {tab === "telegram" ? <TelegramSettings /> : null}
          {tab === "templates" ? <TemplateList /> : null}
          {tab === "log" ? <DeliveryLog canRetry={configure} /> : null}
          {tab === "scheduler" ? <SchedulerPanel /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

export default function NotificationAdminPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NotificationAdmin />
    </Suspense>
  );
}
