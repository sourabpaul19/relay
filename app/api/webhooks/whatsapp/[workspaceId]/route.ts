// WhatsApp webhook for one workspace that uses its own Meta app. Settings shows the owner this
// address and its verify token; payloads must be signed with the app secret they saved there.
import { sameText, tryDecrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { receiveWhatsApp, workspaceVerifyToken } from "@/lib/webhookIntake";
import { verifySignature } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ workspaceId: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { workspaceId } = await params;
  const q = new URL(req.url).searchParams;
  if (q.get("hub.mode") !== "subscribe" || !sameText(q.get("hub.verify_token") ?? "", workspaceVerifyToken(workspaceId))) {
    return new Response("Forbidden", { status: 403 });
  }
  const { count } = await prisma.workspace.updateMany({ where: { id: workspaceId }, data: { waWebhookVerifiedAt: new Date() } });
  if (!count) return new Response("Forbidden", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

export async function POST(req: Request, { params }: Ctx) {
  const { workspaceId } = await params;
  const raw = await req.text();
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { waAppSecret: true } });
  const secret = tryDecrypt(ws?.waAppSecret);
  // No saved secret means nothing can be trusted here, in development too.
  if (!secret || !verifySignature(raw, req.headers.get("x-hub-signature-256"), secret)) {
    return new Response("Invalid signature", { status: 401 });
  }
  return receiveWhatsApp(raw, workspaceId);
}
