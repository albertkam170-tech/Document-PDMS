# Deploying PDMS to AWS

What is in the repository:

| File | Purpose |
|---|---|
| `Dockerfile` | Two targets: `web` (Next.js standalone server, port 3000) and `worker` (background jobs; also runs `prisma migrate deploy`) |
| `infra/terraform/` | VPC (2 AZ), RDS PostgreSQL 16 Multi-AZ, S3 documents bucket (SSE-KMS, versioning, TLS-only), KMS key, Secrets Manager, ECR, ECS Fargate (web + worker + migrate task), ALB with HTTPS, CPU autoscaling, CloudWatch logs and alarms |
| `.github/workflows/ci.yml` | On every push/PR: migrations-vs-schema check, typecheck, lint, unit + integration tests against PostgreSQL, build, audit, both Docker images |
| `.github/workflows/deploy.yml` | Manual release: push images to ECR, run migrations as a one-off task, roll out web and worker |

> None of this has been run against an AWS account yet. The Dockerfile, the
> Terraform and the workflows were written and reviewed but not executed:
> there was no Docker, Terraform or AWS access on the development machine.
> What *was* verified locally: the production build, the standalone server
> (health, pages, static assets, login with a `Secure` cookie, production CSP)
> and the worker process. Expect to fix small issues on the first `terraform
> plan` and the first image build.

```
Internet ──HTTPS──▶ ALB (public subnets) ──▶ ECS web tasks ×2+ (private subnets) ──▶ RDS PostgreSQL (database subnets)
                                              ECS worker ×1   ──▶ S3 (gateway endpoint), SMTP / Telegram (via NAT)
```

## 1. One-time setup

1. **Prerequisites**: an AWS account, Terraform ≥ 1.6, an ACM certificate for
   the host name (e.g. `pdms.example.co.id`) in the deployment region, and an
   encrypted S3 bucket for Terraform state (uncomment the `backend "s3"`
   block in `versions.tf`). Terraform state contains the generated database
   password and `AUTH_SECRET`: restrict access to that bucket.
2. **Create the infrastructure** (the image tag does not exist yet, so the
   services start failing until step 3 — that is expected):

   ```sh
   cd infra/terraform
   cp terraform.tfvars.example terraform.tfvars   # fill in
   terraform init
   terraform plan -out plan.tfplan
   terraform apply plan.tfplan
   ```

3. **First images**: from the `pdms/` folder, build and push both targets with
   the tag set in `image_tag`:

   ```sh
   aws ecr get-login-password | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
   docker build --target web    -t <ecr_web_repository>:<tag> .
   docker build --target worker -t <ecr_worker_repository>:<tag> .
   docker push <ecr_web_repository>:<tag>
   docker push <ecr_worker_repository>:<tag>
   ```

4. **Database schema and first administrator**: run the migrate task once,
   then the seed once with a strong initial password (command override):

   ```sh
   aws ecs run-task --cluster pdms-prod --launch-type FARGATE --task-definition pdms-prod-migrate \
     --network-configuration "awsvpcConfiguration={subnets=[<private subnets>],securityGroups=[<app sg>]}"

   aws ecs run-task ... --task-definition pdms-prod-migrate --overrides '{"containerOverrides":[{"name":"migrate",
     "command":["npx","prisma","db","seed"],
     "environment":[{"name":"SEED_ADMIN_EMAIL","value":"admin@example.co.id"},{"name":"SEED_ADMIN_PASSWORD","value":"<strong one-time password>"}]}]}'
   ```

   Log in and change that password immediately. The seed is idempotent but
   must not be part of every release.
5. **DNS**: point the host name at the `alb_dns_name` output (Route 53 alias
   or CNAME).
6. **Email / Telegram**: either set `smtp` / `telegram_bot_token` in
   `terraform.tfvars` (stored in Secrets Manager, read-only in the UI), or
   leave them empty and configure them in Administration › Notification
   settings (stored encrypted with `APP_ENCRYPTION_KEY`). For Microsoft 365,
   the sending mailbox needs a licence and *Authenticated SMTP* enabled.
7. **GitHub deploys**: create an IAM role trusted for GitHub OIDC that can push
   to the two ECR repositories, register task definitions, run tasks, update
   the two services and pass the execution/task roles. Set the repository
   variables listed at the top of `deploy.yml`.

## 2. Each release

Run the **deploy** workflow with a new tag (ECR tags are immutable). It
builds and pushes both images, registers new task definition revisions,
runs `prisma migrate deploy` and stops if it fails, then rolls out web and
worker and waits until both are stable. The ECS deployment circuit breaker
rolls back a release whose tasks fail their health check.

Migrations must stay backward compatible with the running version for the
duration of a rollout (add columns first, remove them in a later release).

## 3. Operations

| Topic | Where |
|---|---|
| Logs | CloudWatch `/ecs/pdms-prod/web`, `/worker`, `/migrate` (JSON lines, 90 days) |
| Slow SQL | RDS logs queries over 500 ms (`log_min_duration_statement`); Performance Insights is on |
| Alarms | ALB 5xx, unhealthy web tasks, RDS CPU, RDS free storage → `alarm_topic_arn` |
| Backups | RDS automated backups, 14 days, point-in-time restore; S3 versioning keeps replaced objects 365 days |
| Scaling | Web: CPU target 60%, between `web_desired_count` and 3×. Keep `(tasks × db_connection_limit)` below the RDS `max_connections` |
| Background jobs | The notification settings page in Administration shows the last job runs and can start one; more than one worker task is safe |
| Secrets | Secrets Manager `pdms-prod/app`. After changing a value, force a new deployment so tasks re-read it. Changing `APP_ENCRYPTION_KEY` makes stored SMTP/Telegram secrets unreadable: re-enter them |

The database user created by Terraform (`pdms_app`) is the RDS master user.
For stricter separation, create a non-superuser owner role for the `pdms`
database and put that role in `DATABASE_URL` instead.

## 4. Performance baseline

`npm run test:db && npm run test:perf` seeds 400 projects (11,200 documents,
12,000 costs, 6,000 risks, 16,000 WBS tasks, 200,000 audit rows) into the
test database and times the heavy endpoints. On the development laptop
(local PostgreSQL 16), as admin, p95:

| Endpoint | p95 |
|---|---|
| Executive summary | 436 ms (member of 20 projects: 78 ms) |
| Report: document status (10,000 rows) | 730 ms |
| Report: overdue items | 501 ms |
| Report: project summary | 169 ms |
| Lists (projects, documents, audit log), document map, Gantt, cost, risk matrix, approvals | ≤ 160 ms |

Two reports were 3× slower before this phase (document status 2.6 s,
overdue items 0.78 s); the time was in Prisma assembling nested relations,
not in SQL. They now load scalar columns and resolve names with small
lookups. The script fails if any p95 exceeds `PERF_BUDGET_MS` (800 ms).
