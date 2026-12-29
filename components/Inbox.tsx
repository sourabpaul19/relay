"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, subscribeEvents, uploadMedia, type UploadedMedia } from "@/lib/client";
import { activeConversation } from "@/lib/notify";
import { CHAT_PAGE, MESSAGE_PAGE } from "@/lib/paging";
import { requestIds } from "@/lib/requestId";
import { describeWaError, explainWaError } from "@/lib/waErrors";
import { countVars, fmtAgo, fmtBytes, fmtDateTime, fmtMoney, fmtPhone, fmtTime, initials, isMediaPlaceholder, renderTemplate } from "@/lib/util";
import { EmojiButton } from "./EmojiPicker";
import { Icon } from "./Icons";
import { MediaView, MediaViewer, mediaSrc, type MediaRef } from "./Media";
import { RecorderBar, canRecord, useVoiceRecorder, type VoiceNote } from "./VoiceRecorder";
import ContactAppointments from "./ContactAppointments";
import type { Appt, ApptSettings } from "./AppointmentParts";
import { ActivityLine, activityText, MessageActions, QuotedMessage, Reactions, ReplyBar, type ActivityItem, type Quoted } from "./MessageParts";

type Member = { id: string; name: string };
type StageT = { id: string; name: string; color: string };
type Tpl = { id: string; name: string; body: string; language: string; status: string; headerType: string; headerText: string; footer: string };
type QuickReply = { id: string; shortcut: string; body: string };
const MEDIA_HEADER = ["IMAGE", "VIDEO", "DOCUMENT"];
const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/3gpp,audio/ogg,audio/mpeg,audio/mp4,audio/aac,audio/amr,.m4a,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,text/plain";
/** Checks a file before uploading so people get a clear message straight away. */
function checkFile(f: File): string | null {
  const t = f.type.toLowerCase();
  if (t.startsWith("image/") && !/^image\/(jpeg|png|webp)$/.test(t)) return "WhatsApp only accepts JPG and PNG photos.";
  if (t.startsWith("image/") && f.size > 5 * 1024 * 1024) return "Photos can be up to 5 MB.";
  if (t.startsWith("video/") && !/^video\/(mp4|3gpp)$/.test(t)) return "WhatsApp only accepts MP4 and 3GP videos.";
  if (f.size > 16 * 1024 * 1024) return "Files can be up to 16 MB.";
  return null;
}
type Conv = {
  id: string;
  name: string;
  phone: string;
  lastMessagePreview: string;
  lastMessageAt: string | null;
  unread: number;
  status: string;
  assigneeId: string | null;
  tags: string[];
  stageId: string | null;
  waitingSince: string | null;
  hit?: string | null;
};
type Msg = {
  id: string;
  direction: string;
  kind: string;
  body: string;
  status: string;
  error: string | null;
  createdAt: string;
  templateName: string | null;
  sender: { name: string } | null;
  automation: { name: string } | null;
  broadcast: { name: string } | null;
  appointmentId: string | null;
  media: MediaRef | null;
  replyTo: Quoted | null;
  customerReaction: string | null;
  teamReaction: string | null;
  teamReactionBy: string | null;
};
type Task = { id: string; title: string; dueAt: string; done: boolean; assignee: { name: string } | null };
type Contact = Conv & {
  email: string;
  company: string;
  notes: string;
  tags: string[];
  stageId: string | null;
  dealValue: number;
  optedOut: boolean;
  windowOpen: boolean;
  lastInboundAt: string | null;
  createdAt: string;
};
type History = { received: number; sent: number; notes: number; firstMessageAt: string | null; tasksDone: number };
type Detail = {
  contact: Contact;
  messages: Msg[];
  hasOlder: boolean;
  tasks: Task[];
  appointments: Appt[];
  appointmentSettings: ApptSettings;
  activities: ActivityItem[];
  history: History;
};

type Props = {
  me: string;
  members: Member[];
  stages: StageT[];
  tags: string[];
  templates: Tpl[];
  quickReplies: QuickReply[];
  sandbox: boolean;
  initialId: string | null;
};

const FILTERS = [
  ["open", "Open"],
  ["mine", "Mine"],
  ["unassigned", "Unassigned"],
  ["closed", "Closed"],
] as const;

/** Phones show one pane at a time: the chat list, the chat, or its contact details (globals.css, same width). */
const isPhone = () => window.matchMedia("(max-width: 760px)").matches;

type Adv = { unread: boolean; waiting: boolean; window: boolean; stage: string; tag: string; assignee: string; sort: string };
const NO_ADV: Adv = { unread: false, waiting: false, window: false, stage: "", tag: "", assignee: "", sort: "recent" };

