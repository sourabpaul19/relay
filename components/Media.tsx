"use client";
// Media in chat bubbles: photos (with a full-screen viewer), stickers, video, voice notes, audio and documents.
import { useEffect, useRef, useState } from "react";
import { fmtBytes, fmtClock } from "@/lib/util";
import { Icon } from "./Icons";

export type MediaRef = { id: string; kind: string; mimeType: string; fileName: string; size: number };

export const mediaSrc = (id: string) => `/api/media/${id}`;

function Unavailable({ what }: { what: string }) {
  return (
    <div className="media-missing">
      <span aria-hidden>⚠</span> {what} unavailable. WhatsApp keeps customer files for 7 days.
    </div>
  );
}

export function MediaView({ media, out }: { media: MediaRef; out?: boolean }) {
  const src = mediaSrc(media.id);
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);

  if (media.kind === "voice" || media.kind === "audio") {
    return <AudioPlayer src={src} voice={media.kind === "voice"} out={out} title={media.fileName} />;
  }
  if (broken) return <Unavailable what={media.kind === "video" ? "Video" : "Photo"} />;
  if (media.kind === "sticker") {
    return <img src={src} alt="Sticker" className="bubble-sticker" loading="lazy" onError={() => setBroken(true)} />;
  }
  if (media.kind === "image") {
    return (
      <>
        <button type="button" className="bubble-img-btn" onClick={() => setOpen(true)} aria-label="Open photo">
          <img src={src} alt={media.fileName || "Photo"} className="bubble-img" loading="lazy" onError={() => setBroken(true)} />
        </button>
        {open && <Lightbox media={media} onClose={() => setOpen(false)} />}
      </>
    );
  }
  if (media.kind === "video") {
    return <video src={src} controls className="bubble-img" preload="metadata" onError={() => setBroken(true)} />;
  }
  return <DocumentCard media={media} />;
}

const DOC_TYPES: [RegExp, string, string][] = [
  [/pdf/, "PDF", "var(--danger)"],
  [/word|\.docx?$/, "DOC", "var(--series-1)"],
  [/sheet|excel|\.xlsx?$|csv/, "XLS", "var(--brand)"],
  [/presentation|powerpoint|\.pptx?$/, "PPT", "var(--warn)"],
  [/text\/plain|\.txt$/, "TXT", "var(--muted)"],
];

function DocumentCard({ media }: { media: MediaRef }) {
  const src = mediaSrc(media.id);
  const probe = `${media.mimeType} ${media.fileName.toLowerCase()}`;
  const [, label, color] = DOC_TYPES.find(([re]) => re.test(probe)) ?? [null, "FILE", "var(--muted)"];
  const viewable = media.mimeType === "application/pdf";
  return (
    <div className="bubble-file">
      <span className="file-badge" style={{ background: color }}>{label}</span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="bubble-file-name" title={media.fileName}>{media.fileName || "Document"}</span>
        <span className="faint small">{media.size ? fmtBytes(media.size) : label}</span>
      </span>
      {viewable && (
        <a className="icon-btn" href={src} target="_blank" rel="noreferrer" title="Open" aria-label="Open document">
          {Icon.eye}
        </a>
      )}
      <a className="icon-btn" href={`${src}?download=1`} title="Download" aria-label="Download document">
        {Icon.download}
      </a>
    </div>
  );
}

export function MediaViewer(p: { media: MediaRef; onClose: () => void }) {
  return <Lightbox {...p} />;
}

function Lightbox({ media, onClose }: { media: MediaRef; onClose: () => void }) {
  const src = mediaSrc(media.id);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-label="Photo" onClick={onClose}>
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span className="small" style={{ opacity: 0.8 }}>{media.fileName || "Photo"}{media.size ? ` · ${fmtBytes(media.size)}` : ""}</span>
        <span className="spacer" />
        <a className="icon-btn" href={src} target="_blank" rel="noreferrer" title="Open in new tab" aria-label="Open in new tab">{Icon.eye}</a>
        <a className="icon-btn" href={`${src}?download=1`} title="Download" aria-label="Download">{Icon.download}</a>
        <button className="icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close">{Icon.x}</button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={media.fileName || "Photo"} onClick={(e) => e.stopPropagation()} />
    </div>
  );
}

