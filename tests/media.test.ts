import { describe, it } from "node:test";
import { expect } from "./expect";
import { encodeOggOpus, oggCrc, oggOpusDuration, opusHead, opusPacketSamples, parseWebmOpus, webmToOgg } from "@/lib/oggOpus";
import { extract } from "@/lib/webhook";
import { fmtClock, isMediaPlaceholder, mediaLabel } from "@/lib/util";

// ---- tiny WebM writer, shaped like Chrome's MediaRecorder output (unknown-size Segment and Cluster)
const vsize = (n: number) => (n < 127 ? [0x80 | n] : [0x40 | (n >> 8), n & 0xff]);
const idBytes = (id: number) => { const o: number[] = []; while (id) { o.unshift(id & 0xff); id = Math.floor(id / 256); } return o; };
const el = (id: number, body: number[]) => [...idBytes(id), ...vsize(body.length), ...body];
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
function webm(packets: number[][], head: number[] | null) {
  const entry = el(0xae, [
    ...el(0xd7, [1]),
    ...el(0x86, [...Buffer.from("A_OPUS")]),
    ...(head ? el(0x63a2, head) : []),
    ...el(0xe1, [...el(0x9f, [1])]),
  ]);
  const blocks = packets.flatMap((p, i) => el(0xa3, [0x81, 0, i * 20, 0x80, ...p]));
  return new Uint8Array([
    ...el(0x1a45dfa3, [...el(0x4282, [...Buffer.from("webm")])]),
    ...idBytes(0x18538067), ...UNKNOWN,
    ...el(0x1549a966, [...el(0x2ad7b1, [0x0f, 0x42, 0x40])]), // Info: skipped
    ...el(0x1654ae6b, entry),
    ...idBytes(0x1f43b675), ...UNKNOWN,
    ...el(0xe7, [0]),
    ...blocks,
  ]);
}

type Page = { flags: number; granule: number; seq: number; packets: Uint8Array[]; crcOk: boolean };
function readPages(ogg: Uint8Array): Page[] {
  const v = new DataView(ogg.buffer, ogg.byteOffset, ogg.byteLength);
  const pages: Page[] = [];
  let pos = 0;
  while (pos < ogg.length) {
    expect(String.fromCharCode(...ogg.subarray(pos, pos + 4))).toBe("OggS");
    const n = ogg[pos + 26]!;
    const lacing = [...ogg.subarray(pos + 27, pos + 27 + n)];
    const len = lacing.reduce((a, b) => a + b, 0);
    const end = pos + 27 + n + len;
    const copy = ogg.slice(pos, end);
    new DataView(copy.buffer).setUint32(22, 0, true);
    const packets: Uint8Array[] = [];
    let o = pos + 27 + n, cur = 0;
    for (const l of lacing) { cur += l; if (l < 255) { packets.push(ogg.subarray(o, o + cur)); o += cur; cur = 0; } }
    pages.push({ flags: ogg[pos + 5]!, granule: v.getUint32(pos + 6, true), seq: v.getUint32(pos + 18, true), packets, crcOk: oggCrc(copy) === v.getUint32(pos + 22, true) });
    pos = end;
  }
  return pages;
}

describe("Opus packet length", () => {
  it("reads frame sizes from the TOC byte", () => {
    expect(opusPacketSamples(new Uint8Array([0xf8]))).toBe(960); // CELT 20 ms, 1 frame
    expect(opusPacketSamples(new Uint8Array([0x78 | 1]))).toBe(1920); // SILK 20 ms × 2 (config 15 = hybrid 20 ms)
    expect(opusPacketSamples(new Uint8Array([0x18]))).toBe(2880); // SILK 60 ms
    expect(opusPacketSamples(new Uint8Array([0xfb, 0x03]))).toBe(2880); // code 3: 3 frames of 20 ms
  });
});

