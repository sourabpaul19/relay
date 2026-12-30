// Demo data: one agency user managing two client workspaces (sandbox mode).
// Login: demo@example.com / demo1234
import { prisma } from "../lib/db";
import type { Prisma } from "../lib/generated/prisma/client";

type Msg = [dir: "in" | "out" | "note", body: string, minsAgo: number];
type SeedContact = {
  phone: string; name: string; company?: string; email?: string; tags?: string[]; deal?: number;
  stage: number; status?: string; unread?: number; mine?: boolean; agent?: boolean; msgs: Msg[];
  task?: [title: string, dueInMins: number];
};
type SeedData = {
  templates: Omit<Prisma.TemplateUncheckedCreateInput, "workspaceId">[];
  automations: (stage: (i: number) => string) => Omit<Prisma.AutomationUncheckedCreateInput, "workspaceId">[];
  contacts: SeedContact[];
};
import bcrypt from "bcryptjs";

const EMAIL = "demo@example.com";

const STAGES = [
  ["New lead", "#3b82f6"],
  ["Contacted", "#8b5cf6"],
  ["Qualified", "#f59e0b"],
  ["Proposal sent", "#ec4899"],
  ["Won", "#10b981"],
  ["Lost", "#94a3b8"],
];

const ago = (mins: number) => new Date(Date.now() - mins * 60000);
const tags = (arr: string[]) => (arr.length ? `,${arr.join(",")},` : ",");

async function makeWorkspace(accountId: string, userId: string, agentId: string | null, name: string, data: SeedData) {
  const ws = await prisma.workspace.create({
    data: {
      name,
      accountId,
      quickReplies: {
        create: [
          { shortcut: "thanks", body: "Thank you for reaching out! Anything else I can help with?" },
          { shortcut: "address", body: "We're at 12 MG Road, Bengaluru. Google Maps: https://maps.google.com/?q=MG+Road+Bengaluru" },
          { shortcut: "payment", body: "You can pay by UPI to bloombakery@upi or by card on delivery." },
        ],
      },
      timezone: "Asia/Kolkata",
      memberships: {
        create: [
          { userId, role: "owner" },
          ...(agentId ? [{ userId: agentId, role: "agent" }] : []),
        ],
      },
      stages: { create: STAGES.map(([n, c], i) => ({ name: n, color: c, position: i })) },
    },
    include: { stages: { orderBy: { position: "asc" } } },
  });
  const stage = (i: number) => ws.stages[i].id;

  for (const t of data.templates) {
    await prisma.template.create({ data: { workspaceId: ws.id, status: "APPROVED", ...t } });
  }
  await prisma.automation.createMany({
    data: data.automations(stage).map((a) => ({ workspaceId: ws.id, ...a })),
  });

  for (const c of data.contacts) {
    const lastInbound = c.msgs.filter((m) => m[0] === "in").map((m) => m[2]);
    const last = c.msgs[c.msgs.length - 1];
    const contact = await prisma.contact.create({
      data: {
        workspaceId: ws.id,
        phone: c.phone,
        name: c.name,
        company: c.company || "",
        email: c.email || "",
        tags: tags(c.tags || []),
        dealValue: c.deal || 0,
        stageId: stage(c.stage),
        status: c.status || "open",
        unread: c.unread || 0,
        assigneeId: c.mine ? userId : c.agent ? agentId : null,
        lastInboundAt: lastInbound.length ? ago(Math.min(...lastInbound)) : null,
        lastMessageAt: last ? ago(last[2]) : null,
        lastMessagePreview: last ? last[1].slice(0, 120) : "",
        waitingSince: last && last[0] === "in" ? ago(c.msgs.filter((m) => m[0] === "in").slice(-1)[0][2]) : null,
      },
    });
    let waitingFrom = null;
    for (const [dir, body, mins] of c.msgs) {
      await prisma.message.create({
        data: {
          workspaceId: ws.id,
          contactId: contact.id,
          direction: dir === "note" ? "out" : dir,
          kind: dir === "note" ? "note" : "text",
          status: dir === "in" ? "received" : dir === "note" ? "note" : "read",
          body,
          senderId: dir === "in" ? null : userId,
          createdAt: ago(mins),
          responseTimeSecs: dir === "out" && waitingFrom !== null ? (waitingFrom - mins) * 60 : null,
        },
      });
      if (dir === "in" && waitingFrom === null) waitingFrom = mins;
      if (dir === "out") waitingFrom = null;
    }
    if (c.task) {
      await prisma.task.create({
        data: {
          workspaceId: ws.id,
          contactId: contact.id,
          title: c.task[0],
          dueAt: ago(-c.task[1]),
          assigneeId: userId,
        },
      });
    }
  }
  return ws;
}

