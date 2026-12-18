import "server-only";
import { PrismaClient, type Prisma } from "@prisma/client";

/**
 * Single PrismaClient per process. In development Next.js hot-reloads modules,
 * so the instance is cached on globalThis to avoid exhausting PostgreSQL connections.
 * Pool size per process is set in DATABASE_URL (`?connection_limit=10&pool_timeout=20`).
 * Keep (web replicas + worker replicas) × connection_limit below the RDS instance's
 * max_connections (see README › AWS).
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Transaction client type, for services that accept an optional transaction. */
export type Tx = Prisma.TransactionClient;

/** Either the root client or a transaction client. */
export type Db = PrismaClient | Tx;
