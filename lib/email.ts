// Transactional email via SMTP (any provider: Amazon SES, Brevo, Postmark, Zoho, Gmail SMTP…).
// Without SMTP_URL, emails are printed to the server log (handy in development).
import nodemailer, { type Transporter } from "nodemailer";
import { APP_NAME } from "./brand";

let transport: Transporter | null = null;

function transporter() {
  if (!process.env.SMTP_URL) return null;
  transport ??= nodemailer.createTransport(process.env.SMTP_URL);
  return transport;
}

/** The public address for links. On Vercel without APP_URL, the project's production domain. */
export const appUrl = () =>
  (
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "") ||
    "http://localhost:3000"
  ).replace(/\/$/, "");

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type EmailExtras = {
  /** Bulleted list shown after the paragraphs. */
  items?: { text: string; note?: string; warn?: boolean }[];
  /** Small print at the bottom, e.g. why they got it. */
  footer?: string;
  /** One-click unsubscribe link (also sent as List-Unsubscribe headers). */
  unsubscribeUrl?: string;
};

function layout(title: string, paragraphs: string[], cta?: { label: string; url: string }, x: EmailExtras = {}) {
  const items = x.items?.length
    ? `<ul style="padding:0;margin:4px 0 14px;list-style:none">${x.items
        .map(
          (i) =>
            `<li style="padding:9px 0;border-bottom:1px solid #edf1ef"><div style="font-weight:600">${i.warn ? '<span style="color:#b45309">●</span> ' : ""}${esc(i.text)}</div>${
              i.note ? `<div style="font-size:13px;color:#61706b;margin-top:2px">${esc(i.note)}</div>` : ""
            }</li>`
        )
        .join("")}</ul>`
    : "";
  const foot =
    x.footer || x.unsubscribeUrl
      ? `<p style="font-size:12px;color:#61706b;margin:22px 0 0;border-top:1px solid #edf1ef;padding-top:14px">${x.footer ? esc(x.footer) : ""}${
          x.unsubscribeUrl ? ` <a href="${esc(x.unsubscribeUrl)}" style="color:#61706b">Unsubscribe</a>` : ""
        }</p>`
      : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f6f5;font-family:Segoe UI,Arial,sans-serif;color:#15211d">
<div style="max-width:520px;margin:32px auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e3e8e6">
<div style="font-weight:700;font-size:18px;margin-bottom:18px">${esc(APP_NAME)}</div>
<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="line-height:1.5;margin:0 0 12px">${esc(p)}</p>`).join("")}
${items}
${cta ? `<p style="margin:20px 0"><a href="${esc(cta.url)}" style="background:#0f7a5c;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600">${esc(cta.label)}</a></p><p style="font-size:12px;color:#61706b">Or paste this link into your browser:<br>${esc(cta.url)}</p>` : ""}
${foot}
</div></body></html>`;
}

/** Returns false when the mail server refused it; never throws. */
export async function sendEmail(
  to: string,
  subject: string,
  title: string,
  paragraphs: string[],
  cta?: { label: string; url: string },
  extras: EmailExtras = {}
): Promise<boolean> {
  const t = transporter();
  const text = [
    title,
    ...paragraphs,
    ...(extras.items ?? []).map((i) => `- ${i.text}${i.note ? ` (${i.note})` : ""}`),
    cta ? `${cta.label}: ${cta.url}` : "",
    extras.footer ?? "",
    extras.unsubscribeUrl ? `Unsubscribe: ${extras.unsubscribeUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  if (!t) {
    console.log(`\n[email] (SMTP_URL not set; not sent)\nTo: ${to}\nSubject: ${subject}\n${text}\n`);
    return true;
  }
  try {
    await t.sendMail({
      from: process.env.EMAIL_FROM || `${APP_NAME} <no-reply@localhost>`,
      to,
      subject,
      text,
      html: layout(title, paragraphs, cta, extras),
      ...(extras.unsubscribeUrl
        ? { list: { unsubscribe: { url: extras.unsubscribeUrl, comment: "Unsubscribe" } }, headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
        : {}),
    });
    return true;
  } catch (e) {
    console.error("Email send failed", e);
    return false;
  }
}
