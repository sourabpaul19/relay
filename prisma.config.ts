// Prisma CLI configuration (Prisma 7). The CLI no longer reads .env by itself.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Not env(): `prisma generate` runs during `npm ci` (Docker build, CI) where no database URL is set.
    // Migrations need a direct connection; hosts with a connection pooler (Neon on Vercel) give it
    // separately as DATABASE_URL_UNPOOLED. The app itself uses DATABASE_URL (lib/db.ts).
    // Neon's Vercel integration may use the POSTGRES_* names instead.
    url:
      process.env.DATABASE_URL_UNPOOLED ||
      process.env.POSTGRES_URL_NON_POOLING ||
      process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      "",
  },
});
