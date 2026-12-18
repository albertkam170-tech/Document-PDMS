"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Eye, Loader2, Pencil, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ErrorMessage, errorText, Spinner } from "@/components/pdms/common";
import { UserPicker, useDepartments } from "@/components/pdms/pickers";
import { DocStatus } from "@/components/pdms/status";
import { ApprovalPanel } from "@/components/pdms/workflow";
import type { DocumentDetail } from "@/components/pdms/types";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api } from "@/lib/api-client";
import { formatBytes, formatDate, formatDateTime, humanize } from "@/lib/utils";

const ACTION_LABEL: Record<string, string> = {
  SUBMIT: "Submitted",
  APPROVE: "Approved",
  REJECT: "Rejected",
  REVISION: "Revision requested",
  DELEGATE: "Delegated",
  WITHDRAW: "Withdrawn",
  COMMENT: "Comment",
  ESCALATE: "Escalated",
};

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function EditForm({ doc, onDone }: { doc: DocumentDetail; onDone: () => void }) {
  const qc = useQueryClient();
  const departments = useDepartments();
  const [v, setV] = useState({
    name: doc.name,
    description: doc.description ?? "",
    ownerId: doc.owner?.id ?? "",
    departmentId: doc.department?.id ?? "",
    dueDate: doc.dueDate ?? "",
    isRequired: doc.isRequired,
    remarks: doc.remarks ?? "",
  });
  const save = useMutation({
    mutationFn: () =>
      api.put(`/documents/${doc.id}`, {
        name: v.name,
        description: v.description || null,
        ownerId: v.ownerId || null,
        departmentId: v.departmentId || null,
        dueDate: v.dueDate || null,
        isRequired: v.isRequired,
        remarks: v.remarks || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["document", doc.id] });
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["document-map", doc.project.id] });
      onDone();
    },
  });
  const area = "rounded-md border border-input bg-card p-3 text-base sm:text-sm";

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Document name" htmlFor="d-name">
        <Input id="d-name" required minLength={2} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <Field label="Due date" htmlFor="d-due">
        <Input id="d-due" type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} />
      </Field>
      <Field label="Document owner" htmlFor="d-owner">
        <UserPicker id="d-owner" value={v.ownerId} onChange={(ownerId) => setV({ ...v, ownerId })} current={doc.owner} />
      </Field>
      <Field label="Responsible department" htmlFor="d-dept">
        <Select id="d-dept" value={v.departmentId} onChange={(e) => setV({ ...v, departmentId: e.target.value })}>
          <option value="">—</option>
          {departments.data?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Description" htmlFor="d-desc">
        <textarea id="d-desc" rows={3} className={area} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Field>
      <Field label="Remarks" htmlFor="d-rem">
        <textarea id="d-rem" rows={3} className={area} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="size-4" checked={v.isRequired} onChange={(e) => setV({ ...v, isRequired: e.target.checked })} />
        Required for stage completion
      </label>
      {save.isError ? <p className="text-sm text-destructive md:col-span-2" role="alert">{errorText(save.error)}</p> : null}
      <div className="flex gap-2 md:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null} Save changes
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function UploadCard({ doc }: { doc: DocumentDetail }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const accept = doc.allowedExtensions;

  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append("file", file!);
      if (note.trim()) form.append("changeNote", note.trim());
      return api.upload(`/documents/${doc.id}/upload`, form);
    },
    onSuccess: () => {
      setFile(null);
      setNote("");
      if (fileRef.current) fileRef.current.value = "";
      qc.invalidateQueries({ queryKey: ["document", doc.id] });
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["document-map", doc.project.id] });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload {doc.currentVersionNo ? `version ${doc.currentVersionNo + 1}` : "the first version"}</CardTitle>
        <p className="text-sm text-muted-foreground">
          Allowed: {accept.replaceAll(",", ", ")} · up to {doc.maxFileSizeMb} MB. Earlier versions are kept.
        </p>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!file) return setClientError("Choose a file first.");
            if (file.size > doc.maxFileSizeMb * 1024 * 1024) return setClientError(`The file is larger than ${doc.maxFileSizeMb} MB.`);
            setClientError(null);
            upload.mutate();
          }}
        >
          <Field label="File" htmlFor="up-file">
            <Input id="up-file" ref={fileRef} type="file" accept={accept} className="pt-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Change note" htmlFor="up-note">
            <Input id="up-note" maxLength={1000} placeholder="What changed in this version?" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {clientError || upload.isError ? (
            <p className="text-sm text-destructive" role="alert">
              {clientError ?? errorText(upload.error, "Upload failed.")}
            </p>
          ) : null}
          {upload.isSuccess ? <p className="text-sm text-green-700 dark:text-green-400" role="status">Uploaded.</p> : null}
          <Button type="submit" className="w-fit" disabled={upload.isPending}>
            {upload.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Upload
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

type BlankForm = { id: string; name: string; version: string };

/** Blank forms (Administration › Lifecycle & documents) for this document category; hidden when there are none. */
function BlankForms({ categoryId }: { categoryId: string }) {
  const forms = useQuery({
    queryKey: ["document-templates", categoryId],
    queryFn: async () => (await api.get<BlankForm[]>(`/document-templates?documentCategoryId=${categoryId}`)).data,
    staleTime: 5 * 60_000,
  });
  if (!forms.data?.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Blank forms</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        {forms.data.map((t) => (
          <a key={t.id} href={`/api/v1/document-templates/${t.id}/download`} className="flex items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">
            <Download className="size-4" aria-hidden /> {t.name} <span className="font-normal text-muted-foreground">v{t.version}</span>
          </a>
        ))}
      </CardContent>
    </Card>
  );
}

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ["document", id], queryFn: async () => (await api.get<DocumentDetail>(`/documents/${id}`)).data });
  const remove = useMutation({
    mutationFn: () => api.del(`/documents/${id}`),
    onSuccess: () => router.push(doc.data ? `/projects/${doc.data.project.id}` : "/documents"),
  });

  if (doc.isLoading) return <Spinner />;
  if (doc.isError || !doc.data) {
    return (
      <div className="mx-auto grid max-w-3xl gap-3">
        <ErrorMessage error={doc.error} fallback="Could not load the document." />
        <Link href="/documents" className="text-primary hover:underline">
          Back to documents
        </Link>
      </div>
    );
  }
  const d = doc.data;
  const href = (versionId: string, inline: boolean) => `/api/v1/documents/${d.id}/versions/${versionId}/download${inline ? "?inline=1" : ""}`;

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <div className="grid gap-3">
        <Link href={`/projects/${d.project.id}`} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> {d.project.code} · {d.project.name}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <p className="text-sm font-semibold text-muted-foreground">{d.documentNumber}</p>
            <h1 className="text-2xl font-semibold">{d.name}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <DocStatus status={d.status} />
              <span className="text-muted-foreground">
                {d.stage.name} · {d.category.name}
                {d.isRequired ? "" : " · optional"}
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            {d.can.edit && !editing ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil /> Edit
              </Button>
            ) : null}
            {d.can.delete ? (
              <Button
                variant="outline"
                size="sm"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Delete ${d.documentNumber}? Its versions stay in storage and the audit trail.`)) remove.mutate();
                }}
              >
                <Trash2 /> Delete
              </Button>
            ) : null}
          </div>
        </div>
        {remove.isError ? <p className="text-sm text-destructive" role="alert">{errorText(remove.error)}</p> : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader>
              <CardTitle>{editing ? "Edit document" : "Document information"}</CardTitle>
            </CardHeader>
            <CardContent>
              {editing ? (
                <EditForm doc={d} onDone={() => setEditing(false)} />
              ) : (
                <div className="grid gap-5">
                  <dl className="grid gap-4 sm:grid-cols-3">
                    <Meta label="Owner">{d.owner?.fullName ?? "—"}</Meta>
                    <Meta label="Department">{d.department?.name ?? "—"}</Meta>
                    <Meta label="Due date">{formatDate(d.dueDate)}</Meta>
                    <Meta label="Current version">{d.currentVersionNo ? `v${d.currentVersionNo}` : "None yet"}</Meta>
                    <Meta label="Submitted">{formatDateTime(d.submittedAt)}</Meta>
                    <Meta label="Approved">{d.approvedAt ? `${formatDateTime(d.approvedAt)} by ${d.approvedBy?.fullName ?? "—"}` : "—"}</Meta>
                  </dl>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <h3 className="text-sm font-semibold text-muted-foreground">Description</h3>
                      <p className="whitespace-pre-wrap">{d.description || "—"}</p>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-muted-foreground">Remarks</h3>
                      <p className="whitespace-pre-wrap">{d.remarks || "—"}</p>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Version history</CardTitle>
            </CardHeader>
            <CardContent>
              {d.versions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No file has been uploaded yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {d.versions.map((v, i) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          v{v.versionNo} · <span className="break-all">{v.originalName}</span>
                          {i === 0 ? <Badge tone="green">Current</Badge> : null}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {formatBytes(v.sizeBytes)} · {v.uploadedBy.fullName} · {formatDateTime(v.uploadedAt)}
                        </p>
                        {v.changeNote ? <p className="text-sm">{v.changeNote}</p> : null}
                        <p className="font-mono text-xs text-muted-foreground" title="SHA-256 checksum">
                          SHA-256 {v.checksumSha256.slice(0, 16)}…
                        </p>
                      </div>
                      {d.can.download ? (
                        <div className="flex gap-2">
                          {v.previewable ? (
                            <Button asChild variant="outline" size="sm">
                              <a href={href(v.id, true)} target="_blank" rel="noopener">
                                <Eye /> Preview
                              </a>
                            </Button>
                          ) : null}
                          <Button asChild variant="outline" size="sm">
                            <a href={href(v.id, false)}>
                              <Download /> Download
                            </a>
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <ApprovalPanel
            entityType="DOCUMENT"
            entityId={d.id}
            submitPath={`/documents/${d.id}/submit`}
            readOnly={d.storedStatus === "ARCHIVED"}
            onChanged={() => {
              qc.invalidateQueries({ queryKey: ["document", d.id] });
              qc.invalidateQueries({ queryKey: ["documents"] });
              qc.invalidateQueries({ queryKey: ["document-map", d.project.id] });
            }}
          />
          {d.can.upload ? (
            <UploadCard doc={d} />
          ) : (
            <Card>
              <CardContent className="pt-5 text-sm text-muted-foreground">
                {["SUBMITTED", "UNDER_REVIEW"].includes(d.storedStatus)
                  ? "The document is in review; new versions can be uploaded after the review ends."
                  : d.storedStatus === "ARCHIVED"
                    ? "Archived documents are read-only."
                    : "You do not have permission to upload versions of this document."}
              </CardContent>
            </Card>
          )}
          <BlankForms categoryId={d.category.id} />
          <Card>
            <CardHeader>
              <CardTitle>Approval history</CardTitle>
            </CardHeader>
            <CardContent>
              {d.approvals.length === 0 ? (
                <p className="text-sm text-muted-foreground">No approval activity yet.</p>
              ) : (
                <ol className="grid gap-3">
                  {d.approvals.map((a) => (
                    <li key={a.id} className="text-sm">
                      <p className="font-semibold">
                        {ACTION_LABEL[a.action] ?? humanize(a.action)} · {a.actor.fullName}
                        {a.levelNo ? ` (level ${a.levelNo})` : ""}
                      </p>
                      <p className="text-muted-foreground">
                        {formatDateTime(a.actedAt)}
                        {a.versionNo ? ` · v${a.versionNo}` : ""}
                      </p>
                      {a.comment ? <p>{a.comment}</p> : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
