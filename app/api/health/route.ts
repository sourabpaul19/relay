// Health check for Docker / uptime monitors.
import { prisma } from "@/lib/db";
import { hasRedis, redis } from "@/lib/redis";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, string> = {};
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {
    checks.database = "down";
  }
  if (hasRedis()) {
    try {
      await redis().ping();
      checks.redis = "ok";
    } catch {
      checks.redis = "down";
    }
  }
  const ok = Object.values(checks).every((v) => v === "ok");
  return Response.json({ status: ok ? "ok" : "degraded", checks }, { status: ok ? 200 : 503 });
}
