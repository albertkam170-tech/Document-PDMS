"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, type PageMeta } from "@/lib/api-client";

export const errorText = (e: unknown, fallback = "Something went wrong. Try again.") => (e instanceof ApiError ? e.message : fallback);

export function ErrorMessage({ error, fallback }: { error: unknown; fallback?: string }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {errorText(error, fallback)}
    </p>
  );
}

export const Spinner = ({ label = "Loading" }: { label?: string }) => (
  <div className="flex justify-center py-8 text-muted-foreground" role="status">
    <Loader2 className="size-5 animate-spin" aria-hidden />
    <span className="sr-only">{label}</span>
  </div>
);

export function Pager({ meta, page, setPage, busy, noun }: { meta: PageMeta; page: number; setPage: (p: number) => void; busy?: boolean; noun: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>
        {meta.total} {noun}
        {meta.total === 1 ? "" : "s"} · page {meta.page} of {meta.totalPages}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>
          <ChevronLeft /> Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= meta.totalPages || busy} onClick={() => setPage(page + 1)}>
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

/** Applies field errors from a 400 response to a react-hook-form instance. */
export function applyFieldErrors(e: unknown, setError: (field: never, err: { message: string }) => void) {
  if (!(e instanceof ApiError)) return;
  for (const [field, msgs] of Object.entries(e.details?.fieldErrors ?? {})) {
    if (msgs[0]) setError(field as never, { message: msgs[0] });
  }
}
