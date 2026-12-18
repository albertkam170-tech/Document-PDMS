"use client";

import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/** Shared building blocks for Administration pages. */

export function AdminHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

/** Tabs kept in `?tab=` so a tab can be linked and survives a reload. */
export function useUrlTab<T extends string>(tabs: readonly (readonly [T, string])[]) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const asked = params.get("tab") as T | null;
  const tab: T = tabs.some(([k]) => k === asked) ? asked! : tabs[0]![0];
  const setTab = (k: T) => router.replace(`${pathname}?tab=${k}`);
  return { tab, setTab };
}

export function TabBar<T extends string>({ tabs, tab, setTab, label }: { tabs: readonly (readonly [T, string])[]; tab: T; setTab: (k: T) => void; label: string }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label={label}>
      {tabs.map(([k, text]) => (
        <button
          key={k}
          role="tab"
          aria-selected={tab === k}
          onClick={() => setTab(k)}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm",
            tab === k ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export const ActiveBadge = ({ active }: { active: boolean }) => (active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>);

export const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{children}</code>
);

/** Card wrapper for an add/edit form with a close button. */
export function FormCard({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{title}</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export type FieldErrors = Record<string, string | undefined>;

/**
 * A save/delete mutation that refreshes the given queries and turns an API
 * error into a message plus per-field messages (400 fieldErrors, or the
 * `field` a 409 names).
 */
export function useAdminMutation<V, R = unknown>(fn: (v: V) => Promise<R>, opts: { invalidate: QueryKey[]; onSuccess?: (r: R) => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: fn,
    onMutate: () => {
      setError(null);
      setFieldErrors({});
    },
    onSuccess: (r) => {
      for (const key of opts.invalidate) qc.invalidateQueries({ queryKey: key });
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const fe: FieldErrors = {};
        for (const [k, msgs] of Object.entries(e.details?.fieldErrors ?? {})) fe[k] = msgs[0];
        const field = (e.details as { field?: string } | undefined)?.field;
        if (field) fe[field] = e.message;
        setFieldErrors(fe);
        setError(e.message);
      } else setError("Could not save. Try again.");
    },
  });
  return { ...m, error, fieldErrors, clearError: () => setError(null) };
}

export function FormActions({ pending, submitLabel, onCancel, error }: { pending: boolean; submitLabel: string; onCancel: () => void; error?: string | null }) {
  return (
    <div className="grid gap-3 md:col-span-2">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** "3 projects · 2 templates" from non-zero counts. */
export function usage(parts: [number, string][]) {
  const s = parts.filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}${n === 1 ? "" : "s"}`);
  return s.length ? s.join(" · ") : "Not used yet";
}
