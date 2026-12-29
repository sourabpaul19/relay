import Link from "next/link";
import { cookies } from "next/headers";
import { APP_NAME, SUPPORT_EMAIL } from "@/lib/brand";
import { planFeatures, TRIAL_DAYS } from "@/lib/plans";
import { loadPlans, onSale } from "@/lib/planStore";
import { SESSION_COOKIE, readSession } from "@/lib/token";

const FEATURES = [
  {
    title: "Shared team inbox",
    body: "Every WhatsApp chat in one place. Assign conversations, leave internal notes, use quick replies and see who's waiting longest.",
    icon: "M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z",
  },
  {
    title: "Photos, files and voice notes",
    body: "Send and receive images, videos, PDFs and stickers. Record voice notes in the browser; they arrive as real WhatsApp voice messages.",
    icon: "M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v1a7 7 0 0 1-14 0v-1M12 18v4",
  },
  {
    title: "Reactions and replies",
    body: "React with an emoji or reply to a specific message, just like on your phone. See your customers' reactions as they happen.",
    icon: "M9 17l-5-5 5-5M4 12h11a5 5 0 0 1 5 5v2",
  },
  {
    title: "Sales pipeline",
    body: "Drag leads through stages, track deal value and see what's stuck. Pipeline value updates as you go.",
    icon: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z",
  },
  {
    title: "Follow-up reminders",
    body: "Set a follow-up on any chat. The right person is reminded in the app, by email and on WhatsApp, with a summary every morning.",
    icon: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  },
  {
    title: "Customer history",
    body: "Every stage move, assignment, tag and follow-up is recorded on the customer, so anyone can pick up the conversation.",
    icon: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
  },
  {
    title: "Lead assignment",
    body: "Assign chats by hand, in bulk or automatically round-robin. Teammates are notified the moment a lead is theirs.",
    icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6",
  },
  {
    title: "Broadcasts that land",
    body: "Send approved template messages to tagged audiences, schedule them ahead and watch delivery and read rates live.",
    icon: "M3 11l15-6v14L3 13v-2zM11.6 16.8a3 3 0 1 1-5.8-1.6",
  },
  {
    title: "Automations",
    body: "Welcome new contacts, answer keywords, tag hot leads, create follow-ups and reply outside business hours.",
    icon: "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
  },
  {
    title: "Contacts and segments",
    body: "Import from CSV, tag and filter by stage, owner or last reply, then act on hundreds of contacts at once.",
    icon: "M4 6h16M7 12h10M10 18h4",
  },
  {
    title: "Reports and analytics",
    body: "Conversation volume, first-response time by teammate, broadcast results and pipeline value. Export reports as CSV.",
    icon: "M3 3v18h18M7 15l4-4 3 3 5-6",
  },
  {
    title: "Built for agencies",
    body: "Run every client in its own workspace with its own number and team. White-label the app with your brand on plans that include it.",
    icon: "M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1",
  },
];

const HIGHLIGHTS = [
  ["Official WhatsApp Cloud API", "No unofficial tools, no ban risk"],
  [`${TRIAL_DAYS}-day free trial`, "No card needed to start"],
  ["Try it in sandbox mode", "Simulated customers before you connect"],
  ["UPI AutoPay, cards, netbanking", "Monthly billing through Razorpay"],
];

const DEEP_DIVES: { kicker: string; title: string; body: string; points: string[]; visual: "chat" | "remind" | "report" }[] = [
  {
    kicker: "Team inbox",
    title: "Reply like you would on your phone, as a whole team",
    body: "Everyone works from one WhatsApp number without sharing a phone. Conversations stay organised, and nobody replies twice.",
    points: [
      "Reply to a specific message and react with emoji",
      "Voice notes, photos, videos and documents, with drag-and-drop",
      "Internal notes your customer never sees",
      "Quick replies, emoji picker and search across every chat",
    ],
    visual: "chat",
  },
  {
    kicker: "Follow-ups",
    title: "No lead goes cold because someone forgot",
    body: "Add a follow-up from the chat, or let an automation create one. The right person is reminded wherever they are.",
    points: [
      "Reminders in the app, by email and on WhatsApp",
      "A morning summary of today's and overdue follow-ups",
      "Assign follow-ups to any teammate",
      "Automations can create follow-ups from keywords",
    ],
    visual: "remind",
  },
  {
    kicker: "Pipeline and reports",
    title: "Know what's working, and who needs help",
    body: "See every lead's stage and value, how fast your team replies, and how your broadcasts perform.",
    points: [
      "Drag-and-drop pipeline with deal values",
      "First-response time and replies per teammate",
      "Broadcast delivery and read rates",
      "Customer history on every contact, and CSV export",
    ],
    visual: "report",
  },
];

