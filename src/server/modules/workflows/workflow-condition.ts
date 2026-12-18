import { z } from "zod";

/**
 * Level conditions. A level whose condition evaluates false is skipped.
 *
 *   { "all": [ {...}, {...} ] }   every child true
 *   { "any": [ {...}, {...} ] }   at least one child true
 *   { "not": {...} }              negation
 *   { "field": "project.budgetAmount", "op": "gte", "value": 500000000 }
 *
 * Fields come from CONDITION_FIELDS only, so a definition cannot reference
 * data the engine does not provide. No "server-only": the designer UI imports
 * the field catalog.
 */

export const CONDITION_FIELDS = {
  "project.budgetAmount": { label: "Project budget", type: "number" },
  "project.priority": { label: "Project priority", type: "string" },
  "project.categoryCode": { label: "Project category code", type: "string" },
  "project.departmentCode": { label: "Project department code", type: "string" },
  "stage.code": { label: "Lifecycle stage code", type: "string" },
  "document.categoryCode": { label: "Document category code", type: "string" },
  "entity.amount": { label: "Amount (budget line, change cost)", type: "number" },
  "entity.scheduleDays": { label: "Schedule impact days (change request)", type: "number" },
  "entity.type": { label: "Entity type", type: "string" },
} as const;
export type ConditionField = keyof typeof CONDITION_FIELDS;

export const CONDITION_OPS = ["eq", "ne", "gt", "gte", "lt", "lte", "in", "nin", "exists"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { field: ConditionField; op: ConditionOp; value?: unknown };

const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);

const leaf = z
  .object({
    field: z.enum(Object.keys(CONDITION_FIELDS) as [ConditionField, ...ConditionField[]]),
    op: z.enum(CONDITION_OPS),
    value: z.union([scalar, z.array(scalar).max(50)]).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.op === "exists") return;
    if (c.value === undefined) ctx.addIssue({ code: "custom", message: `Operator ${c.op} needs a value` });
    const list = c.op === "in" || c.op === "nin";
    if (list !== Array.isArray(c.value)) {
      ctx.addIssue({ code: "custom", message: list ? `Operator ${c.op} needs a list of values` : `Operator ${c.op} needs a single value` });
    }
    if (["gt", "gte", "lt", "lte"].includes(c.op) && typeof c.value !== "number") {
      ctx.addIssue({ code: "custom", message: `Operator ${c.op} compares numbers` });
    }
  });

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(conditionSchema).min(1).max(20) }).strict(),
    z.object({ any: z.array(conditionSchema).min(1).max(20) }).strict(),
    z.object({ not: conditionSchema }).strict(),
    leaf,
  ]),
) as z.ZodType<Condition>;

export type ConditionContext = Partial<Record<ConditionField, string | number | boolean | null>>;

const same = (a: unknown, b: unknown) =>
  typeof a === "number" || typeof b === "number" ? Number(a) === Number(b) : String(a ?? "").toUpperCase() === String(b ?? "").toUpperCase();

/** Evaluates a condition; a missing field compares as null (only `exists`/`ne`/`nin` can then be true). */
export function evaluateCondition(c: Condition, ctx: ConditionContext): boolean {
  if ("all" in c) return c.all.every((x) => evaluateCondition(x, ctx));
  if ("any" in c) return c.any.some((x) => evaluateCondition(x, ctx));
  if ("not" in c) return !evaluateCondition(c.not, ctx);
  const v = ctx[c.field] ?? null;
  switch (c.op) {
    case "exists":
      return v !== null && v !== "";
    case "eq":
      return v !== null && same(v, c.value);
    case "ne":
      return !same(v, c.value);
    case "in":
      return v !== null && (c.value as unknown[]).some((x) => same(v, x));
    case "nin":
      return !(c.value as unknown[]).some((x) => same(v, x));
    default: {
      if (v === null || Number.isNaN(Number(v))) return false;
      const a = Number(v);
      const b = Number(c.value);
      return c.op === "gt" ? a > b : c.op === "gte" ? a >= b : c.op === "lt" ? a < b : a <= b;
    }
  }
}

/** Readable one-line form for the designer and the instance timeline. */
export function describeCondition(c: Condition): string {
  if ("all" in c) return c.all.map(describeCondition).join(" and ");
  if ("any" in c) return `(${c.any.map(describeCondition).join(" or ")})`;
  if ("not" in c) return `not (${describeCondition(c.not)})`;
  const label = CONDITION_FIELDS[c.field].label;
  const ops: Record<ConditionOp, string> = { eq: "=", ne: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤", in: "in", nin: "not in", exists: "is set" };
  if (c.op === "exists") return `${label} is set`;
  const value = Array.isArray(c.value) ? `[${c.value.join(", ")}]` : String(c.value);
  return `${label} ${ops[c.op]} ${value}`;
}
