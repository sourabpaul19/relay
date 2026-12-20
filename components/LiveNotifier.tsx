"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { subscribeEvents } from "@/lib/client";
import { activeConversation, chime, getNotifyPrefs } from "@/lib/notify";
import { initials } from "@/lib/util";
import { Icon } from "./Icons";
import { NOTIF_KIND } from "./NotificationBell";

type Kind = "message" | "task_due" | "assigned" | "appointment";
type Toast = { key: number; group: string; name: string; preview: string; link: string; kind: Kind };

const DURATION: Record<Kind, number> = { message: 6000, task_due: 10000, assigned: 8000, appointment: 10000 };
const HEAD: Record<Kind, string> = { message: "New message", task_due: "Follow-up due", assigned: "Assigned to you", appointment: "Appointment update" };

function ToastCard({ t, onClose, onOpen }: { t: Toast; onClose: () => void; onOpen: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    setLeaving(true);
    setTimeout(onClose, 180);
  };
  const tone = t.kind === "message" ? "green" : NOTIF_KIND[t.kind]!.tone;
  return (
    <div className={`tc ${tone} ${leaving ? "leaving" : ""}`} role="status">
      <button className="tc-main" onClick={onOpen}>
        {t.kind === "message" ? (
          <span className="avatar sm tc-avatar">{initials(t.name)}</span>
        ) : (
          <span className={`np-ic ${tone}`}>{NOTIF_KIND[t.kind]!.icon}</span>
        )}
        <span className="tc-text">
          <span className="tc-head">
            {HEAD[t.kind]} <span className="tc-time">· now</span>
          </span>
          <span className="tc-t">{t.name}</span>
          {t.preview && <span className="tc-s">{t.preview}</span>}
          <span className="tc-action">{t.kind === "message" ? "Reply" : "Open"} →</span>
        </span>
      </button>
      <button className="tc-x" onClick={close} aria-label="Dismiss">
        {Icon.x}
      </button>
      {/* The bar's animation is the timer: it pauses while hovered, and the toast closes when it ends. */}
      <span className="tc-bar" style={{ animationDuration: `${DURATION[t.kind]}ms` }} onAnimationEnd={close} />
    </div>
  );
}

/** In-app toast, optional desktop notification and chime for new customer messages and reminders. */
export default function LiveNotifier() {
  const router = useRouter();
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const show = (t: Omit<Toast, "key">) => {
      const toast: Toast = { key: Date.now() + Math.random(), ...t };
      setToasts((list) => [...list.filter((x) => x.group !== toast.group), toast].slice(-3));
    };
    return subscribeEvents((e) => {
      if (e.type === "notification" && e.notification) {
        const n = e.notification;
        const prefs = getNotifyPrefs();
        if (prefs.sound) chime();
        if (prefs.desktop && document.visibilityState !== "visible" && typeof Notification !== "undefined") {
          const dn = new Notification(n.title, { body: n.body, tag: n.id });
          dn.onclick = () => {
            window.focus();
            if (n.link) router.push(n.link);
            dn.close();
          };
        }
        show({ group: n.id, name: n.title, preview: n.body, link: n.link, kind: n.kind === "task_due" || n.kind === "appointment" ? n.kind : "assigned" });
        return;
      }
      if (e.type !== "message" || !e.inbound || !e.contactId) return;
      const viewing = activeConversation.id === e.contactId && document.visibilityState === "visible";
      if (viewing) return;
      const prefs = getNotifyPrefs();
      if (prefs.sound) chime();
      const open = `/inbox?c=${e.contactId}`;
      if (prefs.desktop && document.visibilityState !== "visible" && typeof Notification !== "undefined") {
        const n = new Notification(e.inbound.name, { body: e.inbound.preview, tag: e.contactId });
        n.onclick = () => {
          window.focus();
          router.push(open);
          n.close();
        };
      }
      show({ group: e.contactId, name: e.inbound.name, preview: e.inbound.preview, link: open, kind: "message" });
    });
  }, [router]);

  if (!toasts.length) return null;
  const remove = (key: number) => setToasts((l) => l.filter((x) => x.key !== key));
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <ToastCard
          key={t.key}
          t={t}
          onClose={() => remove(t.key)}
          onOpen={() => {
            remove(t.key);
            if (t.link) router.push(t.link);
          }}
        />
      ))}
    </div>
  );
}
