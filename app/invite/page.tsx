import { AcceptInviteForm } from "@/components/AccountForms";
import { prisma } from "@/lib/db";
import { getSession, hashToken } from "@/lib/auth";

export const metadata = { title: "Accept invite" };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const invite = token
    ? await prisma.invite.findUnique({ where: { tokenHash: hashToken(token) }, include: { workspace: { select: { name: true } } } })
    : null;
  const valid = invite && !invite.acceptedAt && invite.expiresAt > new Date();
  let info = null;
  if (valid) {
    const [existing, session] = await Promise.all([
      prisma.user.findUnique({ where: { email: invite.email }, select: { id: true } }),
      getSession(),
    ]);
    info = {
      workspace: invite.workspace.name,
      email: invite.email,
      role: invite.role,
      existingUser: !!existing,
      signedInAs: session?.user.email ?? null,
    };
  }
  return <AcceptInviteForm token={token} info={info} />;
}
