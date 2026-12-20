// Rewraps Opus audio recorded by the browser (WebM container, as Chrome and Edge record it) into an
// Ogg container, which WhatsApp requires for voice messages. The audio itself is not re-encoded.
// Works in the browser and in Node (pure TypeScript, no dependencies).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

/** Ogg's CRC-32 (polynomial 0x04c11db7, not reflected, initial value 0). */
export function oggCrc(bytes: Uint8Array) {
  let c = 0;
  for (let i = 0; i < bytes.length; i++) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ bytes[i]!) & 0xff]!) >>> 0;
  return c >>> 0;
}

/** Number of 48 kHz samples in one Opus packet, read from its TOC byte (RFC 6716 §3.1). */
export function opusPacketSamples(p: Uint8Array) {
  if (!p.length) return 0;
  const toc = p[0]!;
  const config = toc >> 3;
  const frame =
    config < 12 ? [480, 960, 1920, 2880][config & 3]! : config < 16 ? [480, 960][config & 1]! : [120, 240, 480, 960][config & 3]!;
  const code = toc & 3;
  const frames = code === 0 ? 1 : code === 3 ? (p.length > 1 ? p[1]! & 0x3f : 0) : 2;
  return frame * frames;
}

// ---------- WebM (Matroska) reading ----------

type Vint = { value: number; len: number; unknown: boolean };

function readVint(b: Uint8Array, pos: number, keepMarker: boolean): Vint | null {
  const first = b[pos];
  if (first === undefined || first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (!(first & mask)) {
    mask >>= 1;
    len++;
  }
  if (pos + len > b.length) return null;
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[pos + i]!;
    if (b[pos + i] !== 0xff) allOnes = false;
  }
  return { value, len, unknown: allOnes };
}

const ID = {
  Segment: 0x18538067,
  Cluster: 0x1f43b675,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  Audio: 0xe1,
  BlockGroup: 0xa0,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  Channels: 0x9f,
  SimpleBlock: 0xa3,
  Block: 0xa1,
};
const MASTERS = new Set([ID.Segment, ID.Cluster, ID.Tracks, ID.TrackEntry, ID.Audio, ID.BlockGroup]);

export type OpusTrack = { head: Uint8Array; packets: Uint8Array[]; channels: number };

/** Pulls the Opus header and packets out of a single-track WebM file. */
export function parseWebmOpus(input: ArrayBuffer | Uint8Array): OpusTrack {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  let pos = 0;
  let codec = "";
  let head: Uint8Array | null = null;
  let channels = 1;
  const packets: Uint8Array[] = [];

  while (pos < b.length) {
    const id = readVint(b, pos, true);
    if (!id) break;
    const size = readVint(b, pos + id.len, false);
    if (!size) break;
    pos += id.len + size.len;
    if (MASTERS.has(id.value)) continue; // step inside (MediaRecorder writes Segment/Cluster with unknown size)
    if (size.unknown) throw new Error("Unsupported recording format.");
    const end = pos + size.value;
    if (end > b.length) break; // truncated tail
    const data = b.subarray(pos, end);
    switch (id.value) {
      case ID.CodecID:
        codec = new TextDecoder().decode(data);
        break;
      case ID.CodecPrivate:
        head = data.slice();
        break;
      case ID.Channels:
        channels = data.reduce((n, x) => n * 256 + x, 0) || 1;
        break;
      case ID.SimpleBlock:
      case ID.Block: {
        const track = readVint(data, 0, false);
        if (!track) break;
        const flags = data[track.len + 2]!;
        if ((flags >> 1) & 3) throw new Error("Unsupported recording format (laced audio).");
        packets.push(data.slice(track.len + 3));
        break;
      }
    }
    pos = end;
  }
  if (codec && codec !== "A_OPUS") throw new Error(`Recording uses ${codec}, not Opus.`);
  if (!packets.length) throw new Error("The recording is empty.");
  return { head: head && isOpusHead(head) ? head : opusHead(channels), packets, channels };
}

const ascii = (s: string) => new TextEncoder().encode(s);
const isOpusHead = (h: Uint8Array) => h.length >= 19 && new TextDecoder().decode(h.subarray(0, 8)) === "OpusHead";

