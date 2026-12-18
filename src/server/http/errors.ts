/**
 * Application errors. Services throw these; apiHandler converts them into the
 * standard JSON error envelope with the matching HTTP status.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message = "Bad request", details?: unknown) =>
  new AppError(400, "BAD_REQUEST", message, details);

export const validationError = (details: unknown, message = "Invalid request") =>
  new AppError(400, "VALIDATION_ERROR", message, details);

export const unauthenticated = (message = "Authentication required", code = "UNAUTHENTICATED") =>
  new AppError(401, code, message);

export const forbidden = (message = "You do not have permission to perform this action", code = "FORBIDDEN") =>
  new AppError(403, code, message);

export const notFound = (entity = "Resource") => new AppError(404, "NOT_FOUND", `${entity} not found`);

export const conflict = (message: string, details?: unknown) => new AppError(409, "CONFLICT", message, details);

export const invalidState = (message: string) => new AppError(409, "INVALID_STATE", message);

export const locked = (message: string) => new AppError(423, "ACCOUNT_LOCKED", message);

export const rateLimited = (retryAfterSeconds: number) =>
  new AppError(429, "RATE_LIMITED", "Too many requests, please try again later", undefined, {
    "Retry-After": String(retryAfterSeconds),
  });
