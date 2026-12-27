/* Removes hidden details from a music file before it goes into a shared album.
 * Music files carry tags (artist, comments, cover pictures, dates, and for some shops the
 * buyer's name and email). The sound itself is copied unchanged; only parts known to be
 * needed for playing are kept, and everything else is left out or blanked.
 * FL.audioTags.clean() returns null when a file can't be cleaned with certainty, so the
 * caller can ask first instead of sharing the details silently.
 */
"use strict";
(function (FL) {
  const LATIN = new TextDecoder("latin1");
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const str4 = (b, at, n = 4) => LATIN.decode(b.subarray(at, at + n));
  class Unsupported extends Error {}
  const need = (cond) => { if (!cond) throw new Unsupported("This music file has an unexpected layout."); };

  /** Where the sound starts, after any ID3v2 tags at the front. */
  function skipId3(b) {
    let p = 0;
    while (p + 10 <= b.length && str4(b, p, 3) === "ID3") {
      const size = ((b[p + 6] & 127) << 21) | ((b[p + 7] & 127) << 14) | ((b[p + 8] & 127) << 7) | (b[p + 9] & 127);
      p += 10 + size + (b[p + 5] & 0x10 ? 10 : 0);
    }
    return Math.min(p, b.length);
  }

  /* ---------- MP3 and AAC (ADTS): keep complete sound frames, nothing between them ---------- */
  const BITRATES = {
    1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // MPEG 1, layer III
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], // MPEG 2 and 2.5, layer III
  };
  const RATES = [44100, 48000, 32000];
  /** Frame at p: { len, kind } or null. Frames of one song all have the same kind. */
  function mp3Frame(b, p) {
    if (p + 4 > b.length || b[p] !== 0xff || (b[p + 1] & 0xe0) !== 0xe0) return null;
    const ver = (b[p + 1] >> 3) & 3, layer = (b[p + 1] >> 1) & 3; // ver: 3 = MPEG 1, 2 = MPEG 2, 0 = 2.5
    const br = b[p + 2] >> 4, sr = (b[p + 2] >> 2) & 3;
    if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return null;
    const rate = RATES[sr] / (ver === 3 ? 1 : ver === 2 ? 2 : 4);
    const kbps = BITRATES[ver === 3 ? 1 : 2][br];
    const len = Math.floor(((ver === 3 ? 144000 : 72000) * kbps) / rate) + ((b[p + 2] >> 1) & 1);
    return { len, kind: ver * 4 + sr };
  }
  function adtsFrame(b, p) {
    if (p + 7 > b.length || b[p] !== 0xff || (b[p + 1] & 0xf6) !== 0xf0) return null;
    const len = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5);
    return len > 7 ? { len, kind: b[p + 2] & 0xfc } : null;
  }
  function keepFrames(b, frameAt) {
    const parts = [];
    let p = skipId3(b), kind = -1, kept = 0;
    while (p < b.length) {
      const f = frameAt(b, p);
      if (f && (kind < 0 || f.kind === kind) && p + f.len <= b.length) {
        const end = p + f.len;
        // After a gap, believe a frame only if another one follows it (tags can look like one).
        const next = frameAt(b, end);
        const follows = Boolean(next && next.kind === f.kind);
        const inStep = parts.length > 0 && parts[parts.length - 1].end === p;
        if (inStep || follows) {
          if (kind < 0) kind = f.kind;
          if (inStep) parts[parts.length - 1].end = end; else parts.push({ start: p, end });
          kept += f.len;
          p = end;
          continue;
        }
      }
      p++;
    }
    // Mostly not sound frames: it isn't the format it looked like.
    need(kept > 0 && kept >= (b.length - skipId3(b)) * 0.5);
    return parts.map((r) => b.subarray(r.start, r.end));
  }

  /* ---------- WAV ---------- */
  function cleanWav(b) {
    const v = view(b), parts = [];
    let p = 12, total = 4, fmt = false, data = false;
    while (p + 8 <= b.length && !data) {
      const id = str4(b, p), size = v.getUint32(p + 4, true);
      const end = Math.min(b.length, p + 8 + size);
      if (id === "fmt " || id === "fact" || id === "data") {
        if (id === "fmt ") { need(size >= 16 && size <= 64 && !fmt); fmt = true; }
        if (id === "fact") need(size <= 16);
        if (id === "data") data = true;
        const body = b.subarray(p + 8, end), head = new Uint8Array(8);
        head.set(b.subarray(p, p + 4));
        view(head).setUint32(4, body.length, true);
        parts.push(head, body);
        total += 8 + body.length;
        if (body.length % 2) { parts.push(new Uint8Array(1)); total++; }
      }
      p += 8 + size + (size % 2);
    }
    need(fmt && data);
    const riff = new Uint8Array(12);
    riff.set(b.subarray(0, 4));
    view(riff).setUint32(4, total, true);
    riff.set(b.subarray(8, 12), 8);
    return [riff, ...parts];
  }

  /* ---------- FLAC ---------- */
  function cleanFlac(b, at) {
    let p = at + 4, last = false;
    const keep = [];
    while (!last) {
      need(p + 4 <= b.length);
      last = (b[p] & 0x80) !== 0;
      const type = b[p] & 0x7f, len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
      need(p + 4 + len <= b.length);
      if (type === 0 || type === 3) { const block = b.slice(p, p + 4 + len); block[0] = type; keep.push(block); } // stream info, seek table
      p += 4 + len;
    }
    need(keep.length > 0 && keep[0][0] === 0 && b[p] === 0xff);
    keep[keep.length - 1][0] |= 0x80;
    // Tags some programs add at the very end.
    let end = b.length;
    for (let again = true; again;) {
      again = false;
      if (end - 128 > p && str4(b, end - 128, 3) === "TAG") { end -= 128; again = true; }
      if (end - 32 > p && str4(b, end - 32, 8) === "APETAGEX") {
        const v = view(b), size = v.getUint32(end - 20, true) + (v.getUint32(end - 12, true) & 0x80000000 ? 32 : 0);
        need(size >= 32 && end - size > p);
        end -= size;
        again = true;
      }
    }
    return [b.subarray(at, at + 4), ...keep, b.subarray(p, end)];
  }

  /* ---------- M4A / MP4: unwanted boxes become blank "free" boxes of the same size ---------- */
  const set = (s) => new Set(s.split("|"));
  const KEEP = Object.assign(Object.create(null), {
    top: set("ftyp|moov|mdat|moof"),
    moov: set("mvhd|trak|mvex|iods"),
    trak: set("tkhd|edts|mdia"),
    mdia: set("mdhd|hdlr|minf"),
    minf: set("smhd|dinf|stbl"),
    stbl: set("stsd|stts|ctts|stss|stsc|stsz|stz2|stco|co64|sgpd|sbgp|sdtp"),
    entry: set("esds|alac|btrt|chan|dac3|dec3|dOps|dfLa"),
  });
  const SOUND_ENTRIES = set("mp4a|alac|ac-3|ec-3|Opus|fLaC");
  function cleanMp4(input) {
    const b = input.slice(), v = view(b);
    let tracks = 0, media = false;
    const blank = (start, body, end) => { b.set([0x66, 0x72, 0x65, 0x65], start + 4); b.fill(0, body, end); };
    function walk(start, end, where) {
      let p = start;
      while (p < end) {
        if (where !== "top" && end - p < 8) { b.fill(0, p, end); return; } // a few closing zero bytes
        need(p + 8 <= end);
        let size = v.getUint32(p), body = p + 8;
        if (size === 1) { need(p + 16 <= end); size = v.getUint32(p + 8) * 4294967296 + v.getUint32(p + 12); body = p + 16; }
        else if (size === 0) { need(where === "top"); size = end - p; }
        need(size >= body - p && p + size <= end);
        const type = str4(b, p + 4), stop = p + size;
        if (type === "sinf") throw new Unsupported("copy-protected");
        if (!KEEP[where].has(type)) blank(p, body, stop);
        else if (type === "mdat") media = true;
        else if (type === "mvhd" || type === "tkhd" || type === "mdhd") { // dates it was made and changed
          need(stop - body >= 20);
          b.fill(0, body + 4, body + (b[body] === 1 ? 20 : 12));
        } else if (type === "hdlr") {
          need(stop - body >= 24 && str4(b, body + 8) === "soun"); // pictures or chapter text: not cleanable here
          b.fill(0, body + 12, stop); // the name of the program that made it
        } else if (type === "stsd") {
          need(stop - body >= 8 && v.getUint32(body + 4) === 1);
          const e = body + 8, esize = v.getUint32(e);
          need(esize >= 36 && e + esize === stop && SOUND_ENTRIES.has(str4(b, e + 4)));
          need(v.getUint16(e + 16) === 0); // QuickTime's older sound descriptions
          walk(e + 36, stop, "entry"); // shops put the buyer's name in here
        } else if (type === "trak") { tracks++; walk(body, stop, "trak"); }
        else if (KEEP[type]) walk(body, stop, type);
        p = stop;
      }
    }
    walk(0, b.length, "top");
    need(tracks === 1 && media);
    return [b];
  }

  /* ---------- Ogg (Vorbis, Opus, FLAC): blank the comments, keep every size the same ---------- */
  const OGG_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n << 24;
      for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function oggCrc(page) {
    let c = 0;
    for (let i = 0; i < page.length; i++) c = ((c << 8) ^ OGG_CRC[((c >>> 24) ^ page[i]) & 0xff]) >>> 0;
    return c;
  }
  /** Same-length comment packet with no comments. head: bytes before the comments. */
  function emptyComments(packet, head, framing) {
    const out = new Uint8Array(packet.length).fill(0x20);
    const room = packet.length - head - 8 - framing;
    need(room >= 0);
    out.set(packet.subarray(0, head));
    view(out).setUint32(head, room, true);
    view(out).setUint32(packet.length - 4 - framing, 0, true);
    if (framing) out[packet.length - 1] = 1;
    return out;
  }
  function cleanOgg(input) {
    const b = input.slice(), v = view(b);
    let p = 0, codec = "", serial = 0, packetNo = 0, spans = [], headersDone = false, headerPackets = 0;
    const pages = [];
    const finish = () => {
      const len = spans.reduce((n, s) => n + s[1] - s[0], 0);
      const packet = new Uint8Array(len);
      let at = 0;
      for (const [s, e] of spans) { packet.set(b.subarray(s, e), at); at += e - s; }
      let out = null;
      if (packetNo === 0) {
        if (str4(packet, 0, 7) === "\u0001vorbis") codec = "vorbis";
        else if (str4(packet, 0, 8) === "OpusHead") codec = "opus";
        else if (str4(packet, 0, 5) === "\u007fFLAC") { codec = "flac"; need(len >= 9); headerPackets = 65536; }
        need(codec);
      } else if (codec === "vorbis") {
        need(str4(packet, 0, 7) === "\u0003vorbis");
        out = emptyComments(packet, 7, 1);
        headersDone = true;
      } else if (codec === "opus") {
        need(str4(packet, 0, 8) === "OpusTags");
        out = emptyComments(packet, 8, 0);
        headersDone = true;
      } else {
        need(len >= 4 && packet[0] !== 0xff && packetNo < headerPackets);
        const type = packet[0] & 0x7f;
        if (type === 4) out = emptyComments(packet, 4, 0);
        else if (type !== 3) { out = new Uint8Array(len); out.set(packet.subarray(0, 4)); out[0] = (packet[0] & 0x80) | 1; } // padding
        headersDone = (packet[0] & 0x80) !== 0;
      }
      if (out) { at = 0; for (const [s, e] of spans) { b.set(out.subarray(at, at + e - s), s); at += e - s; } }
      packetNo++;
      spans = [];
    };
    while (p < b.length) {
      if (p + 27 > b.length || str4(b, p) !== "OggS") { need(headersDone); break; } // tags after the end
      const n = b[p + 26], first = (b[p + 5] & 2) !== 0;
      need(p + 27 + n <= b.length);
      if (p === 0) { need(first); serial = v.getUint32(14, true); } else need(!first && v.getUint32(p + 14, true) === serial); // one song only
      let at = p + 27 + n;
      for (let i = 0; i < n; i++) {
        const seg = b[p + 27 + i];
        if (!headersDone) {
          need(at + seg <= b.length);
          spans.push([at, at + seg]);
          if (seg < 255) finish();
        }
        at += seg;
      }
      if (at > b.length) break; // cut-off last page
      pages.push([p, at]);
      p = at;
    }
    need(headersDone && pages.length > 0);
    for (const [s, e] of pages) { v.setUint32(s + 22, 0, true); v.setUint32(s + 22, oggCrc(b.subarray(s, e)), true); }
    return [b.subarray(0, pages[pages.length - 1][1])];
  }

  /** The same music with nothing but the sound, as a Blob, or null if that isn't possible. */
  async function clean(blob) {
    const b = new Uint8Array(await blob.arrayBuffer());
    const at = skipId3(b);
    const as = (parts, type) => new Blob(parts, { type });
    try {
      if (str4(b, 0) === "RIFF" && str4(b, 8) === "WAVE") return as(cleanWav(b), "audio/wav");
      if (str4(b, at) === "fLaC") return as(cleanFlac(b, at), "audio/flac");
      if (str4(b, 0) === "OggS") return as(cleanOgg(b), "audio/ogg");
      if (str4(b, 4) === "ftyp") return as(cleanMp4(b), "audio/mp4");
      if (adtsFrame(b, at)) return as(keepFrames(b, adtsFrame), "audio/aac");
      return as(keepFrames(b, mp3Frame), "audio/mpeg");
    } catch (e) {
      if (e instanceof Unsupported || e instanceof RangeError) return null;
      throw e;
    }
  }

  FL.audioTags = { clean };
})(window.FL);
