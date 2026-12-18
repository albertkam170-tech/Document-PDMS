"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Search, X } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDebounced } from "@/hooks/use-debounced";
import { api, ApiError, qs, type PageMeta } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils";

type Role = { id: string; code: string; name: string };
type Department = { id: string; code: string; name: string };
type UserDto = {
  id: string;
  email: string;
  username: string;
  fullName: string;
  jobTitle: string | null;
  phone: string | null;
  telegramChatId: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  department: Department | null;
  roles: Role[];
};

const password = z
  .string()
  .min(10, "At least 10 characters")
  .regex(/[a-z]/, "Needs a lowercase letter")
  .regex(/[A-Z]/, "Needs an uppercase letter")
  .regex(/[0-9]/, "Needs a digit");

const formSchema = z.object({
  fullName: z.string().trim().min(2, "Required"),
  email: z.string().trim().email("Enter a valid email"),
  username: z
    .string()
    .trim()
    .min(3, "At least 3 characters")
    .regex(/^[a-zA-Z0-9._-]+$/, "Letters, digits, dot, dash, underscore"),
  jobTitle: z.string().trim().optional(),
  telegramChatId: z.string().trim().optional(),
  departmentId: z.string().optional(),
  roleIds: z.array(z.string()),
  isActive: z.boolean(),
  password: z.union([password, z.literal("")]),
});
type FormValues = z.infer<typeof formSchema>;

