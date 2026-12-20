import { handler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { isLive, phoneInfo } from "@/lib/whatsapp";
import { prisma } from "@/lib/db";
import { describeWaError } from "@/lib/waErrors";

// Checks the saved credentials against the Graph API.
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
    return info;
  } catch (e) {
    throw new HttpError(400, `Connection failed. ${describeWaError(e instanceof Error ? e.message : String(e))}`);
  }
});
