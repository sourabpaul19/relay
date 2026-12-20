// Contact list filters, shared by the Contacts page, CSV export and bulk actions
// so "select all matching" acts on exactly the rows the user is looking at.
import type { Prisma } from "./generated/prisma/client";
import { cleanTag } from "./util";

export type ContactFilters = {
  q: string;
  tag: string;
  stage: string; // stage id | "none"
  owner: string; // user id | "none"
  status: string; // open | pending | closed
  consent: string; // subscribed | optedout
  activity: string; // 7d | 30d | inactive30 | never
  created: string; // 7d | 30d | 90d
  sort: string; // recent | created | name | deal | oldest
};

export const FILTER_KEYS = ["q", "tag", "stage", "owner", "status", "consent", "activity", "created", "sort"] as const;

export function readFilters(sp: URLSearchParams | Record<string, string | string[] | undefined>): ContactFilters {
  const get = (k: string) => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    return (Array.isArray(v) ? v[0] : v ?? "").toString().trim().slice(0, 100);
  };
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k)])) as ContactFilters;
}

const ci = (q: string) => ({ contains: q, mode: "insensitive" as const });
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);

export function contactWhere(workspaceId: string, f: ContactFilters): Prisma.ContactWhereInput {
  const and: Prisma.ContactWhereInput[] = [{ workspaceId }];
  if (f.q) {
    const digits = f.q.replace(/[\s+()-]/g, "");
    and.push({
      OR: [
        { name: ci(f.q) },
        { email: ci(f.q) },
        { company: ci(f.q) },
        { notes: ci(f.q) },
        ...(/^\d{3,}$/.test(digits) ? [{ phone: { contains: digits } }] : []),
      ],
    });
  }
  if (f.tag) and.push({ tags: { contains: `,${cleanTag(f.tag)},` } });
  if (f.stage) and.push({ stageId: f.stage === "none" ? null : f.stage });
  if (f.owner) and.push({ assigneeId: f.owner === "none" ? null : f.owner });
  if (["open", "pending", "closed"].includes(f.status)) and.push({ status: f.status });
  if (f.consent === "optedout") and.push({ optedOut: true });
  if (f.consent === "subscribed") and.push({ optedOut: false });
  if (f.activity === "7d") and.push({ lastMessageAt: { gte: daysAgo(7) } });
  if (f.activity === "30d") and.push({ lastMessageAt: { gte: daysAgo(30) } });
  if (f.activity === "inactive30") and.push({ lastMessageAt: { lt: daysAgo(30) } });
  if (f.activity === "never") and.push({ lastMessageAt: null });
  if (f.created === "7d") and.push({ createdAt: { gte: daysAgo(7) } });
  if (f.created === "30d") and.push({ createdAt: { gte: daysAgo(30) } });
  if (f.created === "90d") and.push({ createdAt: { gte: daysAgo(90) } });
  return { AND: and };
}

export function contactOrder(sort: string): Prisma.ContactOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ name: "asc" }, { phone: "asc" }];
    case "created":
      return [{ createdAt: "desc" }];
    case "oldest":
      return [{ createdAt: "asc" }];
    case "deal":
      return [{ dealValue: "desc" }, { createdAt: "desc" }];
    default:
      return [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }];
  }
}