function UserForm({ editing, roles, departments, onDone }: { editing: UserDto | null; roles: Role[]; departments: Department[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: editing
      ? {
          fullName: editing.fullName,
          email: editing.email,
          username: editing.username,
          jobTitle: editing.jobTitle ?? "",
          telegramChatId: editing.telegramChatId ?? "",
          departmentId: editing.department?.id ?? "",
          roleIds: editing.roles.map((r) => r.id),
          isActive: editing.isActive,
          password: "",
        }
      : { fullName: "", email: "", username: "", jobTitle: "", telegramChatId: "", departmentId: "", roleIds: [], isActive: true, password: "" },
  });

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        fullName: v.fullName,
        email: v.email,
        username: v.username,
        jobTitle: v.jobTitle || null,
        telegramChatId: v.telegramChatId || null,
        departmentId: v.departmentId || null,
        roleIds: v.roleIds,
        isActive: v.isActive,
        ...(v.password ? { password: v.password } : {}),
      };
      return editing ? api.put(`/users/${editing.id}`, body) : api.post("/users", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users"] });
      onDone();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const fe = e.details?.fieldErrors ?? {};
        for (const [field, msgs] of Object.entries(fe)) form.setError(field as keyof FormValues, { message: msgs[0] });
        const field = (e.details as { field?: string } | undefined)?.field;
        if (field) form.setError(field as keyof FormValues, { message: e.message });
        setServerError(e.message);
      } else setServerError("Could not save. Try again.");
    },
  });

  const { errors } = form.formState;
  const onSubmit = form.handleSubmit((v) => {
    if (!editing && !v.password) {
      form.setError("password", { message: "Set an initial password" });
      return;
    }
    setServerError(null);
    save.mutate(v);
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{editing ? `Edit ${editing.fullName}` : "New user"}</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onDone}>
          <X />
        </Button>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4 md:grid-cols-2">
          <Field label="Full name" htmlFor="u-fullName" error={errors.fullName?.message}>
            <Input id="u-fullName" {...form.register("fullName")} aria-invalid={!!errors.fullName} />
          </Field>
          <Field label="Job title" htmlFor="u-jobTitle" error={errors.jobTitle?.message}>
            <Input id="u-jobTitle" {...form.register("jobTitle")} />
          </Field>
          <Field label="Email" htmlFor="u-email" error={errors.email?.message}>
            <Input id="u-email" type="email" autoComplete="off" {...form.register("email")} aria-invalid={!!errors.email} />
          </Field>
          <Field label="Username" htmlFor="u-username" error={errors.username?.message}>
            <Input id="u-username" autoComplete="off" {...form.register("username")} aria-invalid={!!errors.username} />
          </Field>
          <Field label="Department" htmlFor="u-department" error={errors.departmentId?.message}>
            <Select id="u-department" {...form.register("departmentId")}>
              <option value="">—</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Telegram chat ID" htmlFor="u-telegram" error={errors.telegramChatId?.message}>
            <Input id="u-telegram" {...form.register("telegramChatId")} />
          </Field>
          <Field
            label={editing ? "Reset password (leave empty to keep)" : "Initial password"}
            htmlFor="u-password"
            error={errors.password?.message}
          >
            <Input id="u-password" type="password" autoComplete="new-password" {...form.register("password")} aria-invalid={!!errors.password} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold">
            <input type="checkbox" className="size-4" {...form.register("isActive")} />
            Active
          </label>
          <fieldset className="md:col-span-2">
            <legend className="mb-2 text-sm font-semibold">Roles</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {roles.map((r) => (
                <label key={r.id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                  <input type="checkbox" className="size-4" value={r.id} {...form.register("roleIds")} />
                  {r.name}
                </label>
              ))}
            </div>
          </fieldset>
          {serverError ? (
            <p role="alert" className="text-sm text-destructive md:col-span-2">
              {serverError}
            </p>
          ) : null}
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : null}
              {editing ? "Save changes" : "Create user"}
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

export default function UsersPage() {
  const { can } = useCurrentUser();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<UserDto | null | "new">(null);
  const q = useDebounced(search);

  const users = useQuery({
    queryKey: ["users", { q, status, page }],
    queryFn: () => api.get<UserDto[]>(`/users${qs({ q, isActive: status, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
  const roles = useQuery({ queryKey: ["roles"], queryFn: async () => (await api.get<Role[]>("/roles")).data, enabled: can("role:view") });
  const departments = useQuery({ queryKey: ["departments"], queryFn: async () => (await api.get<Department[]>("/departments")).data });

  const meta: PageMeta | undefined = users.data?.meta;
  const rows = users.data?.data ?? [];

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Users</h1>
          <p className="text-muted-foreground">Accounts, departments and roles.</p>
        </div>
        {can("user:create") ? (
          <Button onClick={() => setEditing("new")}>
            <Plus /> New user
          </Button>
        ) : null}
      </div>

      {editing ? (
        <UserForm
          key={editing === "new" ? "new" : editing.id}
          editing={editing === "new" ? null : editing}
          roles={roles.data ?? []}
          departments={departments.data ?? []}
          onDone={() => setEditing(null)}
        />
      ) : null}

      <Card>
        <CardContent className="grid gap-4 pt-5">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search users"
                placeholder="Search name, email or username"
                className="pl-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <Select aria-label="Status" className="w-40" value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>
          </div>

          {users.isError ? (
            <p role="alert" className="text-destructive">
              {users.error instanceof ApiError ? users.error.message : "Could not load users."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="border-b border-border text-left text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Name</th>
                    <th className="py-2 pr-3 font-semibold">Department</th>
                    <th className="py-2 pr-3 font-semibold">Roles</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 pr-3 font-semibold">Last sign-in</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {users.isLoading ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        <Loader2 className="mx-auto size-5 animate-spin" />
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        No users match.
                      </td>
                    </tr>
                  ) : (
                    rows.map((u) => (
                      <tr key={u.id} className="border-b border-border last:border-0">
                        <td className="py-3 pr-3">
                          <p className="font-semibold">{u.fullName}</p>
                          <p className="text-muted-foreground">{u.email}</p>
                        </td>
                        <td className="py-3 pr-3">{u.department?.name ?? "—"}</td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap gap-1">
                            {u.roles.map((r) => (
                              <Badge key={r.id} tone="blue">
                                {r.name}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          {!u.isActive ? (
                            <Badge>Inactive</Badge>
                          ) : u.lockedUntil && new Date(u.lockedUntil) > new Date() ? (
                            <Badge tone="orange">Locked</Badge>
                          ) : (
                            <Badge tone="green">Active</Badge>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-muted-foreground">{formatDateTime(u.lastLoginAt)}</td>
                        <td className="py-3 text-right">
                          {can("user:edit") ? (
                            <Button variant="ghost" size="sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.fullName}`}>
                              <Pencil /> Edit
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {meta ? (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                {meta.total} user{meta.total === 1 ? "" : "s"} · page {meta.page} of {meta.totalPages}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1 || users.isFetching} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft /> Previous
                </Button>
                <Button variant="outline" size="sm" disabled={page >= meta.totalPages || users.isFetching} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight />
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