// ---------- Audio / voice player ----------

const SPEEDS = [1, 1.5, 2];
const PLAY_EVENT = "relay:audio-play";

/** Bars drawn for a voice note: stable per file, so it looks like a waveform without decoding the audio. */
function bars(seed: string, n = 32) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return Array.from({ length: n }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    const envelope = Math.sin((Math.PI * (i + 1)) / (n + 1)) * 0.5 + 0.5;
    return 0.25 + 0.75 * envelope * ((h % 1000) / 1000);
  });
}

export function AudioPlayer({ src, voice, out, title, levels }: { src: string; voice?: boolean; out?: boolean; title?: string; levels?: number[] }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState(false);
  const shape = levels?.length ? resample(levels, 32) : bars(src);

  useEffect(() => {
    const other = (e: Event) => {
      if ((e as CustomEvent).detail !== ref.current) ref.current?.pause();
    };
    window.addEventListener(PLAY_EVENT, other);
    return () => window.removeEventListener(PLAY_EVENT, other);
  }, []);

  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) {
      window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: a }));
      a.play().catch(() => setError(true));
    } else a.pause();
  };
  const known = Number.isFinite(duration) && duration > 0;
  const pct = known ? Math.min(1, time / duration) : 0;
  const seek = (ratio: number) => {
    const a = ref.current;
    if (a && known) a.currentTime = ratio * duration;
  };

  if (error) return <Unavailable what={voice ? "Voice message" : "Audio"} />;
  return (
    <div className={`audio-player ${voice ? "voice" : ""} ${out ? "out" : ""}`}>
      <audio
        ref={ref}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          setPlaying(false);
          e.currentTarget.currentTime = 0;
          setTime(0);
        }}
        onError={() => setError(true)}
      />
      <button type="button" className="ap-play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
        {playing ? Icon.pause : Icon.play}
      </button>
      <div className="ap-main">
        <div
          className="ap-wave"
          role="slider"
          tabIndex={0}
          aria-label={title || (voice ? "Voice message" : "Audio")}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration) || 0}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${fmtClock(time)} of ${fmtClock(duration)}`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            seek((e.clientX - r.left) / r.width);
          }}
          onKeyDown={(e) => {
            const a = ref.current;
            if (!a) return;
            if (e.key === "ArrowRight") a.currentTime = Math.min(duration || 0, a.currentTime + 5);
            else if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 5);
            else if (e.key === " " || e.key === "Enter") toggle();
            else return;
            e.preventDefault();
          }}
        >
          {shape.map((h, i) => (
            <span key={i} className={i / shape.length < pct ? "on" : ""} style={{ height: `${Math.round(h * 100)}%` }} />
          ))}
        </div>
        <div className="ap-meta">
          <span className="num">{playing || time > 0 ? fmtClock(time) : known ? fmtClock(duration) : voice ? "Voice message" : "Audio"}</span>
          {voice && <span aria-hidden>🎤</span>}
          <span className="spacer" />
          <button
            type="button"
            className="ap-speed"
            onClick={() => {
              const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
              setSpeed(next);
              if (ref.current) ref.current.playbackRate = next;
            }}
            title="Playback speed"
          >
            {speed}×
          </button>
        </div>
      </div>
    </div>
  );
}

function resample(v: number[], n: number) {
  if (!v.length) return Array(n).fill(0.3);
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * v.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * v.length) / n));
    const slice = v.slice(a, b);
    return Math.max(0.12, Math.min(1, slice.reduce((x, y) => Math.max(x, y), 0)));
  });
}
