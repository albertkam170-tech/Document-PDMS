/*
 * Recreates the test database: drop, create, apply migrations, seed.
 * Usage: node scripts/test-db.mjs  (reads .env; TEST_DATABASE_URL overrides)
 * Refuses any database whose name does not end in "_test".
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

if (existsSync(".env")) process.loadEnvFile(".env");
const base = process.env.DATABASE_URL;
let url = process.env.TEST_DATABASE_URL;
if (!url) {
  const u = new URL(base);
  const db = u.pathname.replace(/^\//, "") || "pdms";
  u.pathname = `/${db.endsWith("_test") ? db : `${db}_test`}`;
  url = u.toString();
}
const target = new URL(url);
const name = target.pathname.slice(1);
if (!/^[a-z0-9_]+_test$/.test(name)) throw new Error(`Refusing to reset "${name}": test database names must end in _test`);

// Connect to the maintenance database on the same server to drop/create.
const admin = new URL(url);
admin.pathname = "/postgres";
const prisma = new PrismaClient({ datasourceUrl: admin.toString() });
await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
await prisma.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
await prisma.$disconnect();
console.log(`created ${name}`);

const env = {
  ...process.env,
  DATABASE_URL: url,
  SEED_ADMIN_EMAIL: "admin@pdms.local",
  SEED_ADMIN_PASSWORD: "Test-Admin-Pass-2026x",
};
execSync("npx prisma migrate deploy", { stdio: "inherit", env });
execSync("npx prisma db seed", { stdio: "inherit", env });
