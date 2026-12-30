import Settings from "@/components/Settings";
import { isAdmin, requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLive } from "@/lib/whatsapp";
import { signupConfig } from "@/lib/embeddedSignup";
import { getPlan } from "@/lib/planStore";
import { parseOffsets } from "@/lib/appointments";
import { appUrl } from "@/lib/email";
import { workspaceVerifyToken } from "@/lib/webhookIntake";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { workspace, membership, user, account } = await requirePage();
  const isOwner = account.ownerId === user.id;
  const canEdit = isAdmin(membership.role);

  const [stages, members, invites, logs, templates] = await Promise.all([
    prisma.stage.findMany({ where: { workspaceId: workspace.id }, orderBy: { position: "asc" } }),
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.invite.findMany({
      where: { workspaceId: workspace.id, acceptedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.auditLog.findMany({
      // Owners also see account-level events (billing, branding); others see this workspace only.
      where: isOwner ? { accountId: account.id, OR: [{ workspaceId: workspace.id }, { workspaceId: null }] } : { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.template.findMany({
      where: { workspaceId: workspace.id },
      select: { id: true, name: true, status: true, category: true, body: true, headerType: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <Settings
      canEdit={canEdit}
      meId={user.id}
      email={user.email}
      // Never send the access token to the browser, only whether one is saved.
      ws={{
        name: workspace.name,
        timezone: workspace.timezone,
        hoursStart: workspace.hoursStart,
        hoursEnd: workspace.hoursEnd,
        workingDays: workspace.workingDays,
        waPhoneNumberId: workspace.waPhoneNumberId ?? "",
        waBusinessAccountId: workspace.waBusinessAccountId ?? "",
        waDisplayNumber: workspace.waDisplayNumber ?? "",
        hasToken: !!workspace.waAccessToken,
        live: isLive(workspace),
        connectedVia: workspace.waConnectedVia ?? "",
      }}
      signup={signupConfig()}
      webhook={{
        // This workspace's own address and token, for customers who use their own Meta app.
        url: `${appUrl()}/api/webhooks/whatsapp/${workspace.id}`,
        verifyToken: canEdit ? workspaceVerifyToken(workspace.id) : "",
        hasSecret: !!workspace.waAppSecret,
        verifiedAt: workspace.waWebhookVerifiedAt?.toISOString() ?? null,
        lastAt: workspace.waWebhookLastAt?.toISOString() ?? null,
        platformApp: !!(process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_APP_SECRET),
      }}
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
      members={members.map((m) => ({ id: m.id, userId: m.userId, role: m.role, name: m.user.name, email: m.user.email }))}
      invites={invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt.toISOString() }))}
      account={
        isOwner
          ? { name: account.name, brandName: account.brandName ?? "", brandColor: account.brandColor ?? "", whiteLabel: (await getPlan(account.plan)).whiteLabel }
          : null
      }
      templates={templates.map((t) => ({ id: t.id, name: t.name, status: t.status, category: t.category, body: t.body, usable: t.headerType === "NONE" || t.headerType === "TEXT" }))}
      staffTemplateId={workspace.staffTemplateId}
      appt={{ on: workspace.apptRemindersOn, offsets: parseOffsets(workspace.apptReminderOffsets), templateId: workspace.apptTemplateId, updates: workspace.apptUpdatesOn, updateTemplateId: workspace.apptUpdateTemplateId }}
      logs={logs.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), user: l.userName, action: l.action, detail: l.detail }))}
    />
  );
}
