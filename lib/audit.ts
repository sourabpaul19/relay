import { prisma } from "./db";
import { clientIp } from "./ratelimit";

/** Records a security/billing-relevant action. Never throws. */
export async function audit(e: {
  accountId: string;
  action: string;
  detail?: string;
  workspaceId?: string | null;
  user?: { id: string; name: string } | null;
  req?: Request;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        accountId: e.accountId,
        workspaceId: e.workspaceId ?? null,
        userId: e.user?.id,
        userName: e.user?.name,
        action: e.action,
        detail: (e.detail ?? "").slice(0, 500),
        ip: e.req ? clientIp(e.req) : null,
      },
    });
  } catch (err) {
    console.error("audit log failed", err);
  }
}
