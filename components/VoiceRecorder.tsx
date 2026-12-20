"use client";
// Records a voice note in the browser as mono Opus and hands back an OGG file WhatsApp accepts as a voice message.
// Firefox records OGG directly; Chrome and Edge record WebM, which is rewrapped to OGG (no re-encoding).
// Safari can only record AAC (MP4); that is sent as a normal audio file.
import { useCallback, useEffect, useRef, useState } from "react";
import { webmToOgg } from "@/lib/oggOpus";
import { fmtBytes, fmtClock } from "@/lib/util";
import { AudioPlayer } from "./Media";
import { Icon } from "./Icons";

export const MAX_VOICE_SECS = 10 * 60;
const BITRATE = 24000; // ~3 KB/s, so a 2-minute note stays under WhatsApp's 512 KB voice-player limit
const VOICE_PLAYER_LIMIT = 512 * 1024;

export type VoiceNote = { file: File; url: string; secs: number; levels: number[]; voice: boolean };

type State = "idle" | "starting" | "recording" | "processing" | "ready";

function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}

export const canRecord = () =>
  typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && !!pickMime();

export function useVoiceRecorder(onError: (msg: string) => void) {
  const [state, setState] = useState<State>("idle");
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [note, setNote] = useState<VoiceNote | null>(null);
  const cleanup = useRef<() => void>(() => {});
  const recRef = useRef<MediaRecorder | null>(null);
  const cancelled = useRef(false);

  const release = useCallback(() => {
    cleanup.current();
    cleanup.current = () => {};
  }, []);

  useEffect(() => () => release(), [release]);
  useEffect(() => () => { if (note) URL.revokeObjectURL(note.url); }, [note]);

  async function start() {
    const mime = pickMime();
    if (!mime || !navigator.mediaDevices?.getUserMedia) {
      onError("This browser can't record audio. Try Chrome, Edge or Firefox.");
      return;
    }
    setState("starting");
    setNote(null);
    cancelled.current = false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      const name = (e as DOMException).name;
      onError(
        name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it in the browser's address bar, then try again."
          : name === "NotFoundError"
            ? "No microphone found."
            : "Couldn't start the microphone."
      );
      setState("idle");
      return;
    }

    // Route through Web Audio so the recording is always mono (WhatsApp voice notes must be) and to draw levels.
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const dest = ctx.createMediaStreamDestination();
    dest.channelCount = 1;
    dest.channelCountMode = "explicit";
    dest.channelInterpretation = "speakers";
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    source.connect(dest);

    const rec = new MediaRecorder(dest.stream, { mimeType: mime, audioBitsPerSecond: BITRATE });
    recRef.current = rec;
    const chunks: Blob[] = [];
    const all: number[] = [];
    const startedAt = performance.now();
    const buf = new Float32Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      const level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      all.push(level);
      setLevels(all.slice(-48));
      const s = (performance.now() - startedAt) / 1000;
      setSecs(s);
      if (s >= MAX_VOICE_SECS && rec.state === "recording") rec.stop();
    }, 100);

    cleanup.current = () => {
      window.clearInterval(timer);
      if (rec.state !== "inactive") rec.stop();
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
    };

    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      const duration = (performance.now() - startedAt) / 1000;
      release();
      if (cancelled.current) return;
      if (duration < 0.7) {
        onError("Hold on a little longer: that recording was too short.");
        setState("idle");
        return;
      }
      setState("processing");
      try {
        const raw = new Blob(chunks, { type: mime });
        let file: File;
        let voice = true;
        if (mime.startsWith("audio/webm")) {
          const ogg = webmToOgg(new Uint8Array(await raw.arrayBuffer()));
          file = new File([ogg.buffer as ArrayBuffer], `voice-${stamp()}.ogg`, { type: "audio/ogg" });
        } else if (mime.startsWith("audio/ogg")) {
          file = new File([raw], `voice-${stamp()}.ogg`, { type: "audio/ogg" });
        } else {
          file = new File([raw], `voice-${stamp()}.m4a`, { type: "audio/mp4" });
          voice = false;
        }
        setNote({ file, url: URL.createObjectURL(file), secs: duration, levels: all, voice });
        setState("ready");
      } catch (e) {
        onError(`Couldn't prepare the recording: ${(e as Error).message}`);
        setState("idle");
      }
    };
    rec.start(1000);
    setSecs(0);
    setLevels([]);
    setState("recording");
  }

  const stop = () => recRef.current?.state === "recording" && recRef.current.stop();
  const cancel = () => {
    cancelled.current = true;
    release();
    setNote(null);
    setState("idle");
  };

  return { state, secs, levels, note, start, stop, cancel };
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");

/** The bar that replaces the text box while recording or reviewing a voice note. */
export function RecorderBar({
  r,
  sending,
  onSend,
}: {
  r: ReturnType<typeof useVoiceRecorder>;
  sending: boolean;
  onSend: (n: VoiceNote) => void;
}) {
  useEffect(() => {
    if (r.state !== "recording") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") r.cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [r]);

  if (r.state === "ready" && r.note) {
    const n = r.note;
    const big = n.voice && n.file.size > VOICE_PLAYER_LIMIT;
    return (
      <div className="rec-bar">
        <button type="button" className="icon-btn danger" onClick={r.cancel} title="Delete recording" aria-label="Delete recording" disabled={sending}>
          {Icon.trash}
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <AudioPlayer src={n.url} voice levels={n.levels} />
          <div className="faint small">
            {fmtClock(n.secs)} · {fmtBytes(n.file.size)}
            {!n.voice && " · sent as an audio file (this browser can't record voice-note format)"}
            {big && " · long notes show a download button on the customer's phone instead of play"}
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-round" onClick={() => onSend(n)} disabled={sending} title="Send voice message" aria-label="Send voice message">
          {sending ? "…" : Icon.send}
        </button>
      </div>
    );
  }
  return (
    <div className="rec-bar" aria-live="polite">
      <button type="button" className="icon-btn danger" onClick={r.cancel} title="Cancel (Esc)" aria-label="Cancel recording">
        {Icon.trash}
      </button>
      {r.state === "recording" && <span className="rec-dot" aria-hidden />}
      <span className="rec-time">{r.state === "starting" ? "…" : fmtClock(r.secs)}</span>
      <div className="rec-wave" aria-hidden>
        {r.levels.map((l, i) => (
          <span key={i} style={{ height: `${Math.max(10, l * 100)}%` }} />
        ))}
      </div>
      <span className="faint small" style={{ whiteSpace: "nowrap" }}>
        {r.state === "processing" ? "Preparing…" : r.state === "starting" ? "Allow the microphone…" : r.secs > MAX_VOICE_SECS - 30 ? "Stops at 10:00" : "Recording"}
      </span>
      <button
        type="button"
        className="btn btn-round"
        style={{ color: "var(--danger)" }}
        onClick={r.stop}
        disabled={r.state !== "recording"}
        title="Stop and review"
        aria-label="Stop recording"
      >
        {Icon.stop}
      </button>
    </div>
  );
}
