// Unsubscribe from reminder emails without signing in. The link is signed per person and email type.
// GET shows a confirm button (so link scanners can't unsubscribe people); POST does it, including
// mail apps' one-click "List-Unsubscribe-Post".
import { prisma } from "@/lib/db";
import { APP_NAME } from "@/lib/brand";
import { verifyUnsubscribe, type EmailPref } from "@/lib/reminderEmails";

const LABEL: Record<EmailPref, string> = { reminders: "follow-up reminder emails", digest: "morning follow-up summaries" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;background:#f4f6f5;font-family:Segoe UI,Arial,sans-serif;color:#15211d">
<div style="max-width:440px;margin:60px auto;background:#fff;border:1px solid #e3e8e6;border-radius:12px;padding:28px">
<div style="font-weight:700;margin-bottom:14px">${esc(APP_NAME)}</div><h1 style="font-size:20px;margin:0 0 10px">${esc(title)}</h1>${body}</div></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } }
  );
}

function check(req: Request) {
  const q = new URL(req.url).searchParams;
  const u = q.get("u") ?? "";
  const k = q.get("k") ?? "";
  return verifyUnsubscribe(u, k, q.get("s") ?? "") ? { userId: u, kind: k as EmailPref } : null;
}

const invalid = () => page("This link doesn't work", `<p style="line-height:1.5">It may be incomplete. You can turn emails off from the menu under your name in ${esc(APP_NAME)}.</p>`, 400);

export async function GET(req: Request) {
  const ok = check(req);
  if (!ok) return invalid();
  return page(
    `Stop ${LABEL[ok.kind]}?`,
    `<p style="line-height:1.5">You'll still see reminders inside ${esc(APP_NAME)}.</p>
<form method="post"><button style="background:#0f7a5c;color:#fff;border:0;padding:11px 18px;border-radius:8px;font:inherit;font-weight:600;cursor:pointer">Unsubscribe</button></form>`
  );
}

export async function POST(req: Request) {
  const ok = check(req);
  if (!ok) return invalid();
  await prisma.user.updateMany({
    where: { id: ok.userId },
    data: ok.kind === "reminders" ? { emailReminders: false } : { emailDigest: false },
  });
  return page(
    "You're unsubscribed",
    `<p style="line-height:1.5">You won't get ${LABEL[ok.kind]} any more. To turn them back on, open the menu under your name in ${esc(APP_NAME)}.</p>`
  );
}
