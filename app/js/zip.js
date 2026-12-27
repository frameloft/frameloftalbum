/* Tiny ZIP writer/reader for .flalbum project files (stored, uncompressed: photos
 * are already compressed JPEGs). The reader never writes anything to disk; it only
 * hands back in-memory blobs for names it was asked for, so "zip-slip" path tricks
 * have nothing to act on. Every offset and size is checked against the file.
 */
"use strict";
(function (FL) {
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,80}(\/[a-z0-9][a-z0-9._-]{0,80})?$/i;
  const MAX_ENTRIES = 5000;
  const MAX_TOTAL = 4 * 1024 * 1024 * 1024; // 4 GB, the limit of classic ZIP
  const MAX_DIRECTORY = 4 * 1024 * 1024; // far more than MAX_ENTRIES names need

  /** entries: [{name, data: Uint8Array}] → Blob */
  function writeZip(entries) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const e of entries) {
      if (!NAME_RE.test(e.name)) throw new Error("Bad entry name");
      const name = enc.encode(e.name);
      const crc = crc32(e.data);
      const size = e.data.length;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, 0, true); // stored
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);
      parts.push(local.buffer, name, e.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, size, true);
      c.setUint32(24, size, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c.buffer, name);
      offset += 30 + name.length + size;
      if (offset > MAX_TOTAL) throw new Error("Album is too large to save as one file.");
    }
    let csize = 0;
    for (const p of central) csize += p.byteLength;
    // Never write a file that readZip would refuse to open again.
    if (offset + csize + 22 > MAX_TOTAL) throw new Error("Album is too large to save as one file.");
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, csize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
  }

  /** Read a stored ZIP into a Map(name → Blob). Throws on anything malformed. */
  async function readZip(blob) {
    if (blob.size < 22 || blob.size > MAX_TOTAL) throw new Error("Not a valid album file.");
    const tailLen = Math.min(blob.size, 22 + 65535);
    const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Not a valid album file.");
    const count = tail.getUint16(eocd + 10, true);
    const cdSize = tail.getUint32(eocd + 12, true);
    const cdOffset = tail.getUint32(eocd + 16, true);
    if (count > MAX_ENTRIES || cdSize > MAX_DIRECTORY || cdOffset + cdSize > blob.size) throw new Error("Album file is damaged.");
    const cd = new DataView(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
    const dec = new TextDecoder("utf-8", { fatal: true });
    const out = new Map();
    const ranges = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw new Error("Album file is damaged.");
      const method = cd.getUint16(p + 10, true);
      const size = cd.getUint32(p + 20, true);
      const usize = cd.getUint32(p + 24, true);
      const nlen = cd.getUint16(p + 28, true);
      const xlen = cd.getUint16(p + 30, true);
      const clen = cd.getUint16(p + 32, true);
      const lho = cd.getUint32(p + 42, true);
      if (p + 46 + nlen > cd.byteLength) throw new Error("Album file is damaged.");
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
      p += 46 + nlen + xlen + clen;
      if (method !== 0 || size !== usize || !NAME_RE.test(name) || out.has(name)) throw new Error("Album file contains an unexpected item.");
      const lh = new DataView(await blob.slice(lho, lho + 30).arrayBuffer());
      if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new Error("Album file is damaged.");
      const start = lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      if (start + size > cdOffset) throw new Error("Album file is damaged.");
      ranges.push([lho, start + size]);
      out.set(name, blob.slice(start, start + size));
    }
    // Every item must have its own bytes. Otherwise a tiny file could list one photo
    // thousands of times and fill the disk when it is opened.
    ranges.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) throw new Error("Album file is damaged.");
    return out;
  }

  FL.zip = { writeZip, readZip, crc32, MAX_TOTAL };
})(window.FL);
