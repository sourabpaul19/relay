import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

function createClient() {
  const adapter = new PrismaPg({
    // Neon's Vercel integration may name the pooled address POSTGRES_URL instead of DATABASE_URL.
    connectionString: process.env.DATABASE_URL || process.env.POSTGRES_URL,
    // node-postgres waits forever by default; fail fast like Prisma 6 did.
    connectionTimeoutMillis: 5_000,
    max: Number(process.env.DATABASE_POOL_SIZE) || (process.env.VERCEL ? 5 : 10),
    // Serverless instances come and go: close idle connections so they don't pile up.
    idleTimeoutMillis: process.env.VERCEL ? 5_000 : 30_000,
  });
  return new PrismaClient({ adapter });
}

const g = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = g.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") g.prisma = prisma;
