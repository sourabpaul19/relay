import Link from "next/link";
import { APP_NAME, SUPPORT_EMAIL } from "@/lib/brand";
import { TRIAL_DAYS } from "@/lib/plans";

export const metadata = { title: "Terms of Service" };

// TEMPLATE: review with a lawyer and fill in your legal entity, address and jurisdiction before launch.
export default function Terms() {
  return (
    <div className="landing">
      <div className="legal">
        <Link href="/">← {APP_NAME}</Link>
        <h1 style={{ marginTop: 16 }}>Terms of Service</h1>
        <p className="faint">This is a starting template. Have it reviewed before you rely on it.</p>

        <h2>1. The service</h2>
        <p>{APP_NAME} is software for managing WhatsApp Business conversations, contacts, broadcasts and automations through the official WhatsApp Business Platform.</p>

        <h2>2. Your account</h2>
        <p>Keep your password safe and tell us about any unauthorised use. The account owner is responsible for everyone they invite.</p>

        <h2>3. Acceptable use</h2>
        <p>You must follow the WhatsApp Business Messaging Policy and Commerce Policy. In particular, only message people who have opted in, honour opt-out requests, and don&apos;t send spam, illegal content or anything that infringes others&apos; rights. We may suspend accounts that put the platform or our WhatsApp access at risk.</p>

        <h2>4. Trial, plans and payment</h2>
        <p>New accounts get a {TRIAL_DAYS}-day free trial. Paid plans are billed monthly in advance through Razorpay and renew automatically until cancelled. You can cancel anytime; access continues until the end of the paid period, and fees already paid are non-refundable except where the law requires. WhatsApp message fees are charged by Meta separately.</p>

        <h2>5. Your data</h2>
        <p>You own your data. You give us permission to process it only to provide the service, as described in our <Link href="/privacy">Privacy Policy</Link>.</p>

        <h2>6. Availability and liability</h2>
        <p>We work hard to keep the service running but provide it &quot;as is&quot;. To the extent the law allows, our total liability is limited to the fees you paid in the three months before the claim. We aren&apos;t liable for outages or policy decisions of Meta or other third parties.</p>

        <h2>7. Changes</h2>
        <p>We may update these terms and will tell you by email or in the app before material changes take effect.</p>

        <h2>Contact</h2>
        <p><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
      </div>
    </div>
  );
}
