import Link from "next/link";
import { APP_NAME, SUPPORT_EMAIL } from "@/lib/brand";

export const metadata = { title: "Privacy Policy" };

// TEMPLATE: review with a lawyer and fill in your legal entity before launch.
export default function Privacy() {
  return (
    <div className="landing">
      <div className="legal">
        <Link href="/">← {APP_NAME}</Link>
        <h1 style={{ marginTop: 16 }}>Privacy Policy</h1>
        <p className="faint">This is a starting template. Have it reviewed before you rely on it.</p>

        <h2>What we collect</h2>
        <ul>
          <li><b>Account data:</b> your name, email, business name and hashed password.</li>
          <li><b>Customer data you bring:</b> contacts, WhatsApp messages and media exchanged through your connected number, notes, tags and pipeline data.</li>
          <li><b>Billing data:</b> plan and payment references from Razorpay. We never see or store full card numbers.</li>
          <li><b>Usage logs:</b> IP address, sign-in times and an audit trail of important account actions.</li>
        </ul>

        <h2>How we use it</h2>
        <p>To run the service: deliver and store your WhatsApp conversations, run automations and broadcasts you configure, bill your subscription, secure your account and provide support. We do not sell your data or use your customers&apos; messages for advertising.</p>

        <h2>Your role and ours</h2>
        <p>For the conversations and contacts you manage, you are the data controller and {APP_NAME} is your processor. You are responsible for having a lawful basis to message your customers and for honouring opt-outs. Contacts who reply STOP are automatically excluded from broadcasts.</p>

        <h2>Sub-processors</h2>
        <ul>
          <li>Meta Platforms (WhatsApp Business Platform) for sending and receiving messages.</li>
          <li>Razorpay for subscription payments.</li>
          <li>Our hosting and email delivery providers.</li>
        </ul>

        <h2>Security and retention</h2>
        <p>Data is encrypted in transit, WhatsApp access tokens are encrypted at rest, and access is limited to members of your workspace. We keep your data while your account is open and delete it within 30 days of a verified deletion request, except where we must keep billing records by law.</p>

        <h2>Your rights</h2>
        <p>You can export your contacts at any time and ask us to correct or delete your personal data. Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
      </div>
    </div>
  );
}
