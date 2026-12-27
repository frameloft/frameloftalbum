/* Tiny made-up music files, each with a secret in every place tags can hide. They have the
 * right structure for the tag remover but are not real recordings. */
"use strict";
window.FLAudioFixtures = (function () {
  const SECRET = "PRIVATE-NAME-AND-EMAIL";
  const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const cat = (...parts) => {
    const list = parts.map((p) => (typeof p === "string" ? enc(p) : p));
    const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of list) { out.set(p, at); at += p.length; }
    return out;
  };
  const be = (n, size = 4) => Uint8Array.from({ length: size }, (_, i) => Math.floor(n / 2 ** (8 * (size - 1 - i))) & 255);
  const le = (n, size = 4) => be(n, size).reverse();
  const zeros = (n) => new Uint8Array(n);
  const latin = (b) => new TextDecoder("latin1").decode(b);
  const id3v2 = () => cat("ID3", [4, 0, 0, 0, 0, 0, 40], SECRET.padEnd(40));
  const id3v1 = () => cat("TAG", SECRET.padEnd(125));
  const ape = () => { // items, then a footer whose size covers both
    const item = cat(le(SECRET.length), le(0), "Artist\0", SECRET);
    return cat(item, "APETAGEX", le(2000), le(item.length + 32), le(1), le(0), zeros(8));
  };

  function mp3() {
    const frame = (n) => cat([0xff, 0xfb, 0x90, 0x00], new Uint8Array(413).fill(n)); // 128 kbps, 44.1 kHz
    const sound = cat(...Array.from({ length: 8 }, (_, i) => frame(i + 1)));
    return [cat(id3v2(), sound, ape(), id3v1()), sound, "audio/mpeg"];
  }
  function aac() {
    const frame = (n) => cat([0xff, 0xf1, 0x50, 0x80, 107 >> 3, (107 & 7) << 5, 0xfc], new Uint8Array(100).fill(n));
    const sound = cat(...Array.from({ length: 8 }, (_, i) => frame(i + 1)));
    return [cat(id3v2(), sound, id3v1()), sound, "audio/aac"];
  }
  function wav() {
    const chunk = (id, body) => cat(id, le(body.length), body, zeros(body.length % 2));
    const sound = Uint8Array.from({ length: 400 }, (_, i) => i % 256);
    const body = cat("WAVE", chunk("fmt ", cat(le(1, 2), le(1, 2), le(8000), le(16000), le(2, 2), le(16, 2))),
      chunk("LIST", cat("INFO", chunk("IART", enc(SECRET)))), chunk("data", sound), chunk("id3 ", id3v2()));
    return [cat("RIFF", le(body.length), body), sound, "audio/wav"];
  }
  const flacBlock = (type, body, last) => cat([type | (last ? 0x80 : 0)], be(body.length, 3), body);
  const vorbisComments = () => cat(le(4), "test", le(1), le(SECRET.length + 7), "ARTIST=", SECRET);
  function flac() {
    const sound = cat([0xff, 0xf8], new Uint8Array(300).fill(9));
    return [cat(id3v2(), "fLaC", flacBlock(0, zeros(34)), flacBlock(4, vorbisComments()), flacBlock(6, enc(SECRET)), flacBlock(2, enc("app1" + SECRET), true), sound, ape(), id3v1()), sound, "audio/flac"];
  }
  function m4a() {
    const box = (type, ...body) => { const b = cat(...body); return cat(be(b.length + 8), type, b); };
    const dates = () => cat(zeros(4), "\x55\x55\x55\x55\x66\x66\x66\x66", zeros(80));
    const sound = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) % 256);
    const entry = box("mp4a", zeros(28), box("esds", zeros(20)), box("pinf", SECRET));
    const stbl = box("stbl", box("stsd", zeros(4), be(1), entry), box("stco", zeros(4), be(1), be(1234)));
    const mdia = box("mdia", box("mdhd", dates()), box("hdlr", zeros(8), "soun", zeros(12), SECRET), box("minf", box("smhd", zeros(8)), stbl));
    const moov = box("moov", box("mvhd", dates()), box("trak", box("tkhd", dates()), mdia, box("udta", SECRET)), box("udta", box("meta", SECRET)));
    return [cat(box("ftyp", "M4A ", zeros(4)), moov, box("free", SECRET), box("mdat", sound), box("uuid", SECRET.repeat(2))), sound, "audio/mp4"];
  }
  /** One page per packet; the checksums are left at 0, which the tag remover fills in. */
  function ogg(packets) {
    return cat(...packets.map((p, i) => {
      const lacing = [...new Array(Math.floor(p.length / 255)).fill(255), p.length % 255];
      return cat("OggS", [0, i === 0 ? 2 : 0], zeros(8), le(77), le(i), zeros(4), [lacing.length], lacing, p);
    }));
  }
  const oggSound = () => new Uint8Array(200).fill(5);
  const vorbis = () => [ogg([cat("\x01vorbis", zeros(23)), cat("\x03vorbis", vorbisComments(), [1]), cat("\x05vorbis", zeros(30)), oggSound()]), oggSound(), "audio/ogg"];
  const opus = () => [ogg([cat("OpusHead", zeros(11)), cat("OpusTags", vorbisComments()), oggSound()]), oggSound(), "audio/ogg"];
  const oggFlac = () => [ogg([cat("\x7fFLAC", [1, 0], be(2, 2), "fLaC", flacBlock(0, zeros(34))), flacBlock(4, vorbisComments()), flacBlock(6, enc(SECRET), true), oggSound()]), oggSound(), "audio/ogg"];

  function files() {
    const out = {};
    for (const [name, make] of Object.entries({ MP3: mp3, AAC: aac, WAV: wav, FLAC: flac, M4A: m4a, "Ogg Vorbis": vorbis, "Ogg Opus": opus, "Ogg FLAC": oggFlac })) {
      const [bytes, sound, type] = make();
      out[name] = { blob: new Blob([bytes]), sound: latin(sound), type };
    }
    return out;
  }
  return { SECRET, files };
})();
