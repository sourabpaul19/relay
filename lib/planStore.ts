// Reads and saves subscription plans. Always read from the database, never cached: limits and prices
// must be right the moment an admin changes them.
import type { Plan as PlanRow } from "./generated/prisma/client";
import { prisma } from "./db";
import { HttpError } from "./errors";
import { TRIAL, type Plan } from "./plans";

const toPlan = (r: PlanRow): Plan => ({
  id: r.id,
  name: r.name,
  price: r.price,
  gst: r.gst,
  tagline: r.tagline,
  limits: { workspaces: r.maxWorkspaces, seats: r.maxSeats, contacts: r.maxContacts, broadcastsPerMonth: r.maxBroadcasts },
  whiteLabel: r.whiteLabel,
  extras: r.extras,
  popular: r.popular,
  active: r.active,
});

/** Every plan, hidden ones too: the trial first, then in the order customers see them. */
export async function loadPlans(): Promise<Plan[]> {
  const rows = await prisma.plan.findMany({ orderBy: [{ sort: "asc" }, { price: "asc" }, { id: "asc" }] });
  return rows.map(toPlan).sort((a, b) => Number(b.id === TRIAL) - Number(a.id === TRIAL));
}

/** On sale: what the pricing page and Billing offer. */
export const onSale = (plans: Plan[]) => plans.filter((p) => p.id !== TRIAL && p.active);

/** A plan by id. Plans in use can't be deleted, so the trial is only a safety net for bad data. */
export function planIn(plans: Plan[], id: string): Plan {
  const p = plans.find((x) => x.id === id) ?? plans.find((x) => x.id === TRIAL);
  if (!p) throw new Error("The Plan table is empty. Run: npx prisma migrate deploy");
  return p;
}

export async function getPlan(id: string): Promise<Plan> {
  const row = await prisma.plan.findUnique({ where: { id } });
  return row ? toPlan(row) : planIn(await loadPlans(), id);
}

const MAX_PRICE = 1_000_000;
const MAX_LIMIT = 100_000_000;

export type PlanInput = {
  name: string; tagline: string; price: number; gst: boolean; whiteLabel: boolean; popular: boolean; active: boolean; extras: string[];
  maxWorkspaces: number; maxSeats: number; maxContacts: number; maxBroadcasts: number;
};

/** Checks what an admin typed. The trial has no price and is always available. */
export function parsePlan(b: Record<string, unknown>, trial = false): PlanInput {
  const text = (v: unknown, max: number, label: string) => {
    const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
    if (s.length > max) throw new HttpError(400, `${label} can be at most ${max} characters.`);
    return s;
  };
  const whole = (v: unknown, label: string, min: number, max: number) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new HttpError(400, `${label} must be a whole number from ${min} to ${max.toLocaleString("en-IN")}.`);
    }
    return n;
  };
  const name = text(b.name, 40, "The plan name");
  if (!name) throw new HttpError(400, "Enter a plan name.");
  const extras = (Array.isArray(b.extras) ? b.extras : String(b.extras ?? "").split("\n")).map((l) => text(l, 80, "Each extra line")).filter(Boolean);
  if (extras.length > 12) throw new HttpError(400, "Use at most 12 extra lines.");
  return {
    name,
    tagline: text(b.tagline, 100, "The tagline"),
    price: trial ? 0 : whole(b.price, "The price", 1, MAX_PRICE),
    gst: trial ? false : b.gst === true,
    whiteLabel: b.whiteLabel === true,
    popular: !trial && b.popular === true,
    active: trial || b.active === true,
    extras: [...new Set(extras)],
    maxWorkspaces: whole(b.maxWorkspaces, "WhatsApp numbers", 1, MAX_LIMIT),
    maxSeats: whole(b.maxSeats, "Team members", 1, MAX_LIMIT),
    maxContacts: whole(b.maxContacts, "Contacts", 1, MAX_LIMIT),
    maxBroadcasts: whole(b.maxBroadcasts, "Broadcast messages", 1, MAX_LIMIT),
  };
}

/** An id for a new plan, from its name. It never changes afterwards, even if the plan is renamed. */
export function planSlug(name: string, taken: string[]) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "plan";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}
