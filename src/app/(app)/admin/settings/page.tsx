"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, RotateCcw, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { AdminHeader, useAdminMutation } from "@/components/pdms/admin-kit";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils";

type Value = number | boolean | string;
type Param = {
  key: string;
  group: string;
  label: string;
  description: string;
  type: "int" | "bool" | "timezone";
  default: Value;
  min?: number;
  max?: number;
  unit?: string;
  value: Value;
  isDefault: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
};
type Data = { groups: { code: string; label: string; params: Param[] }[]; timeZones: string[] };

const shown = (p: Pick<Param, "type" | "unit">, v: Value) => (p.type === "bool" ? (v ? "On" : "Off") : `${v}${p.unit ? ` ${p.unit}` : ""}`);

export default function SystemParametersPage() {
  const { can } = useCurrentUser();
  const canEdit = can("config:configure");
  const data = useQuery({ queryKey: ["system-parameters"], queryFn: async () => (await api.get<Data>("/admin/system-parameters")).data });
  // key → edited value as typed; null = back to default.
  const [draft, setDraft] = useState<Record<string, string | boolean | null>>({});
  const save = useAdminMutation(() => api.put<Data>("/admin/system-parameters", { values: draft }), {
    invalidate: [["system-parameters"]],
    onSuccess: () => setDraft({}),
  });
  const dirty = Object.keys(draft).length > 0;
  const fe = save.fieldErrors;

  const edited = (p: Param): Value => {
    if (!(p.key in draft)) return p.value;
    const d = draft[p.key];
    return d === null ? p.default : (d as Value);
  };
  const setValue = (p: Param, v: string | boolean) =>
    setDraft((s) => {
      const next = { ...s };
      // Typing the stored value again means "no change".
      if (String(v) === String(p.value)) delete next[p.key];
      else next[p.key] = v;
      return next;
    });

  return (
    <div className="mx-auto grid max-w-4xl gap-5">
      <AdminHeader
        title="System parameters"
        description="Settings that change how the whole system behaves. Email and Telegram are set in Notification settings."
      />
      {data.isLoading ? (
        <Spinner />
      ) : data.isError ? (
        <ErrorMessage error={data.error} />
      ) : (
        <>
          {data.data!.groups.map((g) => (
            <Card key={g.code}>
              <CardHeader>
                <CardTitle>{g.label}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-5">
                {g.params.map((p) => {
                  const v = edited(p);
                  const id = `p-${p.key}`;
                  const changed = p.key in draft;
                  const resetting = draft[p.key] === null;
                  return (
                    <div key={p.key} className="grid gap-2 border-t border-border pt-4 first:border-0 first:pt-0 sm:grid-cols-[minmax(0,1fr)_220px] sm:gap-6">
                      <div className="grid gap-1">
                        <label htmlFor={id} className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                          {p.label}
                          {resetting ? <Badge tone="yellow">Back to default on save</Badge> : changed ? <Badge tone="yellow">Changed</Badge> : p.isDefault ? <Badge>Default</Badge> : null}
                        </label>
                        <p className="text-sm text-muted-foreground">{p.description}</p>
                        <p className="text-xs text-muted-foreground">
                          Default {shown(p, p.default)}
                          {p.type === "int" ? ` · allowed ${p.min}–${p.max}` : ""}
                          {p.updatedAt ? ` · changed ${formatDateTime(p.updatedAt)}${p.updatedBy ? ` by ${p.updatedBy}` : ""}` : ""}
                        </p>
                        {fe[p.key] ? (
                          <p role="alert" className="text-sm text-destructive">
                            {fe[p.key]}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-start gap-1">
                        {p.type === "bool" ? (
                          <label className="flex h-10 items-center gap-2 text-sm">
                            <input id={id} type="checkbox" className="size-4" disabled={!canEdit} checked={Boolean(v)} onChange={(e) => setValue(p, e.target.checked)} />
                            {v ? "On" : "Off"}
                          </label>
                        ) : p.type === "timezone" ? (
                          <Select id={id} disabled={!canEdit} value={String(v)} onChange={(e) => setValue(p, e.target.value)} aria-invalid={!!fe[p.key]}>
                            {data.data!.timeZones.map((tz) => (
                              <option key={tz} value={tz}>
                                {tz}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <div className="flex items-center gap-2">
                            <Input
                              id={id}
                              type="number"
                              className="w-28"
                              min={p.min}
                              max={p.max}
                              disabled={!canEdit}
                              value={String(v)}
                              onChange={(e) => setValue(p, e.target.value)}
                              aria-invalid={!!fe[p.key]}
                            />
                            {p.unit ? <span className="text-sm text-muted-foreground">{p.unit}</span> : null}
                          </div>
                        )}
                        {canEdit && !p.isDefault && !resetting && String(p.value) !== String(p.default) ? (
                          <Button variant="ghost" size="icon" aria-label={`Reset ${p.label} to default`} title="Back to default" onClick={() => setDraft((s) => ({ ...s, [p.key]: null }))}>
                            <RotateCcw />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
          <p className="text-sm text-muted-foreground">
            Changes reach every server and the background worker within a minute. Every change is recorded in the{" "}
            <Link className="underline" href="/admin/audit?entityType=SystemConfiguration">
              audit trail
            </Link>
            .
          </p>
          {canEdit ? (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 py-3 backdrop-blur">
              <Button disabled={!dirty || save.isPending} onClick={() => save.mutate(undefined)}>
                {save.isPending ? <Loader2 className="animate-spin" /> : null}
                Save changes
              </Button>
              <Button variant="outline" disabled={!dirty} onClick={() => setDraft({})}>
                <Undo2 /> Discard
              </Button>
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {dirty ? `${Object.keys(draft).length} unsaved change${Object.keys(draft).length === 1 ? "" : "s"}` : save.isSuccess ? "Saved." : ""}
              </span>
              {save.error ? <p role="alert" className="w-full text-sm text-destructive">{save.error}</p> : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
