// How many people an audience reaches right now, for the broadcast form.
import { handler } from "@/lib/api";
import { audienceWhere, readAudience } from "@/lib/audience";
import { requireApi } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";

export const GET = handler(async (req) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  let raw: unknown;
  try {
    raw = JSON.parse(new URL(req.url).searchParams.get("a") ?? "");
  } catch {
    throw new HttpError(400, "Choose the audience again.");
  }
  return { count: await prisma.contact.count({ where: audienceWhere(workspace.id, readAudience(raw)) }) };
});
