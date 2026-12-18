# PDMS security review (Phase 6)

Date: 2026-12-18. Scope: the application in this repository (API, session
handling, uploads, storage, notifications, build and deployment artifacts).
Method: code review against spec §15, automated tests that exercise each
control, `npm audit`, and checks against a running production build. No
external penetration test has been done yet; one should be scheduled before
go-live on AWS.

## 1. Controls and how they are verified

| Control (spec §15) | Implementation | Verified by |
|---|---|---|
| Password hashing | bcrypt, cost 12; constant-time comparison against a dummy hash for unknown users | `auth.test.ts` (generic 401 for unknown user and wrong password) |
| Secure sessions | JWT (HS256, `AUTH_SECRET`) carrying only a session id; the session row in `Sessions` is checked on every request, so revocation is immediate; cookie `HttpOnly; SameSite=Lax; Secure` (production); sliding expiry; revoked on logout, password reset and deactivation | `auth.test.ts`; production build check (`Secure` present) |
| Account lockout | 5 failures → 15 min lock (both configurable in System parameters); reset by an administrator password reset | `auth.test.ts` (423, then unlock) |
| RBAC | Every handler goes through `apiHandler`; permission per route; grants read from the database each request; scoped grants (department, stage, category); project membership filter | `route-security.test.ts`: all 152 handlers — 401 without a session, 403 without a role, never a 5xx; `rbac.test.ts` |
| Input validation | Zod schema on every body and query; UUID route params; JSON bodies capped at 1 MB (413) | `auth.test.ts` (413), `schemas.test.ts`, integration tests (400 cases) |
| SQL injection | Prisma only; no `$queryRawUnsafe` / `$executeRawUnsafe` in `src/` (raw SQL uses tagged templates) | grep in review; CI keeps it under review |
| File uploads | Extension allow-list per category, magic-byte check (a renamed .exe or fake PDF is refused), per-category and global size limits, sanitised names, storage keys are generated UUIDs (no user path) | `documents-workflow.test.ts`, `files-export.test.ts` |
| Secure download | Permission + project scope checked per request; `Content-Disposition: attachment` with RFC 5987 name; `X-Content-Type-Options: nosniff`; every download audited | `documents-workflow.test.ts` |
| Rate limiting | Login 10/min per IP; API 300/min per user (`API_RATE_LIMIT_PER_MINUTE`); uploads 30/min per user; `429` with `Retry-After` | `auth.test.ts` |
| CSRF | SameSite=Lax cookie; writes rejected when `Origin` is foreign or `Sec-Fetch-Site: cross-site` | `auth.test.ts` |
| Secrets at rest | SMTP password and Telegram token encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`); never returned by the API; env/Secrets Manager values take precedence | `notifications-crypto.test.ts` (tamper detection) |
| Audit trail | Every write adds an audit row in the same transaction; logins, downloads, exports, approvals and configuration changes included | integration tests check the audit rows |
| Security headers | CSP, HSTS (2 years, preload), `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, no `X-Powered-By` | checked on the production build |
| Export injection | CSV/XLSX cells beginning with `= + - @` are prefixed so spreadsheets do not run them | `files-export.test.ts`, `admin-reports.test.ts` |

## 2. Findings fixed in this phase

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | The client IP came from the *first* `X-Forwarded-For` entry, which the client controls. Rotating that header bypassed the per-IP login rate limit and put forged addresses in the login history and audit log. | `clientIp` now takes the entry appended by our own proxy: `TRUSTED_PROXY_HOPS` from the right (1 = ALB). Verified that Next.js does not append its own entry. `client-ip.test.ts`. |
| 2 | High | Zod 3 advisory GHSA-mrhx-c7xc-m3w5 (memory exhaustion on oversized collections). | Upgraded to Zod 4.6.7, and JSON bodies are capped at 1 MB before parsing. |
| 3 | High (regression found during the upgrade) | Zod 4 fills `.default()` values even in `.partial()` update schemas, so a partial PUT would silently reset defaulted columns (e.g. a stakeholder's influence/interest). | `partialUpdate()` strips defaults; used by every update schema derived from a create schema. `schemas.test.ts` guards all of them. |
| 4 | Low | A write without `Origin` skipped the CSRF check. Browsers always send `Origin` on cross-site writes and the cookie is SameSite=Lax, so this was not exploitable, but there was no second signal. | Writes with `Sec-Fetch-Site: cross-site` are now rejected too. A missing `Origin` is still accepted on purpose, for non-browser API clients. |

## 3. Accepted risks and open items

- **`npm audit` (production dependencies): 12 advisories, 6 high, none reachable from a request.**
  - `prisma` / `@prisma/config` → `deepmerge-ts`, `effect`: used by the Prisma
    CLI when it loads its config (migrations), not by the query engine at
    runtime. Fixed in Prisma 7 — upgrade planned together with the move of
    `package.json#prisma` to `prisma.config.ts`.
  - `exceljs` → `unzipper` (Zip Slip), `uuid`, `archiver`, `glob`: the Zip Slip
    is in *reading* archives; PDMS only *writes* XLSX and never opens uploaded
    archives. No fixed exceljs release exists; re-check on each release.
- **Rate limits live in process memory.** With N web tasks a client can reach
  N× the limit, and limits reset on deploy. Account lockout (database-backed)
  still bounds password guessing. Move the counters to PostgreSQL or Redis if
  stricter limits are needed.
- **CSP allows `'unsafe-inline'` scripts** (Next.js inline bootstrap). A nonce
  CSP needs per-request rendering of every page; worth doing once the UI is
  stable.
- **No malware scanning of uploads.** Enable Amazon GuardDuty Malware
  Protection for S3 on the documents bucket, or add a scanner before files are
  made downloadable.
- **No MFA / SSO yet.** Microsoft Entra ID (spec §3.D, optional) would bring
  MFA and central deprovisioning.
- **Test accounts in the development database** (`budi`, `itmgr`, `finmgr`,
  `direktur`) have passwords that were shared in chat. They exist only in the
  local database; never import that database into AWS.

## 4. Before go-live

1. External penetration test of the deployed staging environment.
2. Rotate `AUTH_SECRET` and the seed admin password from the values used in
   testing; change the first admin's password at first login.
3. Confirm the RDS security group admits only the ECS tasks, and that the
   documents bucket blocks public access (Terraform sets both).
4. Turn on GuardDuty, AWS Config and CloudTrail for the account.
