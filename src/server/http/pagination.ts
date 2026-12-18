import { z } from "zod";
import { badRequest } from "./errors";
import type { PageMeta } from "./response";

const MAX_PAGE_SIZE = 100;

const base = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
});

export type SortSpec<S extends string> = Partial<Record<S, "asc" | "desc">>;

export type ListQuery<S extends string> = {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
  q?: string;
  orderBy: SortSpec<S>[];
};

/**
 * Parses `page`, `pageSize`, `sort=field:dir,field2:dir` and `q`.
 * Only whitelisted fields can be sorted on, so clients cannot sort on columns
 * that are unindexed or not meant to be exposed.
 */
export function parseListQuery<S extends string>(
  params: URLSearchParams,
  opts: { sortable: readonly S[]; defaultSort: SortSpec<S> | SortSpec<S>[] },
): ListQuery<S> {
  const raw = base.parse({
    page: params.get("page") ?? undefined,
    pageSize: params.get("pageSize") ?? undefined,
    sort: params.get("sort") ?? undefined,
    q: params.get("q") || undefined,
  });

  let orderBy: SortSpec<S>[] = Array.isArray(opts.defaultSort) ? opts.defaultSort : [opts.defaultSort];
  if (raw.sort) {
    orderBy = raw.sort.split(",").map((part) => {
      const [field, dirRaw = "asc"] = part.split(":");
      const dir = dirRaw.toLowerCase();
      if (!field || !(opts.sortable as readonly string[]).includes(field) || (dir !== "asc" && dir !== "desc")) {
        throw badRequest(`Invalid sort "${part}". Sortable fields: ${opts.sortable.join(", ")}`);
      }
      return { [field]: dir } as SortSpec<S>;
    });
  }

  return {
    page: raw.page,
    pageSize: raw.pageSize,
    skip: (raw.page - 1) * raw.pageSize,
    take: raw.pageSize,
    q: raw.q,
    orderBy,
  };
}

export const pageMeta = (q: { page: number; pageSize: number }, total: number): PageMeta => ({
  page: q.page,
  pageSize: q.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
});

/** `?status=A,B` → ["A","B"]; undefined when absent. */
export const csvParam = (params: URLSearchParams, key: string) => {
  const v = params.get(key);
  return v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
};

export const boolParam = (params: URLSearchParams, key: string) => {
  const v = params.get(key);
  if (v === null || v === "") return undefined;
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  throw badRequest(`Query parameter "${key}" must be true or false`);
};