describe("WebM → Ogg voice notes", () => {
  const head = [...opusHead(1)];
  const packets = Array.from({ length: 120 }, (_, i) => [0xf8, ...Array.from({ length: i === 5 ? 300 : 60 }, (_, j) => (i + j) & 0xff)]);

  it("extracts the header and every packet", () => {
    const t = parseWebmOpus(webm(packets, head));
    expect(t.packets.length).toBe(120);
    expect(t.channels).toBe(1);
    expect([...t.packets[5]!].length).toBe(301);
    expect(String.fromCharCode(...t.head.subarray(0, 8))).toBe("OpusHead");
  });

  it("builds a valid Ogg Opus stream", () => {
    const ogg = webmToOgg(webm(packets, head));
    const pages = readPages(ogg);
    expect(pages.every((p) => p.crcOk)).toBe(true);
    expect(pages.map((p) => p.seq)).toEqual(pages.map((_, i) => i));
    expect(pages[0]!.flags).toBe(2); // beginning of stream, OpusHead alone
    expect(pages[0]!.packets.length).toBe(1);
    expect(String.fromCharCode(...pages[1]!.packets[0]!.subarray(0, 8))).toBe("OpusTags");
    expect(pages.at(-1)!.flags).toBe(4); // end of stream
    expect(pages.at(-1)!.granule).toBe(120 * 960);
    const audio = pages.slice(2).flatMap((p) => p.packets);
    expect(audio.length).toBe(120);
    expect(audio[5]!.length).toBe(301); // a packet over 255 bytes survives lacing
    expect(Math.round(oggOpusDuration(ogg) * 100) / 100).toBe(Math.round(((120 * 960 - 312) / 48000) * 100) / 100);
  });

  it("makes a header when the recording has none", () => {
    const t = parseWebmOpus(webm(packets.slice(0, 3), null));
    expect([...t.head]).toEqual([...opusHead(1)]);
  });

  it("rejects recordings with no audio", () => {
    let msg = "";
    try { parseWebmOpus(webm([], head)); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain("empty");
  });

  it("splits long recordings into pages of at most 255 segments", () => {
    const many = Array.from({ length: 3000 }, () => [0xf8, 1, 2, 3]);
    const pages = readPages(encodeOggOpus({ head: opusHead(1), packets: many.map((p) => new Uint8Array(p)) }));
    expect(pages.slice(2).flatMap((p) => p.packets).length).toBe(3000);
    expect(pages.at(-1)!.granule).toBe(3000 * 960);
  });
});

describe("incoming media", () => {
  it("recognises voice notes", () => {
    const r = extract({ type: "audio", audio: { id: "a1", mime_type: "audio/ogg; codecs=opus", voice: true } } as never);
    expect(r.body).toBe("🎤 Voice message");
    expect(r.media?.kind).toBe("voice");
    const legacy = extract({ type: "voice", voice: { id: "a2" } } as never);
    expect(legacy.media?.kind).toBe("voice");
    expect(extract({ type: "audio", audio: { id: "a3" } } as never).media?.kind).toBe("audio");
  });
  it("labels photos and stickers without captions", () => {
    expect(extract({ type: "image", image: { id: "i" } } as never).body).toBe("📷 Photo");
    expect(extract({ type: "sticker", sticker: { id: "s", mime_type: "image/webp" } } as never).media?.kind).toBe("sticker");
  });
  it("hides automatic labels in chat bubbles but keeps captions", () => {
    expect(isMediaPlaceholder(mediaLabel("document", "menu.pdf"), "document", "menu.pdf")).toBe(true);
    expect(isMediaPlaceholder("[image]", "image")).toBe(true);
    expect(isMediaPlaceholder("Here's the cake", "image")).toBe(false);
  });
  it("formats clock times", () => {
    expect(fmtClock(7)).toBe("0:07");
    expect(fmtClock(83.9)).toBe("1:23");
    expect(fmtClock(3723)).toBe("1:02:03");
    expect(fmtClock(Infinity)).toBe("0:00");
  });
});

describe("sending voice messages to WhatsApp", () => {
  it("adds voice: true for voice notes and never a caption on audio", async () => {
    const { sendMedia } = await import("@/lib/whatsapp");
    const sent: Record<string, unknown>[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const ws = { waPhoneNumberId: "123", waAccessToken: "token", waBusinessAccountId: null };
      await sendMedia(ws, "919800000000", "audio", "media-1", "ignored caption", "v.ogg", true);
      await sendMedia(ws, "919800000000", "audio", "media-2", "", "song.mp3", false);
      await sendMedia(ws, "919800000000", "image", "media-3", "Cake!", "c.jpg", true);
    } finally {
      globalThis.fetch = real;
    }
    expect(sent[0]!.audio).toEqual({ id: "media-1", voice: true });
    expect(sent[1]!.audio).toEqual({ id: "media-2" });
    expect(sent[2]!.image).toEqual({ id: "media-3", caption: "Cake!" });
  });
});