const USE_CASES = [
  ["Retail and D2C", "Answer product questions, send order updates and run festive-season broadcasts to tagged buyers.", "M6 7h12l-1 13H7L6 7zM9 7a3 3 0 0 1 6 0"],
  ["Real estate", "Route new enquiries round-robin, track site visits as pipeline stages and never miss a call-back.", "M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6"],
  ["Education and coaching", "Handle admissions enquiries, send batch reminders and follow up with every interested parent.", "M2 9l10-5 10 5-10 5-10-5zM6 11v5c3 2 9 2 12 0v-5"],
  ["Clinics and salons", "Confirm appointments, answer common questions after hours and follow up after visits.", "M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z"],
  ["Restaurants and bakeries", "Take custom orders over chat, share menus as PDFs and remind staff about pickups.", "M4 11h16M5 11a7 7 0 0 1 14 0M3 15h18l-1 4H4l-1-4z"],
  ["Marketing agencies", "Manage each client in its own workspace and number, with your own brand on the app.", "M3 21h18M5 21V7l7-4 7 4v14"],
];

const SECURITY = [
  ["Encrypted tokens", "WhatsApp access tokens are encrypted at rest and never sent to the browser."],
  ["Roles and permissions", "Owners, admins and agents each see and change only what they should."],
  ["Activity log", "Changes to settings, team and billing are recorded."],
  ["Opt-outs respected", "Customers who reply STOP are left out of broadcasts automatically."],
];

const FAQ = [
  [
    "Do I need the WhatsApp Business API?",
    `Yes. ${APP_NAME} connects to the official WhatsApp Business Platform (Cloud API) from Meta, so there's no risk of your number being banned for using unofficial tools. You can try everything in sandbox mode first, then connect your number from Settings in a few minutes.`,
  ],
  [
    "Who pays for WhatsApp messages?",
    "Meta charges per message directly to your WhatsApp Business account. Your plan here covers the CRM: inbox, team seats, automations and broadcasts. Replies inside the 24-hour customer service window are free from Meta.",
  ],
  [
    "Can I use my existing number?",
    "Yes, as long as it isn't currently registered on the WhatsApp or WhatsApp Business app. You can move it to the API, or use a new number.",
  ],
  [
    "How does billing work?",
    `Every account starts with a ${TRIAL_DAYS}-day free trial, no card needed. After that, pay monthly by card, UPI AutoPay or netbanking through Razorpay. Cancel anytime; you keep access until the end of the period.`,
  ],
  [
    "How do follow-up reminders reach my team?",
    "Each teammate chooses: in the app (always on), by email when a follow-up is due, a morning summary email, and on WhatsApp from your business number. WhatsApp reminders outside the 24-hour window use a template you approve once.",
  ],
  [
    "Can several people use one WhatsApp number?",
    "Yes. Your whole team replies from the same business number, each with their own login. Assign chats so nobody replies twice.",
  ],
  [
    "Can I bring my existing contacts?",
    "Yes. Import a CSV with names, numbers and tags, and export your contacts or any report whenever you like.",
  ],
  [
    "Is my data safe?",
    "Access tokens are encrypted at rest, every request is checked against your workspace, and you can export your contacts as CSV whenever you like.",
  ],
];

const MOCK_CHATS: [string, string, number][] = [
  ["Ananya Gupta", "And what would the price be?", 2],
  ["Rohan Mehta", "Proposal looks good 👍", 0],
  ["Vikram Singh", "Are you open on Sunday?", 1],
  ["Fatima Khan", "menu please", 0],
];


const Tick = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

function ChatVisual() {
  return (
    <div className="l-vis l-vis-chat" aria-hidden="true">
      <div className="l-bubble in">Can I get the 2kg truffle by Saturday?</div>
      <div className="l-bubble out l-quoted">
        <span className="l-quote">
          <b>Ananya</b>Can I get the 2kg truffle by Saturday?
        </span>
        Yes! ₹1,800 with delivery 🎂
        <span className="l-react">❤️</span>
      </div>
      <div className="l-bubble out l-voice">
        <span className="l-play">▶</span>
        <span className="l-wave">
          {[6, 12, 8, 16, 10, 18, 7, 14, 9, 15, 6, 11, 8, 13, 6].map((h, i) => (
            <i key={i} style={{ height: h }} />
          ))}
        </span>
        <span className="small">0:12</span>
      </div>
      <div className="l-bubble note">Note: offer the weekend delivery slot</div>
    </div>
  );
}

