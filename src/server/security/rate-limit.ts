import "server-only";

/**
 * Fixed-window rate limiter.
 *
 * This in-memory store is correct for a single web instance (development, or
 * one container). With several instances behind a load balancer, swap the store
 * for Redis (INCR + PEXPIRE) in Phase 4 when Redis is introduced: keep the
 * `rateLimit()` signature so callers do not change.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}

export function rateLimit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  sweep(now);
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { allowed: false, retryAfterSeconds: Math.ceil((b.resetAt - now) / 1000) };
  return { allowed: true, retryAfterSeconds: 0 };
}

export const RATE_LIMITS = {
  login: { limit: 10, windowMs: 60_000 },
  api: { limit: 300, windowMs: 60_000 },
} as const;
