// Who a broadcast goes to. Browser-safe: the form, the API and the sender share these rules.
import type { Prisma } from "./generated/prisma/client";
import { HttpError } from "./errors";
import { cleanTag, tagWhere } from "./util";

export type Audience = {
  tags: string[];
  /** With several tags: contacts carrying any of them, or all of them. */
  match: "any" | "all";
  stage: string; // stage id | ""
  activity: Activity | "";
};

/** Based on the customer's own last message, so sending a broadcast doesn't make everyone "recent". */
export const ACTIVITIES = {
  recent7: "Messaged you in the last 7 days",
  recent30: "Messaged you in the last 30 days",
  recent90: "Messaged you in the last 90 days",
  quiet30: "Quiet for over 30 days",
  quiet90: "Quiet for over 90 days",
  never: "Never messaged you",
} as const;
export type Activity = keyof typeof ACTIVITIES;

export const EVERYONE: Audience = { tags: [], match: "any", stage: "", activity: "" };

/** Strict: anything it doesn't understand is refused, because ignoring a filter would message more people. */
export function readAudience(v: unknown): Audience {
  const bad = () => new HttpError(400, "Choose the audience again.");
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw bad();
  const { tags = [], match = "any", stage = "", activity = "" } = v as Record<string, unknown>;
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== "string" || !cleanTag(t))) throw bad();
  if (tags.length > 20) throw new HttpError(400, "Choose at most 20 tags.");
  if (match !== "any" && match !== "all") throw bad();
  if (typeof stage !== "string" || stage.length > 100) throw bad();
  if (typeof activity !== "string" || (activity && !Object.hasOwn(ACTIVITIES, activity))) throw bad();
  return { tags: [...new Set((tags as string[]).map(cleanTag))], match, stage, activity: activity as Activity | "" };
}

/** The saved audience. Broadcasts made before audiences existed only have a tag. */
export const savedAudience = (b: { audience: string; tag: string }): Audience =>
  b.audience ? readAudience(JSON.parse(b.audience)) : { ...EVERYONE, tags: b.tag ? [cleanTag(b.tag)] : [] };

const daysAgo = (n: number, now: Date) => new Date(now.getTime() - n * 86_400_000);

/** Contacts this audience reaches. People who opted out are never included. */
export function audienceWhere(workspaceId: string, a: Audience, now = new Date()): Prisma.ContactWhereInput {
  const and: Prisma.ContactWhereInput[] = [{ workspaceId, optedOut: false }];
  if (a.tags.length) and.push({ [a.match === "all" ? "AND" : "OR"]: a.tags.map(tagWhere) });
  if (a.stage) and.push({ stageId: a.stage });
  const m = a.activity.match(/^(recent|quiet)(\d+)$/);
  if (m) and.push({ lastInboundAt: { [m[1] === "recent" ? "gte" : "lt"]: daysAgo(Number(m[2]), now) } });
  if (a.activity === "never") and.push({ lastInboundAt: null });
  return { AND: and };
}

/** Short labels for a list, e.g. ["vip or repeat", "Stage: Won"]. Empty means everyone. */
export function audienceLabels(a: Audience, stages: { id: string; name: string }[]): string[] {
  return [
    a.tags.join(a.match === "all" ? " + " : " or "),
    a.stage ? `Stage: ${stages.find((s) => s.id === a.stage)?.name ?? "deleted stage"}` : "",
    a.activity ? ACTIVITIES[a.activity] : "",
  ].filter(Boolean);
}
