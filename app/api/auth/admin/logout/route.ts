import { handler } from "@/lib/api";
import { endAdminSession } from "@/lib/auth";

export const POST = handler(async () => {
  await endAdminSession();
  return { ok: true };
});
