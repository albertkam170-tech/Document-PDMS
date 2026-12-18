/** The test database: TEST_DATABASE_URL, or DATABASE_URL with the database renamed to <name>_test. */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("Set TEST_DATABASE_URL or DATABASE_URL");
  const u = new URL(base);
  const db = u.pathname.replace(/^\//, "") || "pdms";
  if (!db.endsWith("_test")) u.pathname = `/${db}_test`;
  return u.toString();
}
