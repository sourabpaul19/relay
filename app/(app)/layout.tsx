import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import CommandPalette from "@/components/CommandPalette";
import LiveNotifier from "@/components/LiveNotifier";
import { prisma } from "@/lib/db";
import { requirePage } from "@/lib/auth";
import { isLive } from "@/lib/whatsapp";
import { accountAccess, daysLeft } from "@/lib/plans";
import { getPlan } from "@/lib/planStore";
import { needsVerification } from "@/lib/verify";
import VerifyBanner from "@/components/VerifyBanner";
import { APP_NAME } from "@/lib/brand";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requirePage();
  const acc = s.account;
  const access = accountAccess(acc);
  const plan = await getPlan(acc.plan);
  const isOwner = acc.ownerId === s.user.id;
  // White-label plans: the account's brand replaces the product name for everyone in its workspaces.
  const brand = plan.whiteLabel && acc.brandName ? { name: acc.brandName, color: acc.brandColor || null } : { name: APP_NAME, color: null };

  const unread = await prisma.contact.count({
    where: { workspaceId: s.workspace.id, unread: { gt: 0 }, status: { not: "closed" } },
  });

  let banner: React.ReactNode = null;
  if (!access.active) {
    banner = (
      <div className="banner banner-danger">
        {access.reason} {isOwner ? <Link href="/billing">Choose a plan →</Link> : "Ask your account owner to update billing."}
      </div>
    );
  } else if (acc.status === "trialing") {
    const d = daysLeft(acc.trialEndsAt);
    banner = (
      <div className={`banner ${d <= 3 ? "banner-warn" : "banner-info"}`}>
        {d} day{d === 1 ? "" : "s"} left in your free trial.{" "}
        {isOwner && <Link href="/billing">Pick a plan →</Link>}
      </div>
    );
  } else if (acc.status === "past_due") {
    banner = (
      <div className="banner banner-warn">
        Your last payment failed. Sending stays on for a few days while Razorpay retries.{" "}
        {isOwner && <Link href="/billing">Review billing →</Link>}
      </div>
    );
  }

  return (
    <div className="app" style={brand.color ? ({ "--brand": brand.color } as React.CSSProperties) : undefined}>
      <Sidebar
        brand={brand.name}
        user={{ name: s.user.name, email: s.user.email }}
        workspaces={s.memberships.map((m) => ({ id: m.workspace.id, name: m.workspace.name, role: m.role }))}
        currentId={s.workspace.id}
        live={isLive(s.workspace)}
        isOwner={isOwner}
        unread={unread}
      />
      <main className="main">
        {banner}
        {needsVerification(s.user) && <VerifyBanner email={s.user.email} />}
        {children}
      </main>
      <CommandPalette isOwner={isOwner} />
      <LiveNotifier />
    </div>
  );
}
