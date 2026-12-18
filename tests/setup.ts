/*
 * Loaded before every test file (node --import). Uses the developer's .env for
 * secrets, then points the app at the separate test database so tests never
 * touch real data. Override with TEST_DATABASE_URL (CI sets it).
 */
import { existsSync } from "node:fs";
import { testDatabaseUrl } from "./helpers/test-db-url";

if (existsSync(".env")) process.loadEnvFile(".env");

process.env.DATABASE_URL = testDatabaseUrl();
// NODE_ENV is read-only in Next's type declarations; tests run outside Next.
(process.env as Record<string, string>).NODE_ENV = "test";
process.env.STORAGE_PROVIDER = "LOCAL";
process.env.STORAGE_LOCAL_DIR = "./.test-storage";
process.env.JOBS_EMBEDDED = "false";
process.env.APP_URL = "http://localhost:3000";
process.env.TRUSTED_ORIGINS = "";
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-0000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
for (const k of ["SMTP_HOST", "TELEGRAM_BOT_TOKEN", "TELEGRAM_DEFAULT_CHAT_ID"]) delete process.env[k];

// One JSON line per API request is useful in production, noise in test output.
if (!process.env.TEST_VERBOSE) console.info = () => undefined;