export default function Inbox({ me, members, stages, tags, templates, quickReplies, sandbox, initialId }: Props) {
  const params = useSearchParams();
  const [filter, setFilter] = useState<string>("open");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [adv, setAdv] = useState<Adv>(() => ({
    ...NO_ADV,
    unread: params.get("f") === "unread",
    waiting: params.get("f") === "waiting",
  }));
  const [showFilters, setShowFilters] = useState(false);
  const [convs, setConvs] = useState<Conv[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [activeId, setActiveId] = useState<string | null>(initialId);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [showInfo, setShowInfo] = useState(false); // phones only: contact details in place of the chat
  const [simOpen, setSimOpen] = useState(false);
  const [find, setFind] = useState(params.get("find") || "");
  const filterRef = useRef<HTMLDivElement>(null);

  // Links from search, notifications and the command palette (?c=…&find=…&f=…).
  useEffect(() => {
    const c = params.get("c");
    if (c) setActiveId(c);
    // The phone's own back button, or the Inbox link in the menu. The address bar is already current; `params` can lag.
    else if (activeRef.current && isPhone() && !new URLSearchParams(window.location.search).has("c")) showList();
    setShowInfo(!!c && params.get("info") === "1");
    setFind(params.get("find") || "");
    const f = params.get("f");
    if (f === "unread" || f === "waiting") setAdv((a) => ({ ...a, [f]: true }));
  }, [params]);

  useEffect(() => {
    activeConversation.id = activeId;
    return () => {
      activeConversation.id = null;
    };
  }, [activeId]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 220);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!showFilters) return;
    const close = (e: MouseEvent) => {
      if (!filterRef.current?.contains(e.target as Node)) setShowFilters(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [showFilters]);

  const query = new URLSearchParams({ filter, q: debouncedQ, sort: adv.sort });
  if (adv.unread) query.set("unread", "1");
  if (adv.waiting) query.set("waiting", "1");
  if (adv.window) query.set("window", "1");
  if (adv.stage) query.set("stage", adv.stage);
  if (adv.tag) query.set("tag", adv.tag);
  if (adv.assignee) query.set("assignee", adv.assignee);
  const qs = query.toString();

  // "Load older" raises these limits, so live refreshes keep the older chats and messages on screen.
  const [chatPage, setChatPage] = useState({ qs, limit: CHAT_PAGE });
  const [msgPage, setMsgPage] = useState({ id: activeId, limit: MESSAGE_PAGE });
  const chatLimit = chatPage.qs === qs ? chatPage.limit : CHAT_PAGE;
  const msgLimit = msgPage.id === activeId ? msgPage.limit : MESSAGE_PAGE;
  const [moreChats, setMoreChats] = useState(false);
  const [loadedChats, setLoadedChats] = useState(0); // limit the list on screen was loaded with
  const [loadedMsgs, setLoadedMsgs] = useState(0);
  // Replies can arrive out of order: one older than what is on screen is ignored.
  const listReq = useRef({ sent: 0, shown: 0 });
  const detailReq = useRef({ sent: 0, shown: 0 });

  const loadList = useCallback(async () => {
    const req = ++listReq.current.sent;
    try {
      const r = await api<{ conversations: Conv[]; counts: Record<string, number>; hasMore: boolean }>(`/api/conversations?${qs}&limit=${chatLimit}`);
      if (req < listReq.current.shown) return;
      listReq.current.shown = req;
      setConvs(r.conversations);
      setCounts(r.counts);
      setMoreChats(r.hasMore);
      setLoadedChats(chatLimit);
    } catch {
      /* transient; next poll retries */
    }
  }, [qs, chatLimit]);

  const loadDetail = useCallback(async () => {
    if (!activeId) return;
    const req = ++detailReq.current.sent;
    try {
      const d = await api<Detail>(`/api/conversations/${activeId}?limit=${msgLimit}`);
      if (req < detailReq.current.shown || activeRef.current !== activeId) return;
      detailReq.current.shown = req;
      setDetail(d);
      setLoadedMsgs(msgLimit);
    } catch {
      /* ignore */
    }
  }, [activeId, msgLimit]);

  // Real-time: server-sent events trigger reloads. Polling stays on as a slow safety net,
  // and speeds up whenever the live stream is disconnected.
  const [live, setLive] = useState(false);
  const listRef = useRef(loadList);
  const detailRef = useRef(loadDetail);
  const activeRef = useRef(activeId);
  listRef.current = loadList;
  detailRef.current = loadDetail;
  activeRef.current = activeId;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeEvents(
      (e) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => listRef.current(), 250); // coalesce bursts
        if (e.contactId && e.contactId === activeRef.current) detailRef.current();
      },
      setLive
    );
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, []);

  useEffect(() => {
    loadList();
    const t = setInterval(loadList, live ? 30000 : 4000);
    return () => clearInterval(t);
  }, [loadList, live]);

  useEffect(() => setDetail(null), [activeId]);
  useEffect(() => {
    if (!activeId) return;
    loadDetail();
    const t = setInterval(loadDetail, live ? 30000 : 3000);
    return () => clearInterval(t);
  }, [activeId, loadDetail, live]);

  const refresh = () => {
    loadList();
    loadDetail();
  };

  // On phones each pane is a step in the browser history, so the phone's back button works like ours.
  function pushPane(from: string, to: string) {
    window.history.replaceState({ inboxPane: window.history.state?.inboxPane }, "", from);
    window.history.pushState({ inboxPane: true }, "", to);
  }
  /** Goes back a step if we added one; a chat opened from a link has no list behind it, so swap the address. */
  function popPane(to: string) {
    if (window.history.state?.inboxPane) window.history.back();
    else window.history.replaceState(null, "", to);
  }
  function showList() {
    setActiveId(null);
    listRef.current(); // the chat just read shouldn't still look unread
  }
  function openChat(id: string) {
    if (isPhone()) pushPane("/inbox", `/inbox?c=${id}`);
    setActiveId(id);
  }
  function closeChat() {
    popPane("/inbox");
    showList();
  }
  const chatUrl = () => `/inbox?${new URLSearchParams({ c: activeId ?? "", ...(find && { find }) })}`;
  function openInfo() {
    pushPane(chatUrl(), `${chatUrl()}&info=1`);
    setShowInfo(true);
  }
  function closeInfo() {
    popPane(chatUrl());
    setShowInfo(false);
  }

  const memberName = (id: string | null) => members.find((m) => m.id === id)?.name;
  const stageOf = (id: string | null) => stages.find((s) => s.id === id);

  const pills: [string, () => void][] = [];
  if (adv.unread) pills.push(["Unread", () => setAdv({ ...adv, unread: false })]);
  if (adv.waiting) pills.push(["Waiting for reply", () => setAdv({ ...adv, waiting: false })]);
  if (adv.window) pills.push(["24h window open", () => setAdv({ ...adv, window: false })]);
  if (adv.stage) pills.push([`Stage: ${adv.stage === "none" ? "None" : stageOf(adv.stage)?.name ?? "?"}`, () => setAdv({ ...adv, stage: "" })]);
  if (adv.tag) pills.push([`Tag: ${adv.tag}`, () => setAdv({ ...adv, tag: "" })]);
  if (adv.assignee) pills.push([`Owner: ${memberName(adv.assignee) ?? "?"}`, () => setAdv({ ...adv, assignee: "" })]);
  if (adv.sort !== "recent") pills.push([adv.sort === "oldest" ? "Oldest first" : "Longest waiting first", () => setAdv({ ...adv, sort: "recent" })]);

  return (
    <div className={`inbox ${activeId ? "chat-open" : ""} ${showInfo ? "info-open" : ""}`}>
      {/* -------- Conversation list -------- */}
      <div className="inbox-list">
        <div className="inbox-list-head">
          <div className="row">
            <h1 style={{ fontSize: 19 }}>Inbox</h1>
            <span
              className="dot"
              style={{ background: live ? "var(--brand)" : "var(--line-strong)" }}
              title={live ? "Live: new messages appear instantly" : "Reconnecting… checking every few seconds"}
            />
            <span className="spacer" />
            {sandbox && (
              <button className="btn btn-sm" onClick={() => setSimOpen(true)} title="Pretend a customer sent a message">
                Simulate
              </button>
            )}
          </div>
          <div className="row" ref={filterRef} style={{ position: "relative" }}>
            <div className="input-icon" style={{ flex: 1 }}>
              {Icon.search}
              <input
                className="input"
                placeholder="Search people or messages"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search conversations"
              />
            </div>
            <button
              className={`btn filter-btn ${pills.length ? "" : ""}`}
              style={{ padding: "0 10px" }}
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              title="Filters"
            >
              {Icon.filter}
              {pills.length > 0 && <span className="n">{pills.length}</span>}
            </button>
            {showFilters && (
              <div className="pop" style={{ left: "auto", right: 0 }}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <b>Filter conversations</b>
                  <button className="btn btn-ghost btn-sm" onClick={() => setAdv(NO_ADV)}>Reset</button>
                </div>
                <label className="check"><input type="checkbox" checked={adv.unread} onChange={(e) => setAdv({ ...adv, unread: e.target.checked })} /> Unread only</label>
                <label className="check"><input type="checkbox" checked={adv.waiting} onChange={(e) => setAdv({ ...adv, waiting: e.target.checked })} /> Waiting for our reply</label>
                <label className="check"><input type="checkbox" checked={adv.window} onChange={(e) => setAdv({ ...adv, window: e.target.checked })} /> 24h reply window open</label>
                <label className="field">Owner
                  <select className="select" value={adv.assignee} onChange={(e) => setAdv({ ...adv, assignee: e.target.value })}>
                    <option value="">Anyone</option>
                    {members.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
                  </select>
                </label>
                <label className="field">Pipeline stage
                  <select className="select" value={adv.stage} onChange={(e) => setAdv({ ...adv, stage: e.target.value })}>
                    <option value="">Any stage</option>
                    {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    <option value="none">No stage</option>
                  </select>
                </label>
                <label className="field">Tag
                  <select className="select" value={adv.tag} onChange={(e) => setAdv({ ...adv, tag: e.target.value })}>
                    <option value="">Any tag</option>
                    {tags.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <label className="field">Sort
                  <select className="select" value={adv.sort} onChange={(e) => setAdv({ ...adv, sort: e.target.value })}>
                    <option value="recent">Newest activity first</option>
                    <option value="oldest">Oldest activity first</option>
                    <option value="waiting">Longest waiting first</option>
                  </select>
                </label>
              </div>
            )}
          </div>
          {pills.length > 0 && (
            <div className="pills">
              {pills.map(([label, clear]) => (
                <span key={label} className="pill">
                  {label}
                  <button onClick={clear} aria-label={`Remove filter ${label}`}>×</button>
                </span>
              ))}
            </div>
          )}
          <div className="tabs">
            {FILTERS.map(([k, label]) => (
              <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
                {label}
                {counts[k] ? <span className="n">{counts[k]}</span> : null}
              </button>
            ))}
          </div>
        </div>
        <div className="conv-scroll">
          {convs === null && <div className="empty">Loading…</div>}
          {convs?.length === 0 && (
            <div className="empty">
              <div className="empty-icon">💬</div>
              {debouncedQ || pills.length ? "Nothing matches your search or filters." : "No conversations here."}
              {sandbox && filter === "open" && !debouncedQ && !pills.length && (
                <p className="small" style={{ marginTop: 8 }}>
                  Use <b>Simulate</b> to test without WhatsApp.
                </p>
              )}
            </div>
          )}
          {convs?.map((c) => {
            const st = stageOf(c.stageId);
            const unread = c.unread > 0 && c.id !== activeId;
            return (
              <div key={c.id} className={`conv ${c.id === activeId ? "on" : ""} ${unread ? "is-unread" : ""}`} onClick={() => openChat(c.id)}>
                <div className="avatar">{initials(c.name || c.phone)}</div>
                <div className="conv-main">
                  <div className="conv-top">
                    <span className="conv-name">{c.name || fmtPhone(c.phone)}</span>
                    <span className="faint small" suppressHydrationWarning>{fmtTime(c.lastMessageAt)}</span>
                  </div>
                  <div className="conv-top">
                    <span className="conv-prev">{c.lastMessagePreview}</span>
                    {unread && <span className="unread">{c.unread}</span>}
                  </div>
                  {c.hit && (
                    <div className="conv-hit" title={c.hit}>
                      <Highlight text={c.hit} q={debouncedQ} />
                    </div>
                  )}
                  <div className="conv-meta">
                    {c.waitingSince && c.status !== "closed" && (
                      <span className="waiting" title="Customer is waiting for a reply" suppressHydrationWarning>⏱ {fmtAgo(c.waitingSince)}</span>
                    )}
                    {st && (
                      <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: st.color, width: 6, height: 6 }} />{st.name}</span>
                    )}
                    <span>{c.assigneeId ? `· ${memberName(c.assigneeId) ?? "Teammate"}` : "· Unassigned"}</span>
                    {c.status === "pending" && <span className="badge amber" style={{ height: 17 }}>pending</span>}
                    {c.tags.slice(0, 2).map((t) => <span key={t} className="chip">{t}</span>)}
                  </div>
                </div>
              </div>
            );
          })}
          {moreChats && !!convs?.length && (
            <div className="load-older">
              <button className="btn btn-sm" disabled={loadedChats !== chatLimit} onClick={() => setChatPage({ qs, limit: chatLimit + CHAT_PAGE })}>
                {loadedChats !== chatLimit ? "Loading…" : adv.sort === "recent" ? "Load older chats" : "Load more chats"}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* -------- Thread -------- */}
      {detail ? (
        <Thread
          key={`thread-${detail.contact.id}`}
          detail={detail}
          me={me}
          templates={templates}
          quickReplies={quickReplies}
          sandbox={sandbox}
          find={find}
          onFind={setFind}
          loadingOlder={loadedMsgs !== msgLimit}
          onOlder={() => setMsgPage({ id: activeId, limit: msgLimit + MESSAGE_PAGE })}
          onChange={refresh}
          onBack={closeChat}
          onInfo={openInfo}
        />
      ) : (
        <div className="thread" style={{ display: "grid", placeItems: "center" }}>
          <button className="icon-btn phone-only thread-wait-back" onClick={closeChat} aria-label="Back to chats">{Icon.arrowLeft}</button>
          <div className="empty">
            <div className="empty-icon">{activeId ? "⏳" : "👈"}</div>
            {activeId ? "Loading…" : "Pick a conversation to start replying"}
          </div>
        </div>
      )}

      {/* -------- Contact panel -------- */}
      {detail ? (
        <ContactPanel key={`panel-${detail.contact.id}`} detail={detail} members={members} stages={stages} me={me} sandbox={sandbox} onChange={refresh} onBack={closeInfo} />
      ) : (
        <div className="side-panel" />
      )}

      {simOpen && (
        <Simulator
          defaultPhone={detail?.contact.phone ?? ""}
          defaultName={detail?.contact.name ?? ""}
          onClose={() => setSimOpen(false)}
          onSent={(id) => {
            setSimOpen(false);
            openChat(id);
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** Marks every case-insensitive occurrence of `q` in `text`. */
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

// ------------------------------------------------------------------

function Thread({
  detail,
  me,
  templates,
  quickReplies,
  sandbox,
  find,
  onFind,
  loadingOlder,
  onOlder,
  onChange,
  onBack,
  onInfo,
}: {
  detail: Detail;
  me: string;
  templates: Tpl[];
  quickReplies: QuickReply[];
  sandbox: boolean;
  find: string;
  onFind: (q: string) => void;
  loadingOlder: boolean;
  onOlder: () => void;
  onChange: () => void;
  onBack: () => void;
  onInfo: () => void;
}) {
  const c = detail.contact;
  const customerName = c.name || fmtPhone(c.phone);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lastMsg = useRef<string | undefined>(undefined);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [actionErr, setActionErr] = useState("");

  async function react(m: Msg, emoji: string) {
    setActionErr("");
    try {
      await api(`/api/messages/${m.id}/react`, "POST", { emoji });
      onChange();
    } catch (e) {
      setActionErr((e as Error).message);
    }
  }
  function jumpTo(id: string) {
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-mid="${id}"]`);
    if (!el) {
      setActionErr(detail.hasOlder ? "That message is older than what's loaded here. Use “Load older messages” at the top of the chat." : "That message isn't in this chat any more.");
      return;
    }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.remove("flash");
    void el.offsetWidth; // restart the animation
    el.classList.add("flash");
  }
  const asQuote = (m: Msg): Quoted => ({ id: m.id, body: m.body, direction: m.direction, kind: m.kind, sender: m.sender, media: m.media });

  // Messages and history (stage moves, assignments…) in one timeline.
  type Row = { at: string; msg?: Msg; act?: ActivityItem };
  const rows: Row[] = [
    ...detail.messages.map((m) => ({ at: m.createdAt, msg: m })),
    ...(detail.activities ?? []).map((a) => ({ at: a.createdAt, act: a })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const [searching, setSearching] = useState(!!find);
  const [hitIndex, setHitIndex] = useState(0);
  const term = find.trim().toLowerCase();
  const hits = term ? detail.messages.filter((m) => m.body.toLowerCase().includes(term)).map((m) => m.id) : [];

  useEffect(() => {
    if (find) setSearching(true);
  }, [find]);

  const newestId = detail.messages.at(-1)?.id;
  useEffect(() => {
    if (term) return; // while searching, don't yank the view to the bottom
    if (newestId !== lastMsg.current) {
      lastMsg.current = newestId;
      bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
    }
  }, [newestId, term]);

  // Older messages are added above: keep the ones being read where they are.
  const fromBottom = useRef(0);
  const oldestId = detail.messages[0]?.id;
  const topId = useRef(oldestId);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && topId.current !== oldestId && fromBottom.current) el.scrollTop = el.scrollHeight - fromBottom.current;
    topId.current = oldestId;
  }, [oldestId]);

  // Photos and videos load after the list renders and push it taller: stay pinned to the bottom if we were there.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    let pinned = true;
    const onScroll = () => {
      fromBottom.current = el.scrollHeight - el.scrollTop;
      pinned = fromBottom.current - el.clientHeight < 80;
    };
    const onLoad = () => {
      if (pinned) el.scrollTop = el.scrollHeight;
      fromBottom.current = el.scrollHeight - el.scrollTop;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("load", onLoad, true); // media load events don't bubble; capture them
    el.addEventListener("loadedmetadata", onLoad, true);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("load", onLoad, true);
      el.removeEventListener("loadedmetadata", onLoad, true);
    };
  }, []);

  // Jump to the current match (newest first).
  const hitId = hits.length ? hits[hits.length - 1 - (hitIndex % hits.length)] : null;
  useEffect(() => {
    if (hitId) bodyRef.current?.querySelector(`[data-mid="${hitId}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [hitId]);
  useEffect(() => setHitIndex(0), [term]);

  async function patch(data: Record<string, unknown>) {
    await api(`/api/contacts/${c.id}`, "PATCH", data);
    onChange();
  }

  function closeSearch() {
    setSearching(false);
    onFind("");
  }

  const [dragging, setDragging] = useState(false);
  const fileSink = useRef<((f: File) => void) | null>(null);
  const dragDepth = useRef(0);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  let lastDay = "";
  return (
    <div
      className="thread"
      style={{ position: "relative" }}
      onDragEnter={(e) => {
        if (!hasFiles(e) || !fileSink.current) return;
        e.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (hasFiles(e) && fileSink.current) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const f = e.dataTransfer.files[0];
        if (f) fileSink.current?.(f);
      }}
    >
      {dragging && (
        <div className="drop-zone">
          <div>{Icon.paperclip}Drop to attach</div>
        </div>
      )}
      <div className="thread-head">
        <button className="icon-btn phone-only" onClick={onBack} aria-label="Back to chats">{Icon.arrowLeft}</button>
        <div className="avatar">{initials(c.name || c.phone)}</div>
        <div className="who">
          <div style={{ fontWeight: 600 }}>{c.name || fmtPhone(c.phone)}</div>
          <div className="faint small">
            {fmtPhone(c.phone)}
            {c.optedOut && <span className="badge red" style={{ marginLeft: 6 }}>Opted out</span>}
            {!c.optedOut && (
              <span className={`badge ${c.windowOpen ? "green" : ""}`} style={{ marginLeft: 6, height: 18 }}>
                {c.windowOpen ? "24h window open" : "Window closed"}
              </span>
            )}
          </div>
        </div>
        <button className={`icon-btn ${searching ? "on" : ""}`} onClick={() => (searching ? closeSearch() : setSearching(true))} title="Search in this conversation" aria-label="Search in this conversation">
          {Icon.search}
        </button>
        {c.assigneeId !== me && (
          <button className="btn btn-sm wide-only" onClick={() => patch({ assigneeId: me })} title="Assign to me" aria-label="Assign to me">
            {Icon.user}
            <span className="lbl">Assign to me</span>
          </button>
        )}
        {c.status !== "closed" ? (
          <button className="btn btn-sm" onClick={() => patch({ status: "closed" })} title="Mark resolved" aria-label="Mark resolved">
            {Icon.check}
            <span className="lbl">Resolve</span>
          </button>
        ) : (
          <button className="btn btn-sm" onClick={() => patch({ status: "open" })}>Reopen</button>
        )}
        <select
          className="select wide-only"
          style={{ width: 112, height: 28 }}
          value={c.status}
          onChange={(e) => patch({ status: e.target.value })}
          aria-label="Status"
        >
          <option value="open">Open</option>
          <option value="pending">Pending</option>
          <option value="closed">Closed</option>
        </select>
        <button className="icon-btn phone-only" onClick={onInfo} title="Contact details" aria-label="Contact details">{Icon.info}</button>
      </div>

      {searching && (
        <div className="thread-search">
          <div className="input-icon" style={{ flex: 1 }}>
            {Icon.search}
            <input
              className="input"
              style={{ height: 32 }}
              autoFocus
              placeholder="Find in conversation"
              value={find}
              onChange={(e) => onFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") setHitIndex((i) => i + (e.shiftKey ? -1 + hits.length : 1));
                if (e.key === "Escape") closeSearch();
              }}
            />
          </div>
          <span className="small muted num" style={{ minWidth: 64, textAlign: "center" }}>
            {term ? (hits.length ? `${(hitIndex % hits.length) + 1} of ${hits.length}` : detail.hasOlder ? "No matches yet" : "No matches") : ""}
          </span>
          <button className="icon-btn" disabled={hits.length < 2} onClick={() => setHitIndex((i) => i + 1)} aria-label="Previous (older) match">↑</button>
          <button className="icon-btn" disabled={hits.length < 2} onClick={() => setHitIndex((i) => i - 1 + hits.length)} aria-label="Next (newer) match">↓</button>
          <button className="icon-btn" onClick={closeSearch} aria-label="Close search">{Icon.x}</button>
        </div>
      )}

      <div className="thread-body" ref={bodyRef}>
        {detail.messages.length === 0 && (
          <div className="empty">No messages yet. Start with an approved template below.</div>
        )}
        {detail.hasOlder && (
          <div className="load-older">
            <button className="btn btn-sm" disabled={loadingOlder} onClick={onOlder}>
              {loadingOlder ? "Loading…" : "Load older messages"}
            </button>
          </div>
        )}
        {rows.map((row) => {
          const day = new Date(row.at).toDateString();
          const sep = day !== lastDay;
          lastDay = day;
          const daySep = sep && (
            <div className="day-sep">{new Date(row.at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</div>
          );
          if (row.act) {
            return (
              <div key={row.act.id} style={{ display: "contents" }}>
                {daySep}
                <ActivityLine a={row.act} money={fmtMoney} />
              </div>
            );
          }
          const m = row.msg!;
          const cls = m.kind === "note" ? "note" : m.direction === "out" ? "out" : "in";
          const showBody = !(m.media && isMediaPlaceholder(m.body, m.media.kind, m.media.fileName));
          const sticker = m.media?.kind === "sticker";
          return (
            <div key={m.id} style={{ display: "contents" }}>
              {daySep}
              <div
                data-mid={m.id}
                className={`bubble ${cls} ${sticker ? "sticker" : ""} ${m.status === "failed" ? "failed" : ""} ${m.id === hitId ? "hit" : ""} ${
                  m.customerReaction || m.teamReaction ? "has-reactions" : ""
                }`}
              >
                <MessageActions
                  out={m.direction === "out"}
                  canReact={m.status !== "failed" && (m.kind === "note" || !c.optedOut)}
                  current={m.teamReaction}
                  onReact={(e) => react(m, e)}
                  onReply={() => setReplyTo(m)}
                  onCopy={showBody ? () => navigator.clipboard?.writeText(m.body).catch(() => {}) : undefined}
                />
                {m.replyTo && <QuotedMessage q={m.replyTo} customer={customerName} onJump={jumpTo} />}
                {m.kind === "note" && <div className="bubble-tag">Internal note · {m.sender?.name}</div>}
                {m.kind === "template" && (
                  <div className="bubble-tag">
                    Template: {m.templateName}
                    {m.broadcast && ` · Broadcast "${m.broadcast.name}"`}
                  </div>
                )}
                {m.automation && <div className="bubble-tag">⚡ {m.automation.name}</div>}
                {m.appointmentId && m.direction === "out" && <div className="bubble-tag">📅 Appointment reminder</div>}
                {m.media && <MediaView media={m.media} out={m.direction === "out"} />}
                {showBody && <Highlight text={m.body} q={term ? find.trim() : ""} />}
                <div className="bubble-meta">
                  {m.direction === "out" && m.kind !== "note" && m.sender && <span>{m.sender.name}</span>}
                  <span title={fmtDateTime(m.createdAt)}>{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  {m.direction === "out" && m.kind !== "note" && <Tick status={m.status} />}
                </div>
                {m.status === "failed" && <FailedNote error={m.error} />}
                <Reactions
                  customer={m.customerReaction}
                  team={m.teamReaction}
                  teamBy={m.teamReactionBy}
                  customerName={customerName}
                  onRemoveTeam={() => react(m, "")}
                />
              </div>
            </div>
          );
        })}
      </div>

      {actionErr && (
        <div className="error" style={{ margin: "0 16px 8px" }} role="alert">
          {actionErr}{" "}
          <button className="btn btn-sm btn-ghost" onClick={() => setActionErr("")}>Dismiss</button>
        </div>
      )}
      <Composer
        contact={c}
        templates={templates}
        quickReplies={quickReplies}
        sandbox={sandbox}
        onSent={onChange}
        fileSink={fileSink}
        replyTo={replyTo ? asQuote(replyTo) : null}
        customerName={customerName}
        onCancelReply={() => setReplyTo(null)}
      />
    </div>
  );
}

function AttachButton({ onFile, busy, label = "Attach" }: { onFile: (f: File) => void; busy: boolean; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      {label === "Attach" ? (
        <button type="button" className="icon-btn" disabled={busy} onClick={() => ref.current?.click()} title={busy ? "Uploading…" : "Attach a photo, video or document"} aria-label="Attach file">
          {busy ? "…" : Icon.paperclip}
        </button>
      ) : (
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => ref.current?.click()} title="Attach a photo, video or document">
          📎 {busy ? "Uploading…" : label}
        </button>
      )}
    </>
  );
}

function Tick({ status }: { status: string }) {
  if (status === "queued") return <span title="Sending">🕓</span>;
  if (status === "sent") return <span className="tick" title="Sent">✓</span>;
  if (status === "delivered") return <span className="tick" title="Delivered">✓✓</span>;
  if (status === "read") return <span className="tick read" title="Read">✓✓</span>;
  if (status === "failed") return <span title="Failed" style={{ color: "var(--danger)" }}>⚠</span>;
  return null;
}

function Composer({
  contact,
  templates,
  quickReplies,
  sandbox,
  onSent,
  fileSink,
  replyTo,
  customerName,
  onCancelReply,
}: {
  contact: Contact;
  templates: Tpl[];
  quickReplies: QuickReply[];
  sandbox: boolean;
  onSent: () => void;
  fileSink: React.RefObject<((f: File) => void) | null>;
  replyTo: Quoted | null;
  customerName: string;
  onCancelReply: () => void;
}) {
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"reply" | "note" | "template">(contact.windowOpen ? "reply" : "template");
  const [text, setText] = useState("");
  const [tplId, setTplId] = useState("");
  const [vars, setVars] = useState<string[]>([]);
  const [attachment, setAttachment] = useState<UploadedMedia | null>(null);
  const [preview, setPreview] = useState<{ url: string; type: string; name: string; size: number } | null>(null);
  const recorder = useVoiceRecorder(setErr);
  const [micOk, setMicOk] = useState(false);
  useEffect(() => setMicOk(canRecord()), []);
  const cancelRecording = useRef(recorder.cancel);
  cancelRecording.current = recorder.cancel;
  useEffect(() => {
    if (mode !== "reply") cancelRecording.current();
  }, [mode]);
  const [headerMedia, setHeaderMedia] = useState<UploadedMedia | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qrIndex, setQrIndex] = useState(0);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const tpl = templates.find((t) => t.id === tplId);
  const nVars = tpl ? countVars(tpl.body) : 0;
  const needsHeaderMedia = !!tpl && MEDIA_HEADER.includes(tpl.headerType);
  const replyBlocked = mode === "reply" && !contact.windowOpen;

  // Choosing "Reply" on a message: notes can only be quoted in another note; templates can't quote.
  useEffect(() => {
    if (!replyTo) return;
    if (replyTo.kind === "note") setMode("note");
    else setMode((m) => (m === "template" ? "reply" : m));
    setTimeout(() => textRef.current?.focus(), 0);
  }, [replyTo]);
  const quoting = replyTo && mode !== "template" ? replyTo : null;

  // "/" at the start of the reply opens the quick-reply picker.
  const qrQuery = mode !== "template" && text.startsWith("/") && !text.includes(" ") && !text.includes("\n") ? text.slice(1).toLowerCase() : null;
  const qrMatches = qrQuery === null ? [] : quickReplies.filter((r) => r.shortcut.includes(qrQuery)).slice(0, 6);

  function pickQuickReply(r: QuickReply) {
    const first = contact.name.split(" ")[0] || "";
    setText(r.body.replace(/\{\{\s*first_name\s*\}\}/g, first).replace(/\{\{\s*name\s*\}\}/g, contact.name));
    setQrIndex(0);
  }

  async function upload(f: File, set: (m: UploadedMedia) => void) {
    setErr("");
    const problem = checkFile(f);
    if (problem) {
      setErr(problem);
      return false;
    }
    setUploading(true);
    try {
      set(await uploadMedia(f));
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setUploading(false);
    }
  }

  function clearAttachment() {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
    setAttachment(null);
  }

  /** Attach a file to the reply (from the paperclip, drag and drop, or paste). */
  async function attach(f: File) {
    if (!contact.windowOpen || contact.optedOut) {
      setErr("You can only send files within 24 hours of the customer's last message.");
      return;
    }
    setMode("reply");
    clearAttachment();
    const p = { url: URL.createObjectURL(f), type: f.type, name: f.name, size: f.size };
    setPreview(p);
    const ok = await upload(f, setAttachment);
    if (!ok) {
      URL.revokeObjectURL(p.url);
      setPreview(null);
    }
    textRef.current?.focus();
  }
  useEffect(() => {
    fileSink.current = attach;
    return () => {
      fileSink.current = null;
    };
  });

  // Retrying after a lost connection repeats the same request id, so the customer gets one message.
  const [ids] = useState(requestIds);
  async function post(payload: Record<string, unknown>) {
    const r = await api<{ error?: string }>("/api/messages", "POST", { ...payload, requestId: ids.idFor(payload) });
    ids.done();
    return r;
  }

  const voiceUpload = useRef<{ file: File; media: UploadedMedia } | null>(null); // kept for a retry
  async function sendVoice(n: VoiceNote) {
    setErr("");
    setBusy(true);
    try {
      if (voiceUpload.current?.file !== n.file) {
        voiceUpload.current = { file: n.file, media: await uploadMedia(n.file, { voice: n.voice }) };
      }
      const m = voiceUpload.current.media;
      const r = await post({ contactId: contact.id, mediaId: m.id, replyToId: quoting?.id });
      if (r.error) setErr(`WhatsApp didn't send the voice message. ${describeWaError(r.error)}`);
      recorder.cancel();
      onCancelReply();
      onSent();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setErr("");
    setBusy(true);
    try {
      let r: { error?: string };
      if (mode === "template") {
        if (!tpl) throw new Error("Choose a template.");
        if (needsHeaderMedia && !headerMedia) throw new Error(`This template needs a ${tpl.headerType.toLowerCase()} header. Attach one first.`);
        r = await post({
          contactId: contact.id,
          templateId: tpl.id,
          variables: vars.slice(0, nVars),
          headerMediaId: headerMedia?.id,
        });
        setTplId("");
        setVars([]);
        setHeaderMedia(null);
      } else if (attachment && mode === "reply") {
        r = await post({ contactId: contact.id, mediaId: attachment.id, text, replyToId: quoting?.id });
        clearAttachment();
        setText("");
        onCancelReply();
      } else {
        if (!text.trim()) return;
        r = await post({ contactId: contact.id, text, note: mode === "note", replyToId: quoting?.id });
        setText("");
        onCancelReply();
      }
      if (r.error) setErr(`WhatsApp didn't send the message. ${describeWaError(r.error)}`);
      onSent();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (contact.optedOut && mode !== "note") {
    return (
      <div className="composer">
        <div className="notice">
          This contact replied STOP and opted out. You can still add internal notes.{" "}
          <button className="btn btn-sm btn-ghost" onClick={() => setMode("note")}>
            Add note
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`composer ${mode === "note" ? "note-mode" : ""}`}>
      <div className="row">
        <div className="tabs" style={{ width: 300 }}>
          <button className={mode === "reply" ? "on" : ""} onClick={() => setMode("reply")}>
            Reply
          </button>
          <button className={mode === "template" ? "on" : ""} onClick={() => setMode("template")}>
            Template
          </button>
          <button className={mode === "note" ? "on" : ""} onClick={() => setMode("note")}>
            Note
          </button>
        </div>
        <span className="spacer" />
        {sandbox && <span className="badge amber"><span>Sandbox<span className="wide-only">: messages aren&apos;t sent to WhatsApp</span></span></span>}
      </div>

      {replyBlocked && (
        <div className="notice">
          WhatsApp only allows free-form replies within 24 hours of the customer&apos;s last message. Send a template to restart the
          conversation.
        </div>
      )}

      {mode === "template" ? (
        <div className="stack" style={{ gap: 8 }}>
          {templates.length === 0 ? (
            <div className="notice">
              No approved templates yet. <Link href="/templates">Create one</Link>.
            </div>
          ) : (
            <select
              className="select"
              value={tplId}
              onChange={(e) => {
                setTplId(e.target.value);
                setHeaderMedia(null);
                const t = templates.find((x) => x.id === e.target.value);
                const n = t ? countVars(t.body) : 0;
                setVars(Array.from({ length: n }, (_, i) => (i === 0 ? contact.name.split(" ")[0] || "" : "")));
              }}
            >
              <option value="">Choose a template…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.language}){MEDIA_HEADER.includes(t.headerType) ? ` · ${t.headerType.toLowerCase()} header` : ""}
                </option>
              ))}
            </select>
          )}
          {tpl && (
            <>
              {needsHeaderMedia && (
                <div className="row">
                  <AttachButton busy={uploading} onFile={(f) => upload(f, setHeaderMedia)} label={headerMedia ? "Replace header" : `Add ${tpl.headerType.toLowerCase()} header`} />
                  {headerMedia && <span className="chip">{headerMedia.fileName}</span>}
                </div>
              )}
              {nVars > 0 && (
                <div className="row wrap">
                  {Array.from({ length: nVars }, (_, i) => (
                    <input
                      key={i}
                      className="input"
                      style={{ width: 180 }}
                      placeholder={`{{${i + 1}}}`}
                      value={vars[i] ?? ""}
                      onChange={(e) => setVars((v) => Object.assign([...v], { [i]: e.target.value }))}
                    />
                  ))}
                </div>
              )}
              <div className="tpl-preview">
                {tpl.headerType === "TEXT" && tpl.headerText && <b style={{ display: "block" }}>{tpl.headerText}</b>}
                {renderTemplate(tpl.body, vars)}
                {tpl.footer && <div className="faint small" style={{ marginTop: 4 }}>{tpl.footer}</div>}
              </div>
            </>
          )}
          <div className="row">
            <span className="spacer" />
            <button className="btn btn-primary" disabled={busy || uploading || !tpl} onClick={send}>
              Send template
            </button>
          </div>
        </div>
      ) : (
        <div style={{ position: "relative" }}>
          {qrMatches.length > 0 && (
            <div className="qr-pop" role="listbox" aria-label="Quick replies">
              {qrMatches.map((r, i) => (
                <button
                  key={r.id}
                  role="option"
                  aria-selected={i === qrIndex}
                  className={i === qrIndex ? "on" : ""}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickQuickReply(r);
                  }}
                >
                  <b>/{r.shortcut}</b> <span className="muted">{r.body.slice(0, 80)}</span>
                </button>
              ))}
            </div>
          )}
          {quoting && <ReplyBar q={quoting} customer={customerName} onCancel={onCancelReply} />}
          {preview && mode === "reply" && (
            <div className="attach-card">
              {preview.type.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview.url} alt="" />
              ) : preview.type.startsWith("video/") ? (
                <video src={preview.url} muted />
              ) : (
                <span className="file-badge" style={{ background: preview.type.startsWith("audio/") ? "var(--brand)" : "var(--muted)" }}>
                  {preview.type.startsWith("audio/") ? "♪" : (preview.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase()}
                </span>
              )}
              <div className="meta">
                <div className="name" title={preview.name}>{preview.name || "Pasted image"}</div>
                <div className="faint small">
                  {fmtBytes(preview.size)} · {uploading ? "Uploading…" : attachment?.kind === "audio" ? "Audio files are sent without a caption" : "Add a caption below (optional)"}
                </div>
              </div>
              <button className="icon-btn" onClick={clearAttachment} aria-label="Remove attachment" title="Remove">
                {Icon.x}
              </button>
            </div>
          )}
          {recorder.state !== "idle" ? (
            <div className="composer-box">
              <RecorderBar r={recorder} sending={busy} onSend={sendVoice} />
            </div>
          ) : (
          <div className="composer-box">
            <textarea
              ref={textRef}
              className="textarea"
              rows={2}
              placeholder={
                mode === "note"
                  ? "Internal note: only your team sees this"
                  : attachment
                    ? "Caption (optional)"
                    : replyBlocked
                      ? "The 24h window is closed. Switch to Template to message this customer."
                      : "Type a message…"
              }
              value={text}
              disabled={replyBlocked}
              onChange={(e) => {
                setText(e.target.value);
                setQrIndex(0);
              }}
              onPaste={(e) => {
                if (mode !== "reply") return;
                const f = Array.from(e.clipboardData.files)[0];
                if (f) {
                  e.preventDefault();
                  attach(f.name ? f : new File([f], `pasted-${Date.now()}.${f.type.split("/")[1] || "png"}`, { type: f.type }));
                }
              }}
              onKeyDown={(e) => {
                if (qrMatches.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    setQrIndex((i) => (i + (e.key === "ArrowDown" ? 1 : qrMatches.length - 1)) % qrMatches.length);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    pickQuickReply(qrMatches[qrIndex] ?? qrMatches[0]);
                    return;
                  }
                  if (e.key === "Escape") {
                    setText("");
                    return;
                  }
                }
                if (e.key === "Escape" && quoting) {
                  e.preventDefault();
                  onCancelReply();
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <div className="composer-tools">
              <EmojiButton fieldRef={textRef} value={text} onChange={setText} disabled={replyBlocked} />
              {mode === "reply" && <AttachButton busy={uploading || replyBlocked} onFile={attach} />}
              {quickReplies.length > 0 && (
                <button
                  type="button"
                  className="icon-btn"
                  title="Quick replies (type /)"
                  aria-label="Quick replies"
                  disabled={replyBlocked}
                  onClick={() => {
                    setText("/");
                    textRef.current?.focus();
                  }}
                >
                  {Icon.slash}
                </button>
              )}
              <span className="faint small wide-only" style={{ marginLeft: 6 }}>
                <kbd>Enter</kbd> send · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line
              </span>
              <span className="spacer" />
              {mode === "reply" && micOk && !text.trim() && !preview ? (
                <button
                  className="btn btn-sm btn-mic"
                  disabled={busy || replyBlocked}
                  onClick={() => {
                    setErr("");
                    recorder.start();
                  }}
                  title="Record a voice message"
                  aria-label="Record a voice message"
                >
                  {Icon.mic} Voice
                </button>
              ) : (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy || uploading || replyBlocked || (!text.trim() && !(attachment && mode === "reply"))}
                  onClick={send}
                >
                  {mode === "note" ? "Add note" : <>{Icon.send} Send</>}
                </button>
              )}
            </div>
          </div>
          )}
        </div>
      )}
      {err && <div className="error">{err}</div>}
    </div>
  );
}

// ------------------------------------------------------------------

function ContactPanel({
  detail,
  members,
  stages,
  me,
  sandbox,
  onChange,
  onBack,
}: {
  detail: Detail;
  members: Member[];
  me: string;
  sandbox: boolean;
  stages: StageT[];
  onChange: () => void;
  onBack: () => void;
}) {
  const c = detail.contact;
  const [tag, setTag] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState(() => defaultDue());
  const [err, setErr] = useState("");

  async function patch(data: Record<string, unknown>) {
    setErr("");
    try {
      await api(`/api/contacts/${c.id}`, "PATCH", data);
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const blurSave = (field: keyof Contact) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    if (String(c[field] ?? "") !== v) patch({ [field]: v });
  };

  const [taskOwner, setTaskOwner] = useState("");
  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    try {
      await api("/api/tasks", "POST", { contactId: c.id, title: taskTitle, dueAt: new Date(taskDue).toISOString(), assigneeId: taskOwner || undefined });
      setTaskTitle("");
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="side-panel">
      <div className="side-panel-head phone-only">
        <button className="icon-btn" onClick={onBack} aria-label="Back to chat">{Icon.arrowLeft}</button>
        <b>Contact details</b>
      </div>
      <section>
        <h3>Contact</h3>
        <input className="input" defaultValue={c.name} placeholder="Name" onBlur={blurSave("name")} />
        <input className="input" defaultValue={c.email} placeholder="Email" onBlur={blurSave("email")} />
        <input className="input" defaultValue={c.company} placeholder="Company" onBlur={blurSave("company")} />
      </section>

      <section>
        <h3>Pipeline</h3>
        <select className="select" value={c.stageId ?? ""} onChange={(e) => patch({ stageId: e.target.value || null })}>
          <option value="">No stage</option>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <label className="field phone-only">
          Chat status
          <select className="select" value={c.status} onChange={(e) => patch({ status: e.target.value })}>
            <option value="open">Open</option>
            <option value="pending">Pending</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label className="field">
          Deal value
          <input
            className="input"
            type="number"
            min={0}
            defaultValue={c.dealValue || ""}
            placeholder="0"
            onBlur={(e) => Number(e.target.value || 0) !== c.dealValue && patch({ dealValue: Number(e.target.value || 0) })}
          />
        </label>
        <label className="field">
          Assigned to
          <select className="select" value={c.assigneeId ?? ""} onChange={(e) => patch({ assigneeId: e.target.value || null })}>
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section>
        <h3>Tags</h3>
        <div className="row wrap">
          {c.tags.map((t) => (
            <span key={t} className="chip">
              {t}
              <button onClick={() => patch({ tags: c.tags.filter((x) => x !== t) })} aria-label={`Remove ${t}`}>
                ×
              </button>
            </span>
          ))}
          {c.tags.length === 0 && <span className="faint small">No tags</span>}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (tag.trim()) patch({ tags: [...c.tags, tag] });
            setTag("");
          }}
        >
          <input className="input" placeholder="Add tag" value={tag} onChange={(e) => setTag(e.target.value)} />
          <button className="btn btn-sm">Add</button>
        </form>
      </section>

      <section>
        <h3>Follow-ups</h3>
        {detail.tasks.map((t) => {
          const overdue = !t.done && new Date(t.dueAt) < new Date();
          return (
            <label key={t.id} className={`task ${t.done ? "done" : ""}`}>
              <input
                type="checkbox"
                checked={t.done}
                onChange={async () => {
                  await api(`/api/tasks/${t.id}`, "PATCH", { done: !t.done });
                  onChange();
                }}
              />
              <span>
                {t.title}
                <br />
                <small className={overdue ? "overdue" : "faint"}>
                  {overdue ? "Overdue · " : ""}
                  {fmtDateTime(t.dueAt)}
                  {t.assignee && <span className="faint"> · {t.assignee.name}</span>}
                </small>
              </span>
            </label>
          );
        })}
        <form className="stack" style={{ gap: 6 }} onSubmit={addTask}>
          <input className="input" placeholder="e.g. Send price quote" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
          <div className="row">
            <input className="input" type="datetime-local" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
            <button className="btn btn-sm">Add</button>
          </div>
          <select className="select" value={taskOwner} onChange={(e) => setTaskOwner(e.target.value)} aria-label="Who should follow up">
            <option value="">Remind: {members.find((m) => m.id === c.assigneeId)?.name ?? "me"} (owner)</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>Remind: {m.name}</option>
            ))}
          </select>
        </form>
      </section>

      <ContactAppointments
        contactId={c.id}
        phone={c.phone}
        name={c.name}
        appointments={detail.appointments}
        settings={detail.appointmentSettings}
        members={members}
        me={me}
        sandbox={sandbox}
        onChange={onChange}
      />

      <section>
        <h3>Customer history</h3>
        <div className="hist-grid">
          <div><b className="num">{detail.history.received}</b><span>received</span></div>
          <div><b className="num">{detail.history.sent}</b><span>sent</span></div>
          <div><b className="num">{detail.history.tasksDone}</b><span>follow-ups done</span></div>
        </div>
        <div className="small muted stack" style={{ gap: 3, marginTop: 8 }} suppressHydrationWarning>
          <span>Contact since {new Date(c.createdAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}</span>
          {detail.history.firstMessageAt && <span>First message {fmtDateTime(detail.history.firstMessageAt)}</span>}
          {c.lastInboundAt && <span>Last heard from {fmtAgo(c.lastInboundAt)} ago</span>}
          {detail.history.notes > 0 && <span>{detail.history.notes} internal note{detail.history.notes === 1 ? "" : "s"}</span>}
        </div>
        {(detail.activities ?? []).length > 0 && (
          <div className="hist-list">
            {[...detail.activities].reverse().slice(0, 6).map((a) => (
              <div key={a.id} className="hist-item" suppressHydrationWarning>
                <span className="dot" />
                <span style={{ flex: 1, minWidth: 0 }}>{activityText(a, fmtMoney)}</span>
                <span className="faint">{fmtAgo(a.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <SharedMedia messages={detail.messages} />

      <section>
        <h3>Notes</h3>
        <textarea className="textarea" defaultValue={c.notes} placeholder="Anything worth remembering" onBlur={blurSave("notes")} />
      </section>

      {err && <div className="error">{err}</div>}
    </div>
  );
}

function SharedMedia({ messages }: { messages: Msg[] }) {
  const [open, setOpen] = useState<MediaRef | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const items = messages.filter((m) => m.media && m.kind !== "note").map((m) => ({ ...m.media!, at: m.createdAt, dir: m.direction }));
  if (!items.length) return null;
  const visual = items.filter((m) => m.kind === "image" && !gone.has(m.id)).reverse();
  const files = items.filter((m) => m.kind !== "image" && m.kind !== "sticker").reverse();
  return (
    <section>
      <h3>
        Media &amp; files <span className="faint" style={{ fontWeight: 500 }}>{items.length}</span>
      </h3>
      {visual.length > 0 && (
        <div className="media-grid">
          {visual.slice(0, 9).map((m) => (
            <button key={m.id} onClick={() => setOpen(m)} title={fmtDateTime(m.at)} aria-label="Open photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mediaSrc(m.id)} alt="" loading="lazy" onError={() => setGone((s) => new Set(s).add(m.id))} />
            </button>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="media-list">
          {files.slice(0, 8).map((m) => (
            <a key={m.id} href={`${mediaSrc(m.id)}?download=1`} title={`${m.dir === "in" ? "Received" : "Sent"} ${fmtDateTime(m.at)}`}>
              <span className="file-badge" style={{ background: m.kind === "voice" || m.kind === "audio" ? "var(--brand)" : m.kind === "video" ? "var(--series-1)" : "var(--muted)" }}>
                {m.kind === "voice" ? "🎤" : m.kind === "audio" ? "♪" : m.kind === "video" ? "▶" : (m.fileName.split(".").pop() || "FILE").slice(0, 4).toUpperCase()}
              </span>
              <span className="nm">{m.kind === "voice" ? "Voice message" : m.fileName || m.kind}</span>
              <span className="faint small">{fmtAgo(m.at)}</span>
            </a>
          ))}
        </div>
      )}
      {open && <MediaViewer media={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function defaultDue() {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

// ------------------------------------------------------------------

function Simulator({
  defaultPhone,
  defaultName,
  onClose,
  onSent,
}: {
  defaultPhone: string;
  defaultName: string;
  onClose: () => void;
  onSent: (contactId: string) => void;
}) {
  const [phone, setPhone] = useState(defaultPhone ? "+" + defaultPhone : "+91 98765 43210");
  const [name, setName] = useState(defaultName || "Test Customer");
  const [text, setText] = useState("Hi, what are your prices?");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      // An OGG file is received as a voice message, like a customer holding the mic button.
      const media = file ? await uploadMedia(file, { voice: /ogg/.test(file.type) || /\.ogg$/i.test(file.name) }) : null;
      const r = await api<{ contactId: string }>("/api/simulate", "POST", { phone, name, text, mediaId: media?.id });
      onSent(r.contactId);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div>
          <h2>Simulate an incoming message</h2>
          <p className="muted small">
            Runs exactly like a real WhatsApp webhook: creates the contact, opens the 24h window and fires your
            automations. Only available until you connect WhatsApp.
          </p>
        </div>
        <div className="grid2">
          <label className="field">
            From (with country code)
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="field">
            Profile name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
        <label className="field">
          Message
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={file ? "Caption (optional)" : ""} />
        </label>
        <label className="field">
          Attachment (optional)
          <input className="input" type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="faint small">Photo, video, document or audio. An .ogg file arrives as a voice message.</span>
        </label>
        {err && <div className="error">{err}</div>}
        <div className="row">
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Receiving…" : "Receive message"}</button>
        </div>
      </form>
    </div>
  );
}

/** Why an outgoing message failed: a plain explanation when the code is known, with Meta's own text underneath. */
function FailedNote({ error }: { error: string | null }) {
  const e = explainWaError(error);
  if (!e) return <div className="small fail-note">Failed: {error || "WhatsApp didn't send this message."}</div>;
  return (
    <div className="fail-note">
      <div className="small"><strong>Not sent: {e.title}.</strong></div>
      <div className="small">{e.help}</div>
      <div className="fail-raw">WhatsApp error {e.code}: {(error ?? "").replace(`(#${e.code}) `, "")}</div>
    </div>
  );
}
