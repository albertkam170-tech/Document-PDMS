"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, Plus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { cn, formatDate } from "@/lib/utils";
import { applyFieldErrors, ErrorMessage, errorText, Spinner } from "./common";
import { DocStatus, Progress, StageStatus } from "./status";
import type { DocumentCategory, DocumentMap as Map, MapStage, Tone } from "./types";

const BORDER: Record<Tone, string> = {
  green: "border-l-green-600",
  blue: "border-l-blue-600",
  yellow: "border-l-yellow-500",
  red: "border-l-red-600",
  gray: "border-l-slate-400",
  orange: "border-l-orange-500",
};

const LEGEND: { tone: Tone; label: string }[] = [
  { tone: "green", label: "Approved" },
  { tone: "blue", label: "Submitted / under review" },
  { tone: "yellow", label: "Pending / draft" },
  { tone: "red", label: "Overdue / rejected" },
  { tone: "orange", label: "Revision required" },
  { tone: "gray", label: "Not started" },
];

const SWATCH: Record<Tone, string> = {
  green: "bg-green-600",
  blue: "bg-blue-600",
  yellow: "bg-yellow-500",
  red: "bg-red-600",
  gray: "bg-slate-400",
  orange: "bg-orange-500",
};

function Counts({ s }: { s: MapStage["summary"] }) {
  const items: [string, number, string][] = [
    ["Approved", s.approved, "text-green-700 dark:text-green-400"],
    ["Submitted", s.submitted, "text-blue-700 dark:text-blue-400"],
    ["Pending", s.pending, "text-yellow-700 dark:text-yellow-400"],
    ["Overdue", s.overdue, "text-red-700 dark:text-red-400"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
      {items.map(([label, n, color]) => (
        <div key={label} className="flex items-baseline justify-between gap-1">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className={cn("font-semibold tabular-nums", n ? color : "text-muted-foreground")}>{n}</dd>
        </div>
      ))}
    </dl>
  );
}

const addSchema = z.object({
  documentCategoryId: z.string().min(1, "Choose a category"),
  name: z.string().trim().min(2, "At least 2 characters").max(250),
  dueDate: z.string(),
});

function AddDocument({ projectId, stage, onDone }: { projectId: string; stage: MapStage; onDone: () => void }) {
  const qc = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const categories = useQuery({
    queryKey: ["document-categories", stage.lifecycleStage.code],
    queryFn: async () => (await api.get<DocumentCategory[]>(`/document-categories?stage=${stage.lifecycleStage.code}`)).data,
  });
  const form = useForm<z.infer<typeof addSchema>>({ resolver: zodResolver(addSchema), defaultValues: { documentCategoryId: "", name: "", dueDate: "" } });
  const { errors } = form.formState;
  const save = useMutation({
    mutationFn: (v: z.infer<typeof addSchema>) => api.post("/documents", { projectId, ...v, dueDate: v.dueDate || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["document-map", projectId] });
      qc.invalidateQueries({ queryKey: ["documents"] });
      onDone();
    },
    onError: (e) => {
      applyFieldErrors(e, form.setError as never);
      setServerError(errorText(e, "Could not add the document."));
    },
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Add document to {stage.lifecycleStage.name}</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onDone}>
          <X />
        </Button>
      </CardHeader>
      <CardContent>
        <form noValidate className="grid gap-4 md:grid-cols-3" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
          <Field label="Category" htmlFor="ad-cat" error={errors.documentCategoryId?.message}>
            <Select
              id="ad-cat"
              {...form.register("documentCategoryId", {
                onChange: (e) => {
                  const c = categories.data?.find((x) => x.id === e.target.value);
                  if (c && !form.getValues("name")) form.setValue("name", c.name);
                },
              })}
              aria-invalid={!!errors.documentCategoryId}
            >
              <option value="">Choose…</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Document name" htmlFor="ad-name" error={errors.name?.message}>
            <Input id="ad-name" {...form.register("name")} aria-invalid={!!errors.name} />
          </Field>
          <Field label="Due date" htmlFor="ad-due">
            <Input id="ad-due" type="date" {...form.register("dueDate")} />
          </Field>
          {serverError ? (
            <p role="alert" className="text-sm text-destructive md:col-span-3">
              {serverError}
            </p>
          ) : null}
          <div className="flex gap-2 md:col-span-3">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : null}
              Add document
            </Button>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * Lifecycle document matrix (spec §14): seven stage columns, each with its
 * counts, completion and documents coloured by status.
 */
export function DocumentMapView({ projectId }: { projectId: string }) {
  const { can } = useCurrentUser();
  const [adding, setAdding] = useState<MapStage | null>(null);
  const map = useQuery({
    queryKey: ["document-map", projectId],
    queryFn: async () => (await api.get<Map>(`/projects/${projectId}/document-map`)).data,
  });

  if (map.isLoading) return <Spinner />;
  if (map.isError || !map.data) return <ErrorMessage error={map.error} fallback="Could not load the document map." />;
  const { overall, stages, asOf } = map.data;

  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="grid gap-4 pt-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="grid gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">Overall document completion</p>
              <p className="text-sm text-muted-foreground">
                {overall.approved} of {overall.required} required documents approved · as of {formatDate(asOf)}
              </p>
            </div>
            <Progress value={overall.completionPct} />
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Status colours">
            {LEGEND.map((l) => (
              <li key={l.tone} className="flex items-center gap-1.5">
                <span className={cn("size-2.5 rounded-sm", SWATCH[l.tone])} aria-hidden />
                {l.label}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {adding ? <AddDocument key={adding.id} projectId={projectId} stage={adding} onDone={() => setAdding(null)} /> : null}

      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[1400px] grid-cols-7 gap-3">
          {stages.map((s) => (
            <section key={s.id} aria-label={s.lifecycleStage.name} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
              <header className="grid gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">Stage {String(s.lifecycleStage.sequence).padStart(2, "0")}</p>
                    <h3 className="font-semibold">{s.lifecycleStage.name}</h3>
                  </div>
                  <StageStatus status={s.status} />
                </div>
                <Progress value={s.summary.completionPct} />
                <Counts s={s.summary} />
              </header>
              <ul className="grid gap-2">
                {s.documents.length === 0 ? <li className="text-sm text-muted-foreground">No documents.</li> : null}
                {s.documents.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/documents/${d.id}`}
                      className={cn("grid gap-1 rounded-md border border-l-4 border-border p-2 text-sm hover:bg-muted/60", BORDER[d.color])}
                    >
                      <span className="font-semibold leading-snug">{d.name}</span>
                      <span className="text-xs text-muted-foreground">{d.documentNumber}</span>
                      <span className="flex flex-wrap items-center justify-between gap-1">
                        <DocStatus status={d.status} />
                        <span className="text-xs text-muted-foreground">{d.dueDate ? `Due ${formatDate(d.dueDate)}` : "No due date"}</span>
                      </span>
                      {d.currentVersionNo ? (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <FileText className="size-3" aria-hidden /> v{d.currentVersionNo}
                          {d.isRequired ? "" : " · optional"}
                        </span>
                      ) : !d.isRequired ? (
                        <span className="text-xs text-muted-foreground">Optional</span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
              {can("document:create") ? (
                <Button variant="ghost" size="sm" className="mt-auto justify-start" onClick={() => setAdding(s)}>
                  <Plus /> Add document
                </Button>
              ) : null}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
