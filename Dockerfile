# syntax=docker/dockerfile:1.7
#
# One Dockerfile, two images:
#
#   docker build --target web    -t pdms-web .     # Next.js standalone server (port 3000)
#   docker build --target worker -t pdms-worker .  # reminders, delivery, escalations;
#                                                   # also runs `prisma migrate deploy`
#
# Both run as the unprivileged "node" user. Configuration comes only from the
# environment (ECS task definition + Secrets Manager); no .env is copied in.

ARG NODE_VERSION=22.24.0

# ---------------------------------------------------------------- dependencies
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
# Prisma's query engine needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

# ---------------------------------------------------------------------- build
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npx next build

# --------------------------------------------------------------------- web
FROM node:${NODE_VERSION}-bookworm-slim AS web
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 JOBS_EMBEDDED=false
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# The generated Prisma client and its Linux query engine (file tracing can miss the engine).
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build --chown=node:node /app/node_modules/@prisma/client ./node_modules/@prisma/client
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# ------------------------------------------------------------------- worker
# Keeps the full dependency tree: the worker runs the TypeScript sources with tsx,
# and the same image runs migrations (prisma CLI) as a one-off ECS task:
#   command override: ["npx", "prisma", "migrate", "deploy"]
FROM build AS worker
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 JOBS_EMBEDDED=false
RUN rm -rf .next/cache && chown -R node:node /app
USER node
CMD ["node", "--conditions=react-server", "--import", "tsx", "src/worker/index.ts"]
