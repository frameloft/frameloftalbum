/* Photo import, working copies, thumbnails and the basic-edit pipeline.
 * Imported photos are re-encoded into clean JPEG working copies. Re-encoding drops
 * all embedded metadata (GPS, names, serial numbers), so nothing private can leak
 * into exports. Only the camera/lens/exposure summary is kept, separately.
 */
"use strict";
(function (FL) {
  const WORK_MAX = 3840; // long edge of the stored working copy (4K)
  const THUMB_MAX = 360;
  const MAX_FILE = 200 * 1024 * 1024;
  const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.jpg,.jpeg,.png,.webp,.heic,.heif,.avif";

  const urlCache = new Map(); // photoId → thumb object URL
  const bitmapCache = new Map(); // `${id}|${size}|${editsKey}` → canvas
  const sourceCache = new Map(); // photoId → ImageBitmap (working copy)
  const CACHE_PIXELS = 60e6;
  let cachedPixels = 0;

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  function fitSize(w, h, max) {
    const s = Math.min(1, max / Math.max(w, h));
    return [Math.round(w * s), Math.round(h * s)];
  }

  async function decode(blob) {
    try {
      return await createImageBitmap(blob, { imageOrientation: "from-image" });
    } catch (_) {
      // Fallback through <img> (e.g. HEIC on Safari).
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.decoding = "async";
        img.src = url;
        await img.decode();
        return await createImageBitmap(img);
      } finally { URL.revokeObjectURL(url); }
    }
  }

  /** Import files into the album. Returns the new photo records. */
  async function importFiles(album, files, onProgress) {
    const added = [];
    const skipped = [];
    let i = 0;
    for (const file of files) {
      i++;
      if (onProgress) onProgress(i, files.length, file.name);
      if (album.photos.length + added.length >= FL.model.LIMITS.photos) { skipped.push(file.name + " (album is full)"); continue; }
      if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name)) { skipped.push(file.name); continue; }
      if (file.size > MAX_FILE) { skipped.push(file.name + " (too large)"); continue; }
      const id = FL.uid();
      try {
        const info = await FL.exif.readFileExif(file);
        const bmp = await decode(file);
        const [w, h] = fitSize(bmp.width, bmp.height, WORK_MAX);
        const c = makeCanvas(w, h);
        const ctx = c.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close && bmp.close();
        const work = await FL.canvasToBlob(c, "image/jpeg", 0.92);
        const [tw, th] = fitSize(w, h, THUMB_MAX);
        const t = makeCanvas(tw, th);
        const tctx = t.getContext("2d");
        tctx.imageSmoothingQuality = "high";
        tctx.drawImage(c, 0, 0, tw, th);
        const thumb = await FL.canvasToBlob(t, "image/jpeg", 0.82);
        await FL.store.putBlob(album.id, "photo", id, work);
        await FL.store.putBlob(album.id, "thumb", id, thumb);
        delete info.orientation; // already applied
        added.push({ id, name: FL.str(file.name.replace(/\.[^.]+$/, ""), 120), w, h, info, edits: FL.model.defaultEdits() });
      } catch (e) {
        // Don't leave half a photo behind (for example when the disk is full).
        for (const kind of ["photo", "thumb"]) await FL.store.deleteBlob(album.id, kind, id).catch(() => null);
        skipped.push(file.name + (/heic|heif/i.test(file.name) ? " (HEIC is not supported here; export it as JPEG first)" : ""));
      }
    }
    return { added, skipped };
  }

  async function thumbURL(albumId, photoId) {
    if (urlCache.has(photoId)) return urlCache.get(photoId);
    const b = await FL.store.getBlob(albumId, "thumb", photoId);
    if (!(b instanceof Blob)) return "";
    const u = URL.createObjectURL(b);
    urlCache.set(photoId, u);
    return u;
  }
  async function source(albumId, photoId) {
    if (sourceCache.has(photoId)) return sourceCache.get(photoId);
    const b = await FL.store.getBlob(albumId, "photo", photoId);
    if (!(b instanceof Blob)) return null;
    const bmp = await createImageBitmap(b);
    sourceCache.set(photoId, bmp);
    if (sourceCache.size > 40) { // keep memory bounded
      const first = sourceCache.keys().next().value;
      const old = sourceCache.get(first);
      if (old && old.close) old.close();
      sourceCache.delete(first);
    }
    return bmp;
  }
  function forget(photoId) {
    if (urlCache.has(photoId)) { URL.revokeObjectURL(urlCache.get(photoId)); urlCache.delete(photoId); }
    const s = sourceCache.get(photoId);
    if (s && s.close) s.close();
    sourceCache.delete(photoId);
    for (const k of [...bitmapCache.keys()]) if (k.startsWith(photoId + "|")) { const c = bitmapCache.get(k); cachedPixels -= c.width * c.height; bitmapCache.delete(k); }
  }
  function resetCaches() {
    for (const u of urlCache.values()) URL.revokeObjectURL(u);
    urlCache.clear();
    for (const s of sourceCache.values()) if (s && s.close) s.close();
    sourceCache.clear();
    bitmapCache.clear();
    cachedPixels = 0;
  }

  function editsKey(e) {
    return [e.exposure, e.contrast, e.saturation, e.warmth, e.vignette, e.bw ? 1 : 0, e.rotate, e.flipH ? 1 : 0].join(",");
  }
  function isNeutral(e) {
    return !e.exposure && !e.contrast && !e.saturation && !e.warmth && !e.vignette && !e.bw && !e.rotate && !e.flipH;
  }

  /** Apply basic edits to pixels. Same code for the editor, the player and every export. */
  function applyTone(ctx, w, h, e) {
    if (!e.exposure && !e.contrast && !e.saturation && !e.warmth && !e.bw && !e.vignette) return;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const expo = Math.pow(2, e.exposure / 50); // ±2 stops
    const con = 1 + e.contrast / 100;
    const sat = e.bw ? 0 : 1 + e.saturation / 100;
    const warmR = 1 + e.warmth / 400, warmB = 1 - e.warmth / 400;
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) lut[i] = ((i / 255) * expo - 0.5) * con * 255 + 127.5;
    const vig = e.vignette / 100;
    const cx = w / 2, cy = h / 2, maxd = Math.hypot(cx, cy);
    for (let y = 0, p = 0; y < h; y++) {
      const dy = (y - cy) * (y - cy);
      for (let x = 0; x < w; x++, p += 4) {
        let r = lut[d[p]] * warmR, g = lut[d[p + 1]], b = lut[d[p + 2]] * warmB;
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
        if (vig) {
          const f = 1 - vig * Math.pow(Math.sqrt((x - cx) * (x - cx) + dy) / maxd, 2.2) * 0.9;
          r *= f; g *= f; b *= f;
        }
        d[p] = r; d[p + 1] = g; d[p + 2] = b;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /**
   * The photo with its edits applied, no larger than maxSize on the long edge.
   * Cached, so drawing the same page again is instant.
   */
  async function edited(albumId, photo, maxSize) {
    const size = Math.min(WORK_MAX, Math.max(64, Math.round(maxSize)));
    const bucket = size <= 480 ? 480 : size <= 1200 ? 1200 : size <= 2000 ? 2000 : WORK_MAX;
    const k = photo.id + "|" + bucket + "|" + editsKey(photo.edits);
    if (bitmapCache.has(k)) return bitmapCache.get(k);
    const src = await source(albumId, photo.id);
    if (!src) return null;
    const e = photo.edits;
    const rot = e.rotate === 90 || e.rotate === 270;
    const [w, h] = fitSize(rot ? src.height : src.width, rot ? src.width : src.height, bucket);
    const c = makeCanvas(w, h);
    const ctx = c.getContext("2d", { willReadFrequently: !isNeutral(e) });
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    ctx.translate(w / 2, h / 2);
    if (e.flipH) ctx.scale(-1, 1);
    ctx.rotate((e.rotate * Math.PI) / 180);
    const dw = rot ? h : w, dh = rot ? w : h;
    ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    applyTone(ctx, w, h, e);
    bitmapCache.set(k, c);
    cachedPixels += w * h;
    while (cachedPixels > CACHE_PIXELS && bitmapCache.size > 1) { // bounded memory (~240 MB)
      const oldK = bitmapCache.keys().next().value;
      const old = bitmapCache.get(oldK);
      cachedPixels -= old.width * old.height;
      bitmapCache.delete(oldK);
    }
    return c;
  }

  FL.photos = { ACCEPT, importFiles, thumbURL, source, edited, forget, resetCaches, makeCanvas, fitSize, isNeutral, decode };
})(window.FL);