/** The platform admin is its own account, with no workspace: it signs in at /admin/login. */
const ADMIN_EMAIL = "admin@example.com";
async function ensurePlatformAdmin() {
  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { isSuperAdmin: true },
    create: { email: ADMIN_EMAIL, name: "Platform Admin", isSuperAdmin: true, passwordHash: await bcrypt.hash("demo1234", 10), emailVerifiedAt: new Date() },
  });
  // Customer accounts never carry the platform admin flag (older demo data did).
  await prisma.user.updateMany({ where: { email: { not: ADMIN_EMAIL }, isSuperAdmin: true, memberships: { some: {} } }, data: { isSuperAdmin: false } });
}

async function main() {
  await ensurePlatformAdmin();
  if (await prisma.user.findUnique({ where: { email: EMAIL } })) {
    console.log("Demo data already exists. Run `npm run db:reset` to start fresh.");
    return;
  }
  const user = await prisma.user.create({
    data: { email: EMAIL, name: "Priya Sharma", emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash("demo1234", 10) },
  });
  // Agency account on the Growth plan, managing two client workspaces.
  const account = await prisma.account.create({
    data: {
      name: "Priya's Agency",
      ownerId: user.id,
      plan: "growth",
      status: "active",
      currentPeriodEnd: new Date(Date.now() + 21 * 86400000),
    },
  });
  const agent = await prisma.user.create({
    data: { email: "agent@example.com", name: "Rahul Verma", emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash("demo1234", 10) },
  });

  const bloom = await makeWorkspace(account.id, user.id, agent.id, "Bloom Bakery", {
    templates: [
      {
        name: "welcome_offer",
        category: "MARKETING",
        body: "Hi {{1}}! 🎂 Thanks for choosing Bloom Bakery. Use code {{2}} for 10% off your next order.",
      },
      {
        name: "order_ready",
        category: "UTILITY",
        body: "Hi {{1}}, your order #{{2}} is ready for pickup. See you soon!",
      },
      {
        name: "festive_menu",
        category: "MARKETING",
        body: "Hi {{1}}, our festive menu is here! Reply MENU to see it or ORDER to book a cake.",
      },
    ],
    automations: (stage: (i: number) => string) => [
      {
        name: "Welcome new contacts",
        trigger: "first_message",
        replyText: "Hi {{first_name}}! 👋 Welcome to {{business}}. Reply MENU for our menu or ORDER to book a cake.",
      },
      {
        name: "Menu request",
        trigger: "keyword",
        keywords: "menu,price,prices,rate",
        replyText: "Here's our menu: https://example.com/menu 🍰 Custom cakes start at ₹899.",
        addTag: "menu-request",
      },
      {
        name: "Cake order lead",
        trigger: "keyword",
        keywords: "order,cake,booking",
        replyText: "Lovely! 🎉 Tell us the date, flavour and size, and we'll confirm the price.",
        addTag: "hot-lead",
        stageId: stage(2),
      },
      {
        name: "Away message",
        trigger: "away",
        replyText: "Thanks for your message! We're closed right now (open 9am to 6pm, Mon to Sat) and will reply first thing.",
      },
    ],
    contacts: [
      {
        phone: "919812345001", name: "Ananya Gupta", tags: ["birthday", "hot-lead"], stage: 2, deal: 2400, unread: 2, mine: true,
        msgs: [
          ["in", "Hi! Do you make eggless chocolate truffle cakes?", 95],
          ["out", "Hi Ananya! Yes, all our cakes are available eggless 🍫", 90],
          ["in", "Great, I need a 2kg one for Saturday. Can you deliver to Indiranagar?", 12],
          ["in", "And what would the price be?", 11],
        ],
        task: ["Confirm delivery slot for Saturday cake", 120],
      },
      {
        phone: "919812345002", name: "Rohan Mehta", company: "Mehta & Co", tags: ["corporate"], stage: 3, deal: 18000, agent: true,
        msgs: [
          ["in", "We'd like cupcakes for an office event of 120 people next Friday.", 300],
          ["out", "Sounds fun! Sending over a proposal with 3 options shortly.", 280],
          ["note", "Corporate client, could be recurring monthly. Offer 12% bulk discount.", 275],
          ["out", "Proposal sent to your email. Let us know which option works!", 200],
        ],
        task: ["Follow up on corporate proposal", -60],
      },
      {
        phone: "919812345003", name: "Sneha Iyer", tags: ["repeat-customer"], stage: 4, deal: 1500, status: "closed",
        msgs: [
          ["in", "Picked up the cake, it was perfect! Thank you 😍", 1600],
          ["out", "So happy to hear that, Sneha! See you again soon 💕", 1590],
        ],
      },
      {
        phone: "919812345004", name: "Vikram Singh", tags: [], stage: 0, unread: 1,
        msgs: [["in", "Are you open on Sunday?", 4]],
      },
      {
        phone: "919812345005", name: "Fatima Khan", tags: ["menu-request"], stage: 1, deal: 900,
        msgs: [
          ["in", "menu please", 2000],
          ["out", "Here's our menu: https://example.com/menu 🍰 Custom cakes start at ₹899.", 2000],
        ],
      },
      { phone: "919812345006", name: "Arjun Nair", tags: ["newsletter"], stage: 0, msgs: [] },
      { phone: "919812345007", name: "Kavya Reddy", tags: ["newsletter", "birthday"], stage: 5, msgs: [] },
    ],
  });

  await makeWorkspace(account.id, user.id, null, "Northside Fitness", {
    templates: [
      {
        name: "trial_invite",
        category: "MARKETING",
        body: "Hi {{1}}, claim your free 3-day trial at Northside Fitness this week! Reply YES to book.",
      },
    ],
    automations: (stage: (i: number) => string) => [
      {
        name: "Trial booking",
        trigger: "keyword",
        keywords: "trial,yes,join",
        replyText: "Awesome {{first_name}}! 💪 Our team will call you today to schedule your trial.",
        addTag: "trial",
        stageId: stage(1),
      },
    ],
    contacts: [
      {
        phone: "919900011001", name: "Neha Joshi", tags: ["trial"], stage: 1, deal: 6000, unread: 1, mine: true,
        msgs: [
          ["in", "Do you have evening yoga batches?", 40],
          ["out", "Yes! 6pm and 7:30pm on weekdays.", 35],
          ["in", "Perfect, I want to join the 7:30 one", 5],
        ],
      },
    ],
  });

  await seedHistory(bloom.id, [user.id, agent.id]);

  // A second customer on a free trial, so the admin panel has something to show.
  const other = await prisma.user.create({
    data: { email: "owner@spicegarden.example", name: "Arjun Mehta", emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash("demo1234", 10) },
  });
  const trialAcc = await prisma.account.create({
    data: { name: "Spice Garden", ownerId: other.id, plan: "trial", status: "trialing", trialEndsAt: new Date(Date.now() + 4 * 86400000) },
  });
  await prisma.workspace.create({
    data: {
      name: "Spice Garden",
      accountId: trialAcc.id,
      memberships: { create: { userId: other.id, role: "owner" } },
      stages: { create: STAGES.map(([n, c], i) => ({ name: n, color: c, position: i })) },
    },
  });

  console.log("Seeded demo data. Log in with demo@example.com / demo1234");
}

