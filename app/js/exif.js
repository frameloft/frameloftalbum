/* Minimal, defensive EXIF reader for JPEG files.
 * Reads only camera, lens and exposure settings. Location (GPS) is never read,
 * so it can never be shown or exported. Every offset is bounds-checked and every
 * loop is capped, so a damaged or hostile file cannot hang or crash the app.
 */
"use strict";
(function (FL) {
  const MAX_SCAN = 512 * 1024;
  const MAX_ENTRIES = 400;

  const TAGS = {
    0x010f: "make", 0x0110: "model", 0x0112: "orientation", 0x8769: "exifPointer",
    0x829a: "exposureTime", 0x829d: "fNumber", 0x8827: "iso", 0x9003: "dateTaken",
    0x920a: "focalLength", 0xa405: "focal35", 0xa433: "lensMake", 0xa434: "lensModel",
  };

  function parseExif(buffer) {
    const out = {};
    try {
      const view = new DataView(buffer, 0, Math.min(buffer.byteLength, MAX_SCAN));
      if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return out; // not a JPEG
      let pos = 2;
      let guard = 0;
      while (pos + 4 <= view.byteLength && guard++ < 64) {
        if (view.getUint8(pos) !== 0xff) return out;
        const marker = view.getUint8(pos + 1);
        if (marker === 0xda || marker === 0xd9) return out; // start of image data / end
        const len = view.getUint16(pos + 2);
        if (len < 2) return out;
        if (marker === 0xe1 && pos + 10 <= view.byteLength &&
            view.getUint32(pos + 4) === 0x45786966 && view.getUint16(pos + 8) === 0) { // "Exif\0\0"
          const start = pos + 10;
          const end = Math.min(view.byteLength, pos + 2 + len);
          readTiff(view, start, end, out);
          return out;
        }
        pos += 2 + len;
      }
    } catch (_) { /* damaged file: return what we have */ }
    return out;
  }

  function readTiff(view, start, end, out) {
    if (start + 8 > end) return;
    const order = view.getUint16(start);
    const le = order === 0x4949;
    if (!le && order !== 0x4d4d) return;
    if (view.getUint16(start + 2, le) !== 42) return;
    const ifd0 = view.getUint32(start + 4, le);
    const seen = new Set();
    const exifPtr = readIfd(view, start, end, start + ifd0, le, out, seen);
    if (exifPtr) readIfd(view, start, end, start + exifPtr, le, out, seen);
  }

  function readIfd(view, base, end, at, le, out, seen) {
    if (seen.has(at) || at < base || at + 2 > end) return 0;
    seen.add(at);
    const count = Math.min(view.getUint16(at, le), MAX_ENTRIES);
    let exifPtr = 0;
    for (let i = 0; i < count; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > end) break;
      const tag = view.getUint16(e, le);
      const name = TAGS[tag];
      if (!name) continue; // GPS (0x8825) and everything else is ignored on purpose
      const type = view.getUint16(e + 2, le);
      const n = view.getUint32(e + 4, le);
      const val = readValue(view, base, end, e + 8, type, n, le);
      if (val === undefined) continue;
      if (name === "exifPointer") exifPtr = typeof val === "number" ? val : 0;
      else out[name] = val;
    }
    return exifPtr;
  }

  const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  function readValue(view, base, end, valueAt, type, n, le) {
    const size = SIZES[type];
    if (!size || n < 1 || n > 4096) return undefined;
    const total = size * n;
    let p = valueAt;
    if (total > 4) {
      p = base + view.getUint32(valueAt, le);
      if (p < base || p + total > end) return undefined;
    }
    switch (type) {
      case 2: { // ASCII
        let s = "";
        for (let i = 0; i < Math.min(n, 128); i++) {
          const c = view.getUint8(p + i);
          if (c === 0) break;
          s += String.fromCharCode(c);
        }
        return FL.str(s.trim(), 96);
      }
      case 3: return view.getUint16(p, le);
      case 4: return view.getUint32(p, le);
      case 9: return view.getInt32(p, le);
      case 5: case 10: {
        const a = type === 5 ? view.getUint32(p, le) : view.getInt32(p, le);
        const b = type === 5 ? view.getUint32(p + 4, le) : view.getInt32(p + 4, le);
        return b === 0 ? undefined : { n: a, d: b };
      }
      default: return undefined;
    }
  }

  /** Turn raw tags into small display strings. All values are clamped/sanitised. */
  function summarize(raw) {
    const r = raw || {};
    const ratio = (x) => (x && typeof x === "object" && Number.isFinite(x.n / x.d) ? x.n / x.d : undefined);
    const info = {};
    const make = typeof r.make === "string" ? r.make : "";
    const model = typeof r.model === "string" ? r.model : "";
    if (model) info.camera = FL.str(model.toLowerCase().startsWith(make.toLowerCase().split(" ")[0]) || !make ? model : make + " " + model, 60);
    if (typeof r.lensModel === "string" && r.lensModel) info.lens = FL.str(r.lensModel, 60);
    const f = ratio(r.fNumber);
    if (f && f > 0.5 && f < 128) info.aperture = "f/" + (Math.round(f * 10) / 10);
    const t = ratio(r.exposureTime);
    if (t && t > 0 && t < 3600) info.shutter = t >= 1 ? (Math.round(t * 10) / 10) + " s" : "1/" + Math.round(1 / t) + " s";
    if (typeof r.iso === "number" && r.iso > 0 && r.iso < 10000000) info.iso = "ISO " + r.iso;
    const fl = ratio(r.focalLength);
    if (fl && fl > 0 && fl < 5000) info.focal = Math.round(fl) + " mm";
    if (typeof r.orientation === "number" && r.orientation >= 1 && r.orientation <= 8) info.orientation = r.orientation;
    if (typeof r.dateTaken === "string" && /^\d{4}:\d{2}:\d{2}/.test(r.dateTaken)) info.date = r.dateTaken.slice(0, 10).replace(/:/g, "-");
    return info;
  }

  /** Read just the start of the file; large photos are never loaded twice. */
  async function readFileExif(file) {
    if (!file || !/jpe?g$/i.test(file.type.split("/")[1] || file.name)) return {};
    const buf = await file.slice(0, MAX_SCAN).arrayBuffer();
    return summarize(parseExif(buf));
  }

  /** One line such as "Sony 24-70mm · f/2.8 · 1/250 s · ISO 200". */
  function metaLine(info, fields) {
    if (!info) return "";
    const want = fields || { camera: false, lens: true, focal: true, aperture: true, shutter: true, iso: true };
    const parts = [];
    if (want.camera && info.camera) parts.push(info.camera);
    if (want.lens && info.lens) parts.push(info.lens);
    if (want.focal && info.focal && !(info.lens && info.lens.includes(info.focal.replace(" ", "")))) parts.push(info.focal);
    if (want.aperture && info.aperture) parts.push(info.aperture);
    if (want.shutter && info.shutter) parts.push(info.shutter);
    if (want.iso && info.iso) parts.push(info.iso);
    return parts.join("  ·  ");
  }

  FL.exif = { parseExif, summarize, readFileExif, metaLine };
})(window.FL);
