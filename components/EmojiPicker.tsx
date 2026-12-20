"use client";
import { useEffect, useRef, useState } from "react";
import { EMOJI_CATEGORIES, recentEmoji, rememberEmoji, searchEmoji, wordsFor } from "@/lib/emoji";
import { Icon } from "./Icons";

type Field = HTMLTextAreaElement | HTMLInputElement;

/**
 * Inserts text at the field's caret (replacing any selection) and returns the new value.
 * The caret is restored right after the inserted text on the next frame.
 */
export function insertAtCursor(el: Field | null, value: string, text: string) {
  if (!el) return value + text;
  const start = el.selectionStart ?? value.length;
  const end = el.selectionEnd ?? value.length;
  const next = value.slice(0, start) + text + value.slice(end);
  requestAnimationFrame(() => {
    el.focus();
    const pos = start + text.length;
    el.setSelectionRange(pos, pos);
  });
  return next;
}

export function EmojiPicker({ onPick, onClose, placement = "up" }: { onPick: (e: string) => void; onClose: () => void; placement?: "up" | "down" | "up right" | "down right" }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("recent");
  const [hover, setHover] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Mount only: parents re-render on every pick, and re-running this would steal focus back.
  useEffect(() => {
    setRecent(recentEmoji());
    inputRef.current?.focus();
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.(".emoji-trigger")) closeRef.current();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  function pick(c: string) {
    rememberEmoji(c);
    onPick(c);
  }

  function jump(id: string) {
    setCat(id);
    setQ("");
    requestAnimationFrame(() => gridRef.current?.querySelector(`[data-cat="${id}"]`)?.scrollIntoView({ block: "start" }));
  }

  const results = q ? searchEmoji(q) : null;
  const btn = (c: string) => (
    <button key={c} type="button" onClick={() => pick(c)} onMouseEnter={() => setHover(c)} onFocus={() => setHover(c)} title={wordsFor(c)}>
      {c}
    </button>
  );

  return (
    <div className={`emoji-pop ${placement.includes("down") ? "down" : ""} ${placement.includes("right") ? "right" : ""}`} ref={ref} role="dialog" aria-label="Emoji picker">
      <div style={{ padding: "8px 8px 6px" }}>
        <div className="input-icon">
          {Icon.search}
          <input
            ref={inputRef}
            className="input"
            placeholder="Search emoji (e.g. thanks, party, delivery)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results?.[0]) {
                e.preventDefault();
                pick(results[0].char);
              }
            }}
          />
        </div>
      </div>
      {!q && (
        <div className="emoji-cats">
          {recent.length > 0 && (
            <button type="button" className={cat === "recent" ? "on" : ""} onClick={() => jump("recent")} title="Recently used">🕘</button>
          )}
          {EMOJI_CATEGORIES.map((c) => (
            <button type="button" key={c.id} className={cat === c.id ? "on" : ""} onClick={() => jump(c.id)} title={c.label}>
              {c.icon}
            </button>
          ))}
        </div>
      )}
      <div
        className="emoji-grid"
        ref={gridRef}
        onScroll={(e) => {
          if (q) return;
          const top = e.currentTarget.scrollTop;
          let current = "recent";
          e.currentTarget.querySelectorAll<HTMLElement>("[data-cat]").forEach((h) => {
            if (h.offsetTop - 50 <= top) current = h.dataset.cat!;
          });
          setCat(current);
        }}
      >
        {results ? (
          results.length ? results.map((e) => btn(e.char)) : <h4>No emoji match “{q}”</h4>
        ) : (
          <>
            {recent.length > 0 && (
              <>
                <h4 data-cat="recent">Recently used</h4>
                {recent.map(btn)}
              </>
            )}
            {EMOJI_CATEGORIES.map((c) => (
              <div key={c.id} style={{ display: "contents" }}>
                <h4 data-cat={c.id}>{c.label}</h4>
                {c.items.map((e) => btn(e.char))}
              </div>
            ))}
          </>
        )}
      </div>
      <div className="emoji-foot">{hover ? `${hover}  ${wordsFor(hover)}` : "Pick an emoji"}</div>
    </div>
  );
}

/** A smiley button that opens the picker and inserts the chosen emoji into a text field at the caret. */
export function EmojiButton({
  fieldRef,
  value,
  onChange,
  placement = "up",
  disabled,
  className = "",
}: {
  fieldRef: React.RefObject<Field | null>;
  value: string;
  onChange: (v: string) => void;
  placement?: "up" | "down" | "up right" | "down right";
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  return (
    <span style={{ position: "relative", display: "inline-flex" }} className={className}>
      <button
        type="button"
        className={`icon-btn emoji-trigger ${open ? "on" : ""}`}
        onClick={() => setOpen(!open)}
        disabled={disabled}
        aria-label="Insert emoji"
        title="Emoji"
      >
        {Icon.smile}
      </button>
      {open && (
        <EmojiPicker
          placement={placement}
          onClose={() => setOpen(false)}
          onPick={(e) => {
            const next = insertAtCursor(fieldRef.current, valueRef.current, e);
            valueRef.current = next;
            onChange(next);
          }}
        />
      )}
    </span>
  );
}
