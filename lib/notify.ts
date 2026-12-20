// Per-browser preferences for new-message alerts.
export type NotifyPrefs = { desktop: boolean; sound: boolean };
const KEY = "relay-notify";

export function getNotifyPrefs(): NotifyPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    const granted = typeof Notification !== "undefined" && Notification.permission === "granted";
    return { desktop: v.desktop === true && granted, sound: v.sound !== false };
  } catch {
    return { desktop: false, sound: true };
  }
}

export function setNotifyPrefs(p: NotifyPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

let ctx: AudioContext | null = null;
/** A short two-tone chime, generated so no audio file is needed. */
export function chime() {
  try {
    ctx ??= new AudioContext();
    const now = ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.frequency.value = f;
      o.type = "sine";
      g.gain.setValueAtTime(0.0001, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.12, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.25);
      o.connect(g).connect(ctx!.destination);
      o.start(now + i * 0.12);
      o.stop(now + i * 0.12 + 0.3);
    });
  } catch {
    /* audio blocked until the user interacts with the page */
  }
}

/** The conversation open in the inbox right now (no alert for it while the tab is visible). */
export const activeConversation = { id: null as string | null };
