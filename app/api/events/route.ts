// Server-Sent Events stream: pushes inbox updates to the browser in real time.
import { requireApi } from "@/lib/auth";
import { subscribe } from "@/lib/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// On Vercel the stream is cut at this limit; the browser's EventSource reconnects by itself.
export const maxDuration = 300;

export async function GET(req: Request) {
  let workspaceId: string;
  let userId: string;
  try {
    const s = await requireApi();
    workspaceId = s.workspace.id;
    userId = s.user.id;
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (s: string) => {
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          cleanup();
        }
      };
      send(`retry: 3000\n\n`);
      const unsub = subscribe(workspaceId, (e) => {
        if (e.userId && e.userId !== userId) return; // personal notifications go to their owner only
        send(`data: ${JSON.stringify(e)}\n\n`);
      });
      const ping = setInterval(() => send(`: ping\n\n`), 25000);
      cleanup = () => {
        clearInterval(ping);
        unsub();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
