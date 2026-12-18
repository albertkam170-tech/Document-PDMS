import { z } from "zod";
import { parseDay } from "@/server/domain/dates";

/** Shared Zod building blocks for request bodies. */

export const uuid = z.string().uuid();

/** "YYYY-MM-DD" → Date for a DATE column; null clears the value. */
export const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "Invalid date")
  .transform(parseDay);

export const optionalDay = day.nullable().optional();

/** Optional free text: trims, and turns "" into null. */
export const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? v : null));

export const money = z.coerce.number().min(0).max(999_999_999_999_999);

export const code = (max: number) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(max)
    .regex(/^[A-Z0-9][A-Z0-9_-]*$/, "Use A–Z, 0–9, dash and underscore");

/** Removes `.default()` wrappers, keeping the optional/nullable layers around them. */
function stripDefault(t: z.ZodType): z.ZodType {
  if (t instanceof z.ZodDefault || t instanceof z.ZodPrefault) return stripDefault(t.unwrap() as z.ZodType);
  if (t instanceof z.ZodOptional) return stripDefault(t.unwrap() as z.ZodType).optional();
  if (t instanceof z.ZodNullable) return stripDefault(t.unwrap() as z.ZodType).nullable();
  return t;
}

/**
 * The update (PATCH-like) version of a create schema: every field optional and
 * no defaults. Zod 4 applies `.default()` even to fields that were made optional,
 * so a plain `.partial()` would write the default into every column the request
 * left out (for example reset a stakeholder's influence to 3).
 */
export function partialUpdate<T extends z.ZodObject>(schema: T): ReturnType<T["partial"]> {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape)) shape[key] = stripDefault(field as z.ZodType);
  return z.object(shape).partial() as unknown as ReturnType<T["partial"]>;
}