function RemindVisual() {
  return (
    <div className="l-vis l-vis-remind" aria-hidden="true">
      {[
        ["l-ch-app", "In the app", "Follow-up due: Send price quote", "Ananya Gupta · now"],
        ["l-ch-mail", "Email", "Your follow-ups today: 2 overdue, 3 due today", "8:00 AM summary"],
        ["l-ch-wa", "WhatsApp", "⏰ Follow-up due: Call Rohan about the proposal", "From your business number"],
      ].map(([cls, ch, title, sub]) => (
        <div key={ch} className={`l-notif ${cls}`}>
          <span className="l-notif-dot" />
          <div>
            <div className="l-notif-ch">{ch}</div>
            <div className="l-notif-t">{title}</div>
            <div className="l-notif-s">{sub}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ReportVisual() {
  const stages: [string, number][] = [["New lead", 92], ["Contacted", 64], ["Qualified", 41], ["Proposal", 26], ["Won", 15]];
  return (
    <div className="l-vis l-vis-report" aria-hidden="true">
      <div className="l-kpis">
        {[["Median first reply", "4m"], ["Open chats", "23"], ["Pipeline", "₹1.6L"]].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {stages.map(([s, w]) => (
        <div key={s} className="l-bar">
          <span>{s}</span>
          <i style={{ width: `${w}%` }} />
        </div>
      ))}
      <div className="l-vis-note">Sample data</div>
    </div>
  );
}

const VISUALS = { chat: ChatVisual, remind: RemindVisual, report: ReportVisual };

export default async function Landing() {
  // The rest of the page still works if the database is down.
  const plans = await loadPlans().then(onSale, (e) => (console.error("Could not load plans", e), []));
  const signedIn = !!(await readSession((await cookies()).get(SESSION_COOKIE)?.value));
  return (
    <div className="landing">
      <header className="l-nav">
        <div className="l-wrap row">
          <Link href="/" className="brand" style={{ color: "var(--text)", padding: 0 }}>
            <div className="brand-mark">{APP_NAME.slice(0, 1)}</div> {APP_NAME}
          </Link>
          <span className="spacer" />
          <nav className="row l-links">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#use-cases">Use cases</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          {signedIn ? (
            <Link className="btn btn-primary" href="/dashboard">
              Open app
            </Link>
          ) : (
            <>
              <Link className="btn btn-ghost" href="/login">
                Sign in
              </Link>
              <Link className="btn btn-primary" href="/signup">
                Start free trial
              </Link>
            </>
          )}
        </div>
      </header>

      <section className="l-hero">
        <div className="l-wrap l-hero-grid">
          <div>
            <span className="l-eyebrow">Official WhatsApp Business API</span>
            <h1>Turn WhatsApp chats into sales, as a team.</h1>
            <p className="l-lead">
              {APP_NAME} gives small businesses and agencies a shared WhatsApp inbox, a sales pipeline, broadcasts and automations, all in one
              simple app.
            </p>
            <div className="row wrap" style={{ gap: 10 }}>
              <Link className="btn btn-primary btn-lg" href="/signup">
                Start your {TRIAL_DAYS}-day free trial
              </Link>
              <a className="btn btn-lg" href="#pricing">
                See pricing
              </a>
            </div>
            <p className="faint small" style={{ marginTop: 10 }}>
              No card needed · Set up in minutes · Cancel anytime
            </p>
          </div>
          <div className="l-mock" aria-hidden>
            <div className="l-mock-side">
              {MOCK_CHATS.map(([n, m, u], i) => (
                <div key={n} className={`l-mock-row ${i === 0 ? "on" : ""}`}>
                  <div className="avatar sm">
                    {n
                      .split(" ")
                      .map((x) => x[0])
                      .join("")}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="l-mock-name">{n}</div>
                    <div className="l-mock-msg">{m}</div>
                  </div>
                  {u > 0 && <span className="l-mock-unread">{u}</span>}
                </div>
              ))}
            </div>
            <div className="l-mock-chat">
              <div className="l-bubble in">Hi! Do you make eggless chocolate truffle cakes?</div>
              <div className="l-bubble out">Hi Ananya! Yes, all our cakes are available eggless 🍫</div>
              <div className="l-bubble in">Great, I need a 2kg one for Saturday. And what would the price be?</div>
              <div className="l-bubble note">Note from Priya: offer the weekend delivery slot</div>
              <div className="l-mock-tags">
                <span className="chip">hot-lead</span>
                <span className="chip">Qualified · ₹2,400</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="l-highlights">
        <div className="l-wrap l-hl-grid">
          {HIGHLIGHTS.map(([t, s]) => (
            <div key={t} className="l-hl">
              <span className="l-hl-ic">
                <Tick />
              </span>
              <div>
                <b>{t}</b>
                <span>{s}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="l-section">
        <div className="l-wrap">
          <h2 className="l-h2">Everything your team needs on WhatsApp</h2>
          <p className="l-sub">Stop sharing one phone. Give everyone access, keep every conversation organised and follow up on time.</p>
          <div className="l-features">
            {FEATURES.map((f) => (
              <div key={f.title} className="l-feature">
                <div className="l-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d={f.icon} />
                  </svg>
                </div>
                <h3>{f.title}</h3>
                <p className="muted">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {DEEP_DIVES.map((d, i) => {
        const Visual = VISUALS[d.visual];
        return (
          <section key={d.kicker} className={`l-section l-deep ${i % 2 ? "" : "l-alt"}`}>
            <div className={`l-wrap l-deep-grid ${i % 2 ? "flip" : ""}`}>
              <div>
                <div className="l-eyebrow">{d.kicker}</div>
                <h2 className="l-h2 l-left">{d.title}</h2>
                <p className="l-deep-body">{d.body}</p>
                <ul className="l-points">
                  {d.points.map((p) => (
                    <li key={p}>
                      <span className="l-hl-ic">
                        <Tick />
                      </span>
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
              <Visual />
            </div>
          </section>
        );
      })}

      <section id="how" className="l-section">
        <div className="l-wrap">
          <h2 className="l-h2">Live in three steps</h2>
          <div className="l-steps">
            {[
              ["Create your account", "Sign up free and explore in sandbox mode with simulated customers."],
              ["Connect WhatsApp", "Paste your phone number ID and access token from Meta. We'll verify the connection."],
              ["Invite your team", "Add teammates, set up automations and start replying together."],
            ].map(([t, b], i) => (
              <div key={t} className="l-step">
                <div className="l-step-n">{i + 1}</div>
                <h3>{t}</h3>
                <p className="muted">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="use-cases" className="l-section l-alt">
        <div className="l-wrap">
          <h2 className="l-h2">Made for businesses that sell on WhatsApp</h2>
          <p className="l-sub">From a single shop to an agency running dozens of clients.</p>
          <div className="l-cases">
            {USE_CASES.map(([t, b, icon]) => (
              <div key={t} className="l-case">
                <div className="l-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d={icon} />
                  </svg>
                </div>
                <h3>{t}</h3>
                <p className="muted">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="l-section">
        <div className="l-wrap">
          <h2 className="l-h2">Safe for your business and your customers</h2>
          <p className="l-sub">Built on Meta&apos;s official platform, with the controls a growing team needs.</p>
          <div className="l-security">
            {SECURITY.map(([t, b]) => (
              <div key={t} className="l-sec">
                <span className="l-hl-ic">
                  <Tick />
                </span>
                <div>
                  <b>{t}</b>
                  <p className="muted">{b}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="l-section l-alt">
        <div className="l-wrap">
          <h2 className="l-h2">Simple pricing</h2>
          <p className="l-sub">Start with a {TRIAL_DAYS}-day free trial. Prices in INR per month{plans.length > 0 && plans.every((p) => p.gst) ? ", plus GST" : ""}.</p>
          <div className="plans">
            {plans.map((p) => {
              return (
                <div key={p.id} className={`card plan ${p.popular ? "plan-highlight" : ""}`}>
                  <div className="row">
                    <h3 style={{ margin: 0 }}>{p.name}</h3>
                    {p.popular && <span className="badge green">Most popular</span>}
                  </div>
                  <div className="plan-price">
                    ₹{p.price.toLocaleString("en-IN")}
                    <span className="muted small"> /month{p.gst ? " + GST" : ""}</span>
                  </div>
                  <p className="muted small">{p.tagline}</p>
                  <ul className="ticks">
                    {planFeatures(p).map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                  <Link className={`btn ${p.popular ? "btn-primary" : ""}`} href={`/signup?plan=${p.id}`}>
                    Start free trial
                  </Link>
                </div>
              );
            })}
          </div>
          <p className="faint small" style={{ textAlign: "center", marginTop: 12 }}>
            WhatsApp message charges are billed by Meta to your WhatsApp Business account.
          </p>
        </div>
      </section>

      <section id="faq" className="l-section">
        <div className="l-wrap" style={{ maxWidth: 760 }}>
          <h2 className="l-h2">Questions</h2>
          {FAQ.map(([q, a]) => (
            <details key={q} className="l-faq">
              <summary>{q}</summary>
              <p className="muted">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="l-cta">
        <div className="l-wrap" style={{ textAlign: "center" }}>
          <h2 className="l-h2" style={{ color: "#fff" }}>
            Ready to sell more on WhatsApp?
          </h2>
          <p style={{ color: "#b9cbc4", marginBottom: 18 }}>Set up your team inbox today. It takes about five minutes.</p>
          <Link className="btn btn-lg l-cta-btn" href="/signup">
            Start your free trial
          </Link>
        </div>
      </section>

      <footer className="l-foot">
        <div className="l-wrap row wrap">
          <span>
            © {new Date().getFullYear()} {APP_NAME}
          </span>
          <span className="spacer" />
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Contact</a>
        </div>
      </footer>
    </div>
  );
}
