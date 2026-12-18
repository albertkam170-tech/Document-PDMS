"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { humanize } from "@/lib/utils";
import { useDepartments } from "./pickers";
import { PROJECT_STATUSES } from "./status";
import type { Ref } from "./types";

export const PORTFOLIO_KEYS = ["departmentId", "categoryId", "status"] as const;
export type PortfolioFilter = Partial<Record<(typeof PORTFOLIO_KEYS)[number], string>>;

/**
 * Portfolio filters live in the URL, so a filtered dashboard or report can be
 * bookmarked or shared, and every chart and table below reads the same slice.
 */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ""])) as Record<K, string>;
  const set = (patch: Partial<Record<string, string>>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch) as [string, string | undefined][]) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const s = next.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  const active = keys.some((k) => values[k]);
  return { values, set, active, clear: () => set(Object.fromEntries(keys.map((k) => [k, ""])) as Partial<Record<K, string>>) };
}

/** Department, project category and project status, in one row above the content they scope. */
export function PortfolioFilters({ values, set, active, clear }: ReturnType<typeof useUrlFilters<(typeof PORTFOLIO_KEYS)[number]>>) {
  const departments = useDepartments();
  const categories = useQuery({ queryKey: ["project-categories"], queryFn: async () => (await api.get<Ref[]>("/project-categories")).data, staleTime: 5 * 60_000 });
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
      <Select aria-label="Department" className="w-48" value={values.departmentId} onChange={(e) => set({ departmentId: e.target.value })}>
        <option value="">All departments</option>
        {departments.data?.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </Select>
      <Select aria-label="Project category" className="w-48" value={values.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
        <option value="">All categories</option>
        {categories.data?.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <Select aria-label="Project status" className="w-44" value={values.status} onChange={(e) => set({ status: e.target.value })}>
        <option value="">All statuses</option>
        {PROJECT_STATUSES.map((s) => (
          <option key={s} value={s}>
            {humanize(s)}
          </option>
        ))}
      </Select>
      {active ? (
        <button type="button" onClick={clear} className="text-sm text-primary hover:underline">
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
