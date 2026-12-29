import { handler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { checkAppSecret, hasSubscribedApp, isLive, phoneInfo } from "@/lib/whatsapp";
import { tryDecrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { describeWaError } from "@/lib/waErrors";

// Checks the saved credentials against the Graph API, and what incoming messages depend on.
export const POST = handler(async () => {
  const { workspace } = await requireApi(["owner", "admin"]);
  if (!isLive(workspace)) throw new HttpError(400, "Save a phone number ID and access token first.");
  try {
    const info = await phoneInfo(workspace);
    if (info.display_phone_number && !workspace.waDisplayNumber) {
      await prisma.workspace.update({
        where: { id: workspace.id },
        data: { waDisplayNumber: info.display_phone_number },
      });
    }
    return { ...info, problems: await incomingProblems(workspace) };
  } catch (e) {
    throw new HttpError(400, `Connection failed. ${describeWaError(e instanceof Error ? e.message : String(e))}`);
  }
});

async function incomingProblems(ws: Parameters<typeof phoneInfo>[0] & { waAppSecret: string | null }) {
  const why = (e: unknown) => describeWaError(e instanceof Error ? e.message : String(e));
  const problems: string[] = [];
  if (ws.waAppSecret) {
    const secret = tryDecrypt(ws.waAppSecret);
    if (!secret) problems.push("The saved app secret can't be read any more. Please enter it again.");
    else await checkAppSecret(ws, secret).catch((e) => problems.push(`Meta didn't accept the app secret for this access token, so incoming messages would be rejected. ${why(e)}`));
  }
  if (ws.waBusinessAccountId) {
    try {
      if (!(await hasSubscribedApp(ws))) problems.push("No Meta app is subscribed to this WhatsApp account, so messages won't arrive. Enter the access token again and save to fix it.");
    } catch (e) {
      problems.push(`Couldn't check whether incoming messages are on. ${why(e)}`);
    }
  } else problems.push("Add the WhatsApp Business Account ID; incoming messages and templates need it.");
  return problems;
}