// 30 days of synthetic conversations so the analytics dashboard has realistic data.
async function seedHistory(workspaceId: string, agents: string[]) {
  const first = ["Aarav", "Diya", "Ishaan", "Saanvi", "Kabir", "Myra", "Vihaan", "Anika", "Reyansh", "Kiara", "Advait", "Navya"];
  const last = ["Shah", "Rao", "Kapoor", "Das", "Menon", "Bose", "Patel", "Jain", "Kulkarni", "Chopra"];
  const asks = ["Do you have eggless options?", "What are your timings?", "Can I order for tomorrow?", "price for 1kg?", "Do you deliver to Koramangala?", "menu please"];
  const replies = ["Yes! All our cakes come eggless 🙂", "We're open 9am to 9pm daily.", "Sure, what flavour would you like?", "1kg starts at ₹899.", "Yes, delivery is free above ₹999."];
  const stages = await prisma.stage.findMany({ where: { workspaceId }, orderBy: { position: "asc" } });
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 70; i++) {
    const daysAgo = Math.floor(rnd() * 30) + 1;
    const start = daysAgo * 1440 - Math.floor(rnd() * 600);
    const response = Math.floor(2 + rnd() * (rnd() < 0.8 ? 25 : 240)); // minutes
    const agent = pick(agents);
    const stageIdx = rnd() < 0.15 ? 4 : rnd() < 0.08 ? 5 : Math.floor(rnd() * 4);
    const c = await prisma.contact.create({
      data: {
        workspaceId,
        phone: `9198${String(30000000 + i * 7919).slice(0, 8)}`,
        name: `${pick(first)} ${pick(last)}`,
        tags: rnd() < 0.4 ? ",newsletter," : ",",
        dealValue: Math.round(rnd() * 40) * 100,
        stageId: stages[stageIdx].id,
        status: "closed",
        assigneeId: agent,
        lastInboundAt: ago(start),
        lastMessageAt: ago(start - response - 3),
        lastMessagePreview: "Thanks!",
        createdAt: ago(start),
      },
    });
    await prisma.message.createMany({
      data: [
        { workspaceId, contactId: c.id, direction: "in", body: pick(asks), status: "received", createdAt: ago(start) },
        { workspaceId, contactId: c.id, direction: "out", body: pick(replies), status: "read", senderId: agent, responseTimeSecs: response * 60, createdAt: ago(start - response) },
        { workspaceId, contactId: c.id, direction: "in", body: "Thanks!", status: "received", createdAt: ago(start - response - 3) },
      ],
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
