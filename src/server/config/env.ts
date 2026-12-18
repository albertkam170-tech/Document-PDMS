import "server-only";
import { z } from "zod";

/**
 * Environment configuration, validated once on first use.
 * Fails fast with a readable message instead of failing deep inside a request.
 */
/** Optional string where "" means "not set". */
const blank = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().max(168).default(8),
  APP_ENCRYPTION_KEY: z.string().min(1, "APP_ENCRYPTION_KEY is required"),
  TRUSTED_ORIGINS: z.string().optional().default(""),
  /** Proxies in front of the app that append to X-Forwarded-For (ALB = 1, CloudFront + ALB = 2). */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** Authenticated API requests per user per minute (uploads and login have their own limits). */
  API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(1_000_000).default(300),
  // Document storage. On AWS, S3 credentials come from the ECS task role
  // (default credential chain); never put access keys in the environment.
  STORAGE_PROVIDER: z.enum(["LOCAL", "S3"]).default("LOCAL"),
  STORAGE_LOCAL_DIR: z.string().default("./storage"),
  AWS_REGION: z.string().optional(),
  AWS_S3_BUCKET: z.string().optional(),
  AWS_S3_KMS_KEY_ID: z.string().optional(),
  // Notifications (phase 4). When SMTP_HOST is set, every SMTP connection
  // setting comes from the environment (e.g. AWS Secrets Manager) and is
  // read-only in Administration; otherwise it is configured there and the
  // password is stored encrypted. Empty values count as unset.
  SMTP_HOST: blank,
  SMTP_PORT: blank,
  SMTP_SECURITY: blank, // STARTTLS | SSL | NONE
  SMTP_USER: blank,
  SMTP_PASSWORD: blank,
  SMTP_FROM: blank, // "PDMS <no-reply@example.com>" or a bare address
  TELEGRAM_BOT_TOKEN: blank,
  TELEGRAM_DEFAULT_CHAT_ID: blank,
  // Background jobs: run the scheduler inside the web process (default in
  // development) or only in the separate worker (`npm run worker`, production).
  JOBS_EMBEDDED: z.enum(["true", "false"]).optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export const isProduction = () => env().NODE_ENV === "production";

/** Whether this process should run the background scheduler in-process. */
export const jobsEmbedded = () => (env().JOBS_EMBEDDED ? env().JOBS_EMBEDDED === "true" : !isProduction());
