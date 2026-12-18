"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2, UserMinus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { formatDateTime, humanize } from "@/lib/utils";
import { ErrorMessage, errorText, Spinner } from "./common";
import { UserPicker } from "./pickers";
import type { Member, Stakeholder } from "./types";

const PROJECT_ROLES = ["PROJECT_MANAGER", "SPONSOR", "COORDINATOR", "DOCUMENT_CONTROLLER", "APPROVER", "MEMBER", "VIEWER"];

function Members({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("MEMBER");
  const key = ["members", projectId];
  const members = useQuery({ queryKey: key, queryFn: async () => (await api.get<Member[]>(`/projects/${projectId}/members`)).data });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const add = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/members`, { userId, projectRole: role }),
    onSuccess: () => {
      setUserId("");
      refresh();
    },
  });
  const changeRole = useMutation({
    mutationFn: (v: { id: string; projectRole: string }) => api.put(`/projects/${projectId}/members/${v.id}`, { projectRole: v.projectRole }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/projects/${projectId}/members/${id}`), onSuccess: refresh });
  const failure = add.error ?? changeRole.error ?? remove.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Members</CardTitle>
        <p className="text-sm text-muted-foreground">Only members (and users with access to all projects) can open this project.</p>
      </CardHeader>
      <CardContent className="grid gap-4">
        {canEdit ? (
          <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end">
            <Field label="Add person" htmlFor="m-user">
              <UserPicker id="m-user" value={userId} onChange={setUserId} allowEmpty={false} />
            </Field>
            <Field label="Project role" htmlFor="m-role">
              <Select id="m-role" value={role} onChange={(e) => setRole(e.target.value)}>
                {PROJECT_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {humanize(r)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button disabled={!userId || add.isPending} onClick={() => add.mutate()}>
              {add.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Add
            </Button>
          </div>
        ) : null}
        {failure ? <p className="text-sm text-destructive" role="alert">{errorText(failure)}</p> : null}
        {members.isLoading ? (
          <Spinner />
        ) : members.isError ? (
          <ErrorMessage error={members.error} />
        ) : (
          <ul className="divide-y divide-border">
            {members.data?.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold">{m.user.fullName}</p>
                  <p className="text-sm text-muted-foreground">
                    {m.user.email}
                    {m.user.department ? ` · ${m.user.department}` : ""} · joined {formatDateTime(m.joinedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canEdit ? (
                    <>
                      <Select
                        aria-label={`Role of ${m.user.fullName}`}
                        className="w-48"
                        value={m.projectRole}
                        onChange={(e) => changeRole.mutate({ id: m.id, projectRole: e.target.value })}
                      >
                        {PROJECT_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {humanize(r)}
                          </option>
                        ))}
                      </Select>
                      <Button variant="ghost" size="icon" aria-label={`Remove ${m.user.fullName}`} onClick={() => remove.mutate(m.id)}>
                        <UserMinus />
                      </Button>
                    </>
                  ) : (
                    <Badge tone="blue">{humanize(m.projectRole)}</Badge>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type SDraft = { id?: string; name: string; organization: string; roleTitle: string; influence: string; interest: string; notes: string };
const blank: SDraft = { name: "", organization: "", roleTitle: "", influence: "3", interest: "3", notes: "" };

function StakeholderForm({ projectId, draft, onDone }: { projectId: string; draft: SDraft; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState(draft);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: v.name,
        organization: v.organization || null,
        roleTitle: v.roleTitle || null,
        influence: Number(v.influence),
        interest: Number(v.interest),
        notes: v.notes || null,
      };
      return v.id ? api.put(`/projects/${projectId}/stakeholders/${v.id}`, body) : api.post(`/projects/${projectId}/stakeholders`, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stakeholders", projectId] });
      onDone();
    },
  });
  const set = (k: keyof SDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const scale = [1, 2, 3, 4, 5];
  return (
    <form
      className="grid gap-3 rounded-md border border-border p-3 md:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Name" htmlFor="s-name">
        <Input id="s-name" required minLength={2} value={v.name} onChange={set("name")} />
      </Field>
      <Field label="Organisation / unit" htmlFor="s-org">
        <Input id="s-org" value={v.organization} onChange={set("organization")} />
      </Field>
      <Field label="Role / title" htmlFor="s-role">
        <Input id="s-role" value={v.roleTitle} onChange={set("roleTitle")} />
      </Field>
      <Field label="Influence (1–5)" htmlFor="s-inf">
        <Select id="s-inf" value={v.influence} onChange={set("influence")}>
          {scale.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </Select>
      </Field>
      <Field label="Interest (1–5)" htmlFor="s-int">
        <Select id="s-int" value={v.interest} onChange={set("interest")}>
          {scale.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </Select>
      </Field>
      <Field label="Notes" htmlFor="s-notes">
        <Input id="s-notes" value={v.notes} onChange={set("notes")} />
      </Field>
      {save.isError ? <p className="text-sm text-destructive md:col-span-3" role="alert">{errorText(save.error)}</p> : null}
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null} {v.id ? "Save" : "Add stakeholder"}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const STRATEGY_TONE = { MANAGE_CLOSELY: "red", KEEP_SATISFIED: "orange", KEEP_INFORMED: "blue", MONITOR: "gray" } as const;

function Stakeholders({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<SDraft | null>(null);
  const list = useQuery({ queryKey: ["stakeholders", projectId], queryFn: async () => (await api.get<Stakeholder[]>(`/projects/${projectId}/stakeholders`)).data });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/projects/${projectId}/stakeholders/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stakeholders", projectId] }),
  });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>Stakeholder map</CardTitle>
          <p className="text-sm text-muted-foreground">Strategy follows the power/interest grid: 4–5 counts as high.</p>
        </div>
        {canEdit && !editing ? (
          <Button size="sm" variant="outline" onClick={() => setEditing(blank)}>
            <Plus /> Add stakeholder
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-3">
        {editing ? <StakeholderForm key={editing.id ?? "new"} projectId={projectId} draft={editing} onDone={() => setEditing(null)} /> : null}
        {remove.isError ? <p className="text-sm text-destructive" role="alert">{errorText(remove.error)}</p> : null}
        {list.isLoading ? (
          <Spinner />
        ) : list.isError ? (
          <ErrorMessage error={list.error} />
        ) : !list.data?.length ? (
          <p className="text-sm text-muted-foreground">No stakeholders recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="border-b border-border text-left text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Stakeholder</th>
                  <th className="py-2 pr-3 font-semibold">Influence</th>
                  <th className="py-2 pr-3 font-semibold">Interest</th>
                  <th className="py-2 pr-3 font-semibold">Strategy</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {list.data.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0">
                    <td className="py-3 pr-3">
                      <p className="font-semibold">{s.name}</p>
                      <p className="text-muted-foreground">{[s.roleTitle, s.organization].filter(Boolean).join(" · ") || "—"}</p>
                    </td>
                    <td className="py-3 pr-3 tabular-nums">{s.influence}</td>
                    <td className="py-3 pr-3 tabular-nums">{s.interest}</td>
                    <td className="py-3 pr-3">
                      <Badge tone={STRATEGY_TONE[s.strategy as keyof typeof STRATEGY_TONE] ?? "gray"}>{humanize(s.strategy)}</Badge>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {canEdit ? (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${s.name}`}
                            onClick={() =>
                              setEditing({
                                id: s.id,
                                name: s.name,
                                organization: s.organization ?? "",
                                roleTitle: s.roleTitle ?? "",
                                influence: String(s.influence),
                                interest: String(s.interest),
                                notes: s.notes ?? "",
                              })
                            }
                          >
                            <Pencil />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`Remove ${s.name}`} onClick={() => remove.mutate(s.id)}>
                            <Trash2 />
                          </Button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ProjectTeam({ projectId }: { projectId: string }) {
  const { can } = useCurrentUser();
  return (
    <div className="grid gap-4">
      <Members projectId={projectId} canEdit={can("project:edit")} />
      <Stakeholders projectId={projectId} canEdit={can("project:edit")} />
    </div>
  );
}