/** A standard OpusHead for 48 kHz input with the usual 312-sample encoder delay. */
export function opusHead(channels: number, preSkip = 312) {
  const h = new Uint8Array(19);
  const v = new DataView(h.buffer);
  h.set(ascii("OpusHead"));
  h[8] = 1;
  h[9] = channels;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, 48000, true);
  v.setInt16(16, 0, true);
  h[18] = 0;
  return h;
}

function opusTags(vendor = "Relay") {
  const vb = ascii(vendor);
  const t = new Uint8Array(8 + 4 + vb.length + 4);
  const v = new DataView(t.buffer);
  t.set(ascii("OpusTags"));
  v.setUint32(8, vb.length, true);
  t.set(vb, 12);
  v.setUint32(12 + vb.length, 0, true);
  return t;
}

// ---------- Ogg writing ----------

function page(packets: Uint8Array[], granule: number, serial: number, seq: number, flags: number) {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const bodyLen = packets.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(27 + lacing.length + bodyLen);
  const v = new DataView(out.buffer);
  out.set(ascii("OggS"));
  out[4] = 0;
  out[5] = flags;
  v.setUint32(6, granule % 0x100000000, true);
  v.setUint32(10, Math.floor(granule / 0x100000000), true);
  v.setUint32(14, serial, true);
  v.setUint32(18, seq, true);
  out[26] = lacing.length;
  out.set(lacing, 27);
  let o = 27 + lacing.length;
  for (const p of packets) {
    out.set(p, o);
    o += p.length;
  }
  v.setUint32(22, oggCrc(out), true);
  return out;
}

const segmentsOf = (p: Uint8Array) => Math.floor(p.length / 255) + 1;

/** Builds an Ogg Opus file. Pages hold up to ~1 second of audio. */
export function encodeOggOpus(track: Pick<OpusTrack, "head" | "packets">, serial = 0x52454c59) {
  const pages: Uint8Array[] = [];
  let seq = 0;
  pages.push(page([track.head], 0, serial, seq++, 0x02)); // beginning of stream
  pages.push(page([opusTags()], 0, serial, seq++, 0));

  let granule = 0;
  let batch: Uint8Array[] = [];
  let segs = 0;
  let samplesInBatch = 0;
  const flush = (last: boolean) => {
    if (!batch.length) return;
    granule += samplesInBatch;
    pages.push(page(batch, granule, serial, seq++, last ? 0x04 : 0));
    batch = [];
    segs = 0;
    samplesInBatch = 0;
  };
  track.packets.forEach((p, i) => {
    if (segs + segmentsOf(p) > 255 || samplesInBatch >= 48000) flush(false);
    batch.push(p);
    segs += segmentsOf(p);
    samplesInBatch += opusPacketSamples(p);
    if (i === track.packets.length - 1) flush(true);
  });

  const total = pages.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of pages) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** WebM/Opus recording → Ogg/Opus file bytes. */
export const webmToOgg = (webm: ArrayBuffer | Uint8Array) => encodeOggOpus(parseWebmOpus(webm));

/** Duration of an Ogg Opus file in seconds (from its last granule position and pre-skip). */
export function oggOpusDuration(ogg: Uint8Array) {
  const v = new DataView(ogg.buffer, ogg.byteOffset, ogg.byteLength);
  let granule = 0;
  let preSkip = 0;
  let pos = 0;
  while (pos + 27 <= ogg.length && v.getUint32(pos) === 0x4f676753) {
    const g = v.getUint32(pos + 6, true) + v.getUint32(pos + 10, true) * 0x100000000;
    const n = ogg[pos + 26]!;
    let len = 0;
    for (let i = 0; i < n; i++) len += ogg[pos + 27 + i]!;
    const body = pos + 27 + n;
    if (ogg[body] === 0x4f && isOpusHead(ogg.subarray(body, body + 19))) preSkip = v.getUint16(body + 10, true);
    granule = g;
    pos = body + len;
  }
  return Math.max(0, (granule - preSkip) / 48000);
}
