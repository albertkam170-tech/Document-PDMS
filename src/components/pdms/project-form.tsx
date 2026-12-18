"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api } from "@/lib/api-client";
import { humanize } from "@/lib/utils";
import { applyFieldErrors, errorText } from "./common";
import { UserPicker, useDepartments } from "./pickers";
import { HEALTH, PRIORITIES, PROJECT_STATUSES } from "./status";
import type { Project, Ref } from "./types";

const day = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Use a valid date");

const schema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "At least 2 characters")
      .max(40)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "Letters, digits, dash and underscore"),
    name: z.string().trim().min(3, "At least 3 characters").max(250),
    categoryId: z.string(),
    templateId: z.string(),
    departmentId: z.string(),
    managerId: z.string().min(1, "Choose the project manager"),
    sponsorId: z.string(),
    priority: z.string(),
    status: z.string(),
    health: z.string(),
    plannedStart: day,
    plannedEnd: day,
    actualStart: day,
    actualEnd: day,
    budgetAmount: z.string().regex(/^\d*(\.\d{0,2})?$/, "Enter an amount, e.g. 150000000"),
    currency: z.string().trim().length(3, "3-letter code, e.g. IDR"),
    telegramChatId: z
      .string()
      .trim()
      .regex(/^(-?\d+|@\w+)?$/, "A numeric chat ID (groups start with -) or @channelname"),
    description: z.string(),
    objectives: z.string(),
    businessJustification: z.string(),
  })
  .refine((v) => !v.plannedStart || !v.plannedEnd || v.plannedEnd >= v.plannedStart, {
    message: "Must be on or after the planned start",
    path: ["plannedEnd"],
  });
type Values = z.infer<typeof schema>;

type Template = Ref & { documentCount: number; category: { id: string } | null };

const nul = (s: string) => (s.trim() ? s.trim() : null);

