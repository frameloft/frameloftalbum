/* Test fixtures: generated sample photos (no real personal photos needed), with
 * camera EXIF written into some of them, including a GPS block that must never be read. */
"use strict";
window.FLFixtures = (function () {
  function exifSegment(o) {
    // Little-endian TIFF: IFD0 (Make, Model, ExifIFD ptr, GPS ptr) + Exif IFD + GPS IFD.
    const ascii = (s) => { const b = new TextEncoder().encode(s + "\0"); return b; };
    const make = ascii(o.make), model = ascii(o.model), lens = ascii(o.lens);
    const buf = new ArrayBuffer(1024);
    const v = new DataView(buf);
    const u8 = new Uint8Array(buf);
    v.setUint16(0, 0x4949, true); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
    let p = 8;
    const ifd0 = [[0x010f, 2, make.length, "make"], [0x0110, 2, model.length, "model"], [0x8769, 4, 1, "exif"], [0x8825, 4, 1, "gps"]];
    const exifEntries = [[0x829a, 5, 1, "exp"], [0x829d, 5, 1, "fnum"], [0x8827, 3, 1, "iso"], [0x920a, 5, 1, "focal"], [0xa434, 2, lens.length, "lens"]];
    const ifd0Size = 2 + ifd0.length * 12 + 4;
    const exifAt = p + ifd0Size;
    const exifSize = 2 + exifEntries.length * 12 + 4;
    const gpsAt = exifAt + exifSize;
    const gpsSize = 2 + 1 * 12 + 4;
    let data = gpsAt + gpsSize;
    const put = (bytes) => { const at = data; u8.set(bytes, at); data += bytes.length + (bytes.length % 2); return at; };
    const rat = (n, d) => { const at = data; v.setUint32(at, n, true); v.setUint32(at + 4, d, true); data += 8; return at; };
    v.setUint16(p, ifd0.length, true);
    ifd0.forEach(([tag, type, count, key], i) => {
      const e = p + 2 + i * 12;
      v.setUint16(e, tag, true); v.setUint16(e + 2, type, true); v.setUint32(e + 4, count, true);
      if (key === "make") v.setUint32(e + 8, put(make), true);
      if (key === "model") v.setUint32(e + 8, put(model), true);
      if (key === "exif") v.setUint32(e + 8, exifAt, true);
      if (key === "gps") v.setUint32(e + 8, gpsAt, true);
    });
    v.setUint16(exifAt, exifEntries.length, true);
    exifEntries.forEach(([tag, type, count, key], i) => {
      const e = exifAt + 2 + i * 12;
      v.setUint16(e, tag, true); v.setUint16(e + 2, type, true); v.setUint32(e + 4, count, true);
      if (key === "exp") v.setUint32(e + 8, rat(1, o.shutter), true);
      if (key === "fnum") v.setUint32(e + 8, rat(o.f * 10, 10), true);
      if (key === "iso") v.setUint16(e + 8, o.iso, true);
      if (key === "focal") v.setUint32(e + 8, rat(o.focal, 1), true);
      if (key === "lens") v.setUint32(e + 8, put(lens), true);
    });
    v.setUint16(gpsAt, 1, true); // a GPS latitude entry that must be ignored
    v.setUint16(gpsAt + 2, 0x0002, true); v.setUint16(gpsAt + 4, 5, true); v.setUint32(gpsAt + 6, 3, true); v.setUint32(gpsAt + 10, rat(51, 1), true);
    const tiff = u8.slice(0, data);
    const seg = new Uint8Array(4 + 6 + tiff.length);
    const sv = new DataView(seg.buffer);
    sv.setUint16(0, 0xffe1); sv.setUint16(2, 2 + 6 + tiff.length);
    seg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
    seg.set(tiff, 10);
    return seg;
  }

  function withExif(jpegBytes, o) {
    const seg = exifSegment(o);
    const out = new Uint8Array(jpegBytes.length + seg.length);
    out.set(jpegBytes.subarray(0, 2), 0);
    out.set(seg, 2);
    out.set(jpegBytes.subarray(2), 2 + seg.length);
    return out;
  }

  const SCENES = [
    ["Sunrise over the bay", ["#f7b267", "#f4845f", "#2b4162"], 1800, 1200],
    ["Forest path", ["#a7c957", "#386641", "#1b2d1a"], 1200, 1800],
    ["Old town street", ["#e9c46a", "#e76f51", "#264653"], 1800, 1200],
    ["Blue hour", ["#8ecae6", "#219ebc", "#023047"], 1800, 1200],
    ["Lavender field", ["#cdb4db", "#9d4edd", "#3c096c"], 1800, 1200],
    ["Snowy peak", ["#f8f9fa", "#adb5bd", "#343a40"], 1200, 1800],
    ["Harbour lights", ["#ffd166", "#ef476f", "#073b4c"], 1800, 1200],
    ["Desert dunes", ["#fec89a", "#f9844a", "#6f1d1b"], 1800, 1200],
  ];
  async function makePhotos(n) {
    const files = [];
    for (let i = 0; i < Math.min(n || SCENES.length, SCENES.length); i++) {
      const [name, cols, w, h] = SCENES[i];
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, cols[0]); g.addColorStop(0.55, cols[1]); g.addColorStop(1, cols[2]);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = "rgba(255,255,255,0.85)";
      x.beginPath(); x.arc(w * (0.25 + 0.06 * i), h * 0.3, Math.min(w, h) * 0.08, 0, Math.PI * 2); x.fill();
      x.fillStyle = cols[2];
      x.beginPath(); x.moveTo(0, h);
      for (let k = 0; k <= 8; k++) x.lineTo((w / 8) * k, h * (0.62 + 0.12 * Math.sin(k * 1.3 + i)));
      x.lineTo(w, h); x.fill();
      x.fillStyle = "rgba(255,255,255,0.9)"; x.font = "bold " + Math.round(h * 0.05) + "px sans-serif";
      x.fillText(name, w * 0.05, h * 0.93);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
      let bytes = new Uint8Array(await blob.arrayBuffer());
      if (i % 3 !== 2) bytes = withExif(bytes, { make: "SONY", model: "ILCE-7M4", lens: i % 2 ? "FE 24-70mm F2.8 GM II" : "FE 35mm F1.4 GM", shutter: [250, 60, 1000, 125][i % 4], f: [2.8, 1.4, 8, 4][i % 4], iso: [100, 400, 200, 800][i % 4], focal: i % 2 ? 50 : 35 });
      files.push(new File([bytes], name + ".jpg", { type: "image/jpeg" }));
    }
    return files;
  }
  return { makePhotos, withExif, exifSegment };
})();
