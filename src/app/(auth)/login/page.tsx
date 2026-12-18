"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api-client";

const schema = z.object({
  identifier: z.string().trim().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
});
type Values = z.infer<typeof schema>;

/** Only allow redirects to paths on this site. */
const safeNext = (v: string | null) => (v && v.startsWith("/") && !v.startsWith("//") ? v : "/dashboard");

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { identifier: "", password: "" } });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const { data } = await api.post("/auth/login", values);
      qc.setQueryData(["auth", "me"], data);
      router.replace(safeNext(params.get("next")));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Cannot reach the server. Try again.");
    }
  });

  const { errors, isSubmitting } = form.formState;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <Field label="Email or username" htmlFor="identifier" error={errors.identifier?.message}>
        <Input id="identifier" autoComplete="username" autoFocus aria-invalid={!!errors.identifier} {...form.register("identifier")} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message}>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...form.register("password")} />
      </Field>
      {error ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="animate-spin" /> : null}
        Sign in
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2 font-bold text-white">
          <span className="grid size-8 place-items-center rounded-md bg-primary text-sm">P</span>
          PDMS
        </div>
        <div>
          <h1 className="text-4xl font-semibold leading-tight text-white">Project Document Mapping &amp; Management</h1>
          <p className="mt-4 max-w-md text-slate-300">
            One place for every project document, from initiation to closure, with approvals and reminders built in.
          </p>
          <ol className="mt-8 flex flex-wrap gap-2 text-xs">
            {["Initiation", "Scope", "Schedule", "Cost", "Risk", "Tracking", "Closure"].map((s) => (
              <li key={s} className="rounded-full border border-white/15 px-3 py-1">
                {s}
              </li>
            ))}
          </ol>
        </div>
        <p className="text-xs text-slate-500">Authorised users only. Activity is logged.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className="text-xl">Sign in</CardTitle>
            <p className="text-sm text-muted-foreground">Use your PDMS account.</p>
          </CardHeader>
          <CardContent>
            <Suspense>
              <LoginForm />
            </Suspense>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
