"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, LogOut, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/components/pdms/notifications";
import { AVAILABLE, NAV } from "./nav";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Path segments as crumbs; ids become "Detail", and each crumb except the last links to its path. */
function Breadcrumb({ pathname }: { pathname: string }) {
  const segments = pathname.split("/").filter(Boolean);
  const parts = segments.map((p, i) => ({
    label: UUID.test(p) ? "detail" : p.replace(/-/g, " "),
    href: "/" + segments.slice(0, i + 1).join("/"),
  }));
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
      <Link href="/dashboard" className="hover:text-foreground">
        Home
      </Link>
      {parts.map((p, i) => (
        <span key={p.href} className="flex min-w-0 items-center gap-1">
          <ChevronRight className="size-3.5 shrink-0" />
          {i === parts.length - 1 || !AVAILABLE.has(p.href) ? (
            <span className={cn("truncate capitalize", i === parts.length - 1 && "font-semibold text-foreground")}>{p.label}</span>
          ) : (
            <Link href={p.href} className="truncate capitalize hover:text-foreground">
              {p.label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { me, can } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const pending = useQuery({
    queryKey: ["approvals", "count"],
    queryFn: async () => (await api.get<{ pending: number }>("/approvals/count")).data.pending,
    enabled: !!me && can("approval:view"),
    refetchInterval: 60_000,
  });

  const logout = useMutation({
    mutationFn: () => api.post("/auth/logout"),
    onSettled: () => {
      qc.clear();
      router.replace("/login");
    },
  });

  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center gap-2 px-5 font-bold tracking-tight text-white">
        <span className="grid size-8 place-items-center rounded-md bg-primary text-sm">P</span>
        PDMS
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-6">
        {NAV.map((group) => {
          const items = group.items.filter((i) => !i.permission || can(i.permission));
          if (!items.length) return null;
          return (
            <div key={group.section} className="mt-4">
              <p className="px-2 pb-1 text-xs font-semibold text-slate-400">{group.section}</p>
              {items.map((item) => {
                const ready = AVAILABLE.has(item.href);
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                const cls = cn(
                  "flex items-center gap-3 rounded-md px-2 py-2 text-sm",
                  active ? "bg-white/10 font-semibold text-white" : "hover:bg-white/5",
                  !ready && "cursor-not-allowed opacity-50 hover:bg-transparent",
                );
                return ready ? (
                  <Link key={item.href} href={item.href} className={cls} onClick={() => setOpen(false)}>
                    <Icon className="size-4" />
                    {item.label}
                    {item.badge === "approvals" && pending.data ? (
                      <span className="ml-auto rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground" aria-label={`${pending.data} waiting`}>
                        {pending.data}
                      </span>
                    ) : null}
                  </Link>
                ) : (
                  <span key={item.href} className={cls} title={`Available in phase ${item.phase}`}>
                    <Icon className="size-4" />
                    {item.label}
                    <span className="ml-auto text-xs">Phase {item.phase}</span>
                  </span>
                );
              })}
            </div>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 lg:block">{sidebar}</aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-black/40" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="relative h-full w-64">{sidebar}</aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-card px-4 lg:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            {open ? <X /> : <Menu />}
          </Button>
          <Breadcrumb pathname={pathname} />
          <div className="ml-auto flex items-center gap-3">
            {me ? <NotificationBell /> : null}
            <div className="hidden text-right text-sm sm:block">
              <p className="font-semibold leading-tight">{me?.user.fullName ?? "…"}</p>
              <p className="text-xs text-muted-foreground">{me?.user.roles.join(", ")}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => logout.mutate()} disabled={logout.isPending}>
              <LogOut />
              Sign out
            </Button>
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
