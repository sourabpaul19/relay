"use client";
// Pieces of a chat message: hover actions (react, reply, copy), reactions, quoted message, reply bar,
// and the history lines (stage moves, assignments…) shown between messages.
import { useState } from "react";
import { isMediaPlaceholder, mediaLabel } from "@/lib/util";
import { EmojiPicker } from "./EmojiPicker";
import { Icon } from "./Icons";

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "✅"];

export type Quoted = {
  id: string;
  body: string;
  direction: string;
  kind: string;
  sender: { name: string } | null;
  media: { id: string; kind: string; fileName: string } | null;
};

/** One line of text describing a quoted message. */
export function quoteText(q: Pick<Quoted, "body" | "media">) {
  if (q.media && isMediaPlaceholder(q.body, q.media.kind, q.media.fileName)) return mediaLabel(q.media.kind, q.media.fileName);
  return q.body.replace(/\s+/g, " ").slice(0, 160);
}

export function quoteAuthor(q: Pick<Quoted, "direction" | "kind" | "sender">, customer: string) {
  if (q.direction === "in") return customer;
  if (q.kind === "note") return `Note · ${q.sender?.name ?? "Team"}`;
  return q.sender?.name ?? "You";
}

export function QuotedMessage({ q, customer, onJump }: { q: Quoted; customer: string; onJump: (id: string) => void }) {
  return (
    <button type="button" className={`quote ${q.direction === "in" ? "in" : "out"}`} onClick={() => onJump(q.id)} title="Go to message">
      <span className="quote-who">{quoteAuthor(q, customer)}</span>
      <span className="quote-text">{quoteText(q)}</span>
      {q.media?.kind === "image" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="quote-thumb" src={`/api/media/${q.media.id}`} alt="" loading="lazy" />
      )}
    </button>
  );
}

/** Shown above the message box while replying to a message. */
export function ReplyBar({ q, customer, onCancel }: { q: Quoted; customer: string; onCancel: () => void }) {
  return (
    <div className="reply-bar" role="status">
      <span className="reply-ic">{Icon.reply}</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="quote-who">Replying to {quoteAuthor(q, customer)}</div>
        <div className="quote-text">{quoteText(q)}</div>
      </div>
      <button type="button" className="icon-btn" onClick={onCancel} aria-label="Cancel reply" title="Cancel reply (Esc)">
        {Icon.x}
      </button>
    </div>
  );
}

/** Customer and team reactions under a bubble. Your team's reaction can be removed by clicking it. */
export function Reactions({
  customer,
  team,
  teamBy,
  customerName,
  onRemoveTeam,
}: {
  customer: string | null;
  team: string | null;
  teamBy: string | null;
  customerName: string;
  onRemoveTeam: () => void;
}) {
  if (!customer && !team) return null;
  return (
    <div className="reactions">
      {customer && (
        <span className="reaction" title={`${customerName} reacted ${customer}`}>
          {customer}
        </span>
      )}
      {team && (
        <button type="button" className="reaction mine" title={`${teamBy ?? "Your team"} reacted ${team}. Click to remove.`} onClick={onRemoveTeam}>
          {team}
        </button>
      )}
    </div>
  );
}

/** Hover toolbar on a bubble. */
export function MessageActions({
  out,
  canReact,
  current,
  onReact,
  onReply,
  onCopy,
}: {
  out: boolean;
  canReact: boolean;
  current: string | null;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onCopy?: () => void;
}) {
  const [picker, setPicker] = useState(false);
  return (
    <div className={`msg-actions ${out ? "left" : "right"} ${picker ? "open" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
      {canReact &&
        QUICK_REACTIONS.map((e) => (
          <button
            key={e}
            type="button"
            className={`react-btn ${current === e ? "on" : ""}`}
            onClick={() => onReact(current === e ? "" : e)}
            aria-label={current === e ? `Remove ${e} reaction` : `React ${e}`}
            title={current === e ? "Remove reaction" : `React ${e}`}
          >
            {e}
          </button>
        ))}
      {canReact && (
        <span style={{ position: "relative" }}>
          <button type="button" className="icon-btn" onClick={() => setPicker(!picker)} aria-label="More reactions" title="More reactions">
            {Icon.smile}
          </button>
          {picker && (
            <EmojiPicker
              placement={out ? "up" : "up right"}
              onPick={(e) => {
                setPicker(false);
                onReact(e);
              }}
              onClose={() => setPicker(false)}
            />
          )}
        </span>
      )}
      {canReact && <span className="msg-actions-sep" />}
      <button type="button" className="icon-btn" onClick={onReply} aria-label="Reply" title="Reply">
        {Icon.reply}
      </button>
      {onCopy && (
        <button type="button" className="icon-btn" onClick={onCopy} aria-label="Copy text" title="Copy text">
          {Icon.copy}
        </button>
      )}
    </div>
  );
}

// ---------- Customer history lines ----------

export type ActivityItem = { id: string; type: string; detail: string; actor: string; createdAt: string };

const STATUS: Record<string, string> = { open: "reopened the conversation", pending: "marked it pending", closed: "resolved the conversation" };

export function activityText(a: ActivityItem, money: (n: number) => string) {
  const who = a.actor || "Someone";
  switch (a.type) {
    case "stage":
      return `${who} moved this lead to ${a.detail}`;
    case "assigned":
      return a.detail === "Unassigned" ? `${who} unassigned the conversation` : a.actor === a.detail ? `${who} took the conversation` : `${who} assigned it to ${a.detail}`;
    case "status":
      return `${who} ${STATUS[a.detail] ?? `set status to ${a.detail}`}`;
    case "tag_added":
      return `${who} tagged “${a.detail}”`;
    case "tag_removed":
      return `${who} removed tag “${a.detail}”`;
    case "task_added":
      return `${who} added follow-up “${a.detail}”`;
    case "task_done":
      return `${who} completed “${a.detail}”`;
    case "opted_out":
      return a.actor === "Customer" ? "Customer opted out (replied STOP)" : `${who} marked as opted out`;
    case "opted_in":
      return a.actor === "Customer" ? "Customer opted back in (replied START)" : `${who} marked as subscribed`;
    case "deal":
      return `${who} set deal value to ${money(Number(a.detail) || 0)}`;
    case "appointment":
      return `${who} ${a.detail}`;
    default:
      return `${who}: ${a.type} ${a.detail}`;
  }
}

const ACTIVITY_ICON: Record<string, string> = {
  stage: "pipeline",
  assigned: "user",
  status: "check",
  tag_added: "template",
  tag_removed: "template",
  task_added: "clock",
  task_done: "check",
  deal: "billing",
  appointment: "calendar",
};

export function ActivityLine({ a, money }: { a: ActivityItem; money: (n: number) => string }) {
  const icon = Icon[(ACTIVITY_ICON[a.type] ?? "history") as keyof typeof Icon];
  return (
    <div className="sys-line">
      <span className="sys-ic">{icon}</span>
      <span>{activityText(a, money)}</span>
      <span className="faint">· {new Date(a.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
    </div>
  );
}
