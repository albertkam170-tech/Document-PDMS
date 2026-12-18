"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { ErrorMessage, Spinner } from "./common";
import type { Project } from "./types";

/**
 * Wrapper for the cross-project pages (Schedule, Budget, Risks): pick one of
 * the projects you can access, then show that project's view. The choice is
 * kept per page in sessionStorage.
 */
export function ProjectScopedPage({ title, description, storageKey, children }: { title: string; description: string; storageKey: string; children: (p: Project) => ReactNode }) {
  const projects = useQuery({ queryKey: ["projects", "options"], queryFn: async () => (await api.get<Project[]>("/projects?pageSize=100&sort=code:asc")).data });
  const [chosen, setChosen] = useState<string | null>(() => (typeof window === "undefined" ? null : sessionStorage.getItem(storageKey)));
  const list = projects.data ?? [];
  const current = list.find((p) => p.id === chosen) ?? list.find((p) => p.status === "ACTIVE") ?? list[0];

  return (
    <div className="mx-auto grid max-w-[1600px] gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-muted-foreground">{description}</p>
        </div>
        {list.length ? (
          <Select
            aria-label="Project"
            className="w-80"
            value={current?.id ?? ""}
            onChange={(e) => {
              setChosen(e.target.value);
              sessionStorage.setItem(storageKey, e.target.value);
            }}
          >
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </Select>
        ) : null}
      </div>
      {projects.isLoading ? (
        <Spinner />
      ) : projects.isError ? (
        <ErrorMessage error={projects.error} />
      ) : !current ? (
        <Card>
          <CardContent className="pt-5 text-muted-foreground">
            You have no projects yet. <Link href="/projects" className="text-primary hover:underline">Go to Projects</Link>.
          </CardContent>
        </Card>
      ) : (
        <>
          <p className="text-sm">
            <Link href={`/projects/${current.id}`} className="font-semibold text-primary hover:underline">
              {current.code} · {current.name}
            </Link>
          </p>
          <div key={current.id}>{children(current)}</div>
        </>
      )}
    </div>
  );
}
