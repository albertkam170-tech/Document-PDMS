import { NextResponse } from "next/server";

export type PageMeta = { page: number; pageSize: number; total: number; totalPages: number };

/** JSON.stringify cannot serialise BigInt (DocumentVersions.sizeBytes) or Prisma Decimal as numbers. */
function replacer(_key: string, value: unknown) {
  if (typeof value === "bigint") return Number(value);
  if (value && typeof value === "object" && "toFixed" in value && "d" in value && "e" in value) {
    // Prisma.Decimal → string keeps full precision for money values
    return (value as { toString(): string }).toString();
  }
  return value;
}

function json(body: unknown, status: number, headers?: HeadersInit) {
  return new NextResponse(JSON.stringify(body, replacer), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export const ok = <T>(data: T, status = 200) => json({ success: true, data }, status);
export const created = <T>(data: T) => ok(data, 201);
export const noContent = () => new NextResponse(null, { status: 204 });
export const paginated = <T>(data: T[], meta: PageMeta) => json({ success: true, data, meta }, 200);

export const errorBody = (code: string, message: string, details: unknown, requestId: string) => ({
  success: false as const,
  error: { code, message, ...(details === undefined ? {} : { details }) },
  requestId,
});

export const errorResponse = (
  status: number,
  code: string,
  message: string,
  details: unknown,
  requestId: string,
  headers?: Record<string, string>,
) => json(errorBody(code, message, details, requestId), status, headers);