export function ProjectForm({ project, onSaved, onCancel }: { project?: Project; onSaved: (p: Project) => void; onCancel: () => void }) {
  const editing = !!project;
  const qc = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const categories = useQuery({ queryKey: ["project-categories"], queryFn: async () => (await api.get<Ref[]>("/project-categories")).data });
  const templates = useQuery({
    queryKey: ["project-templates"],
    queryFn: async () => (await api.get<Template[]>("/project-templates")).data,
    enabled: !editing,
  });
  const departments = useDepartments();

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: project?.code ?? "",
      name: project?.name ?? "",
      categoryId: project?.category?.id ?? "",
      templateId: "",
      departmentId: project?.department?.id ?? "",
      managerId: project?.manager?.id ?? "",
      sponsorId: project?.sponsor?.id ?? "",
      priority: project?.priority ?? "MEDIUM",
      status: project?.status ?? "PLANNING",
      health: project?.health ?? "GREEN",
      plannedStart: project?.plannedStart ?? "",
      plannedEnd: project?.plannedEnd ?? "",
      actualStart: project?.actualStart ?? "",
      actualEnd: project?.actualEnd ?? "",
      budgetAmount: project ? String(Number(project.budgetAmount)) : "",
      currency: project?.currency ?? "IDR",
      telegramChatId: project?.telegramChatId ?? "",
      description: project?.description ?? "",
      objectives: project?.objectives ?? "",
      businessJustification: project?.businessJustification ?? "",
    },
  });
  const { errors } = form.formState;

  const save = useMutation({
    mutationFn: async (v: Values) => {
      const common = {
        name: v.name,
        categoryId: nul(v.categoryId),
        departmentId: nul(v.departmentId),
        managerId: v.managerId,
        sponsorId: nul(v.sponsorId),
        priority: v.priority,
        plannedStart: nul(v.plannedStart),
        plannedEnd: nul(v.plannedEnd),
        budgetAmount: Number(v.budgetAmount || 0),
        currency: v.currency.toUpperCase(),
        telegramChatId: nul(v.telegramChatId),
        description: nul(v.description),
        objectives: nul(v.objectives),
        businessJustification: nul(v.businessJustification),
      };
      if (editing) {
        const body = { ...common, status: v.status, health: v.health, actualStart: nul(v.actualStart), actualEnd: nul(v.actualEnd) };
        return (await api.put<Project>(`/projects/${project.id}`, body)).data;
      }
      return (await api.post<Project>("/projects", { ...common, code: v.code, templateId: nul(v.templateId) })).data;
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["project", p.id] });
      onSaved(p);
    },
    onError: (e) => {
      applyFieldErrors(e, form.setError as never);
      setServerError(errorText(e, "Could not save the project."));
    },
  });

  const templateId = useWatch({ control: form.control, name: "templateId" });
  const selectedTemplate = templates.data?.find((t) => t.id === templateId);

  return (
    <form
      noValidate
      className="grid gap-4 md:grid-cols-2"
      onSubmit={form.handleSubmit((v) => {
        setServerError(null);
        save.mutate(v);
      })}
    >
      {!editing ? (
        <Field label="Project code" htmlFor="p-code" error={errors.code?.message}>
          <Input id="p-code" placeholder="e.g. ERP-2027" className="uppercase" {...form.register("code")} aria-invalid={!!errors.code} />
        </Field>
      ) : null}
      <Field label="Project name" htmlFor="p-name" error={errors.name?.message}>
        <Input id="p-name" {...form.register("name")} aria-invalid={!!errors.name} />
      </Field>

      <Field label="Category" htmlFor="p-category">
        <Select id="p-category" {...form.register("categoryId")}>
          <option value="">—</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      {!editing ? (
        <Field label="Document template" htmlFor="p-template">
          <Select id="p-template" {...form.register("templateId")}>
            <option value="">No template (add documents later)</option>
            {templates.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground">
            {selectedTemplate
              ? `Creates ${selectedTemplate.documentCount} required documents across the lifecycle stages, dated from the planned start.`
              : "Stages are always created; a template also creates the required documents."}
          </p>
        </Field>
      ) : null}
      <Field label="Department" htmlFor="p-department">
        <Select id="p-department" {...form.register("departmentId")}>
          <option value="">—</option>
          {departments.data?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Priority" htmlFor="p-priority">
        <Select id="p-priority" {...form.register("priority")}>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {humanize(p)}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Project manager" htmlFor="p-manager" error={errors.managerId?.message}>
        <Controller
          control={form.control}
          name="managerId"
          render={({ field }) => (
            <UserPicker id="p-manager" value={field.value} onChange={field.onChange} current={project?.manager} allowEmpty={false} invalid={!!errors.managerId} />
          )}
        />
      </Field>
      <Field label="Project sponsor" htmlFor="p-sponsor">
        <Controller
          control={form.control}
          name="sponsorId"
          render={({ field }) => <UserPicker id="p-sponsor" value={field.value} onChange={field.onChange} current={project?.sponsor} />}
        />
      </Field>

      {editing ? (
        <>
          <Field label="Status" htmlFor="p-status">
            <Select id="p-status" {...form.register("status")}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Health" htmlFor="p-health">
            <Select id="p-health" {...form.register("health")}>
              {HEALTH.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </Field>
        </>
      ) : null}

      <Field label="Planned start" htmlFor="p-ps" error={errors.plannedStart?.message}>
        <Input id="p-ps" type="date" {...form.register("plannedStart")} />
      </Field>
      <Field label="Planned end" htmlFor="p-pe" error={errors.plannedEnd?.message}>
        <Input id="p-pe" type="date" {...form.register("plannedEnd")} aria-invalid={!!errors.plannedEnd} />
      </Field>
      {editing ? (
        <>
          <Field label="Actual start" htmlFor="p-as">
            <Input id="p-as" type="date" {...form.register("actualStart")} />
          </Field>
          <Field label="Actual end" htmlFor="p-ae">
            <Input id="p-ae" type="date" {...form.register("actualEnd")} />
          </Field>
        </>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <Field label="Budget" htmlFor="p-budget" error={errors.budgetAmount?.message}>
          <Input id="p-budget" inputMode="decimal" {...form.register("budgetAmount")} aria-invalid={!!errors.budgetAmount} />
        </Field>
        <Field label="Currency" htmlFor="p-currency" error={errors.currency?.message}>
          <Input id="p-currency" className="uppercase" maxLength={3} {...form.register("currency")} />
        </Field>
      </div>
      <Field label="Telegram group chat" htmlFor="p-telegram" error={errors.telegramChatId?.message} hint="Optional. Approval results and group reminders are posted here.">
        <Input id="p-telegram" placeholder="-1001234567890" {...form.register("telegramChatId")} aria-invalid={!!errors.telegramChatId} />
      </Field>

      <div className="md:col-span-2 grid gap-4">
        <Field label="Description" htmlFor="p-desc">
          <textarea id="p-desc" rows={3} className="rounded-md border border-input bg-card p-3 text-base sm:text-sm" {...form.register("description")} />
        </Field>
        <Field label="Objectives" htmlFor="p-obj">
          <textarea id="p-obj" rows={3} className="rounded-md border border-input bg-card p-3 text-base sm:text-sm" {...form.register("objectives")} />
        </Field>
        <Field label="Business justification" htmlFor="p-bj">
          <textarea id="p-bj" rows={3} className="rounded-md border border-input bg-card p-3 text-base sm:text-sm" {...form.register("businessJustification")} />
        </Field>
      </div>

      {serverError ? (
        <p role="alert" className="text-sm text-destructive md:col-span-2">
          {serverError}
        </p>
      ) : null}
      <div className="flex gap-2 md:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null}
          {editing ? "Save changes" : "Create project"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
