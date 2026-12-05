/* Page renderer. Draws one album page onto a canvas at any size. The editor, the
 * player, video export, the interactive HTML export and print all use this one
 * renderer, so what you lay out is exactly what is played, exported and printed.
 */
"use strict";
(function (FL) {
  const M = () => FL.model;

  /** Rectangles (px) of every photo and text slot on a page of size W×H. */
  function geometry(album, page, W, H) {
    const L = M().LAYOUT_BY_ID[page.layout] || M().LAYOUT_BY_ID.one;
    const base = Math.min(W, H);
    const m = album.margin * base;
    const g = (album.gutter * base) / 2;
    const content = { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
    const full = { x: 0, y: 0, w: W, h: H };
    const place = (r, area, gut) => {
      let x0 = area.x + r.x * area.w, y0 = area.y + r.y * area.h;
      let x1 = area.x + (r.x + r.w) * area.w, y1 = area.y + (r.y + r.h) * area.h;
      const e = 0.001;
      if (gut) {
        if (r.x > e) x0 += g;
        if (r.y > e) y0 += g;
        if (r.x + r.w < 1 - e) x1 -= g;
        if (r.y + r.h < 1 - e) y1 -= g;
      }
      return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
    };
    return {
      layout: L,
      photos: L.p.map((r) => place(r, L.bleed ? full : content, !L.bleed)),
      texts: L.t.map((t) => place(t.r, t.overlay ? full : content, false)),
    };
  }

  function fontFor(album, slotDef, t) {
    const role = M().ROLES[slotDef.role] || M().ROLES.body;
    const key = t.font || (role.font === "heading" ? album.headingFont : album.bodyFont);
    return (M().FONTS[key] || M().FONTS.serif).css;
  }

  /** Word-wrap text into lines that fit maxW. Long words are broken. */
  function wrap(ctx, text, maxW) {
    const lines = [];
    for (const para of text.split("\n")) {
      if (!para.trim()) { lines.push(""); continue; }
      let line = "";
      for (const word of para.split(/\s+/)) {
        if (!word) continue;
        const test = line ? line + " " + word : word;
        if (ctx.measureText(test).width <= maxW) { line = test; continue; }
        if (line) lines.push(line);
        if (ctx.measureText(word).width <= maxW) { line = word; continue; }
        let chunk = "";
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxW && chunk) { lines.push(chunk); chunk = ch; } else chunk += ch;
        }
        line = chunk;
      }
      lines.push(line);
    }
    return lines;
  }

  function drawText(ctx, album, slotDef, t, rect, H, placeholder) {
    const role = M().ROLES[slotDef.role] || M().ROLES.body;
    const text = t.text || placeholder || "";
    if (!text) return;
    let size = ((t.size || slotDef.size || role.size) / 1000) * H;
    const weight = t.bold ? 700 : role.weight;
    const style = t.italic ? "italic " : "";
    const family = fontFor(album, slotDef, t);
    const lh = 1.32;
    let lines;
    for (let tries = 0; tries < 12; tries++) {
      ctx.font = style + weight + " " + size.toFixed(2) + "px " + family;
      lines = wrap(ctx, text, rect.w);
      if (lines.length * size * lh <= rect.h || size < 6) break;
      size *= 0.92; // shrink to fit before clipping
    }
    const maxLines = Math.max(1, Math.floor(rect.h / (size * lh)));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + " …";
    }
    const align = t.align || slotDef.align || "left";
    const blockH = lines.length * size * lh;
    let y = rect.y;
    if (slotDef.valign === "middle") y = rect.y + (rect.h - blockH) / 2;
    else if (slotDef.valign === "bottom") y = rect.y + rect.h - blockH;
    const x = align === "center" ? rect.x + rect.w / 2 : align === "right" ? rect.x + rect.w : rect.x;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x - 2, rect.y - 2, rect.w + 4, rect.h + 4);
    ctx.clip();
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    const fill = placeholder && !t.text ? "rgba(120,120,120,0.55)" : t.color || (slotDef.overlay ? "#ffffff" : album.textColor);
    ctx.fillStyle = fill;
    if (slotDef.overlay) { ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = size * 0.35; ctx.shadowOffsetY = size * 0.04; }
    lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * size * lh + size * (lh - 1) / 2));
    ctx.restore();
  }

  function drawMeta(ctx, album, line, r, H) {
    if (!line) return;
    const size = Math.max(9, H * 0.018);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    const bandH = size * 2.6;
    const grad = ctx.createLinearGradient(0, r.y + r.h - bandH, 0, r.y + r.h);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.5)");
    ctx.fillStyle = grad;
    ctx.fillRect(r.x, r.y + r.h - bandH, r.w, bandH);
    ctx.font = "500 " + size.toFixed(1) + "px " + M().FONTS.sans.css;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.textBaseline = "bottom";
    ctx.textAlign = "left";
    let text = line;
    while (ctx.measureText(text).width > r.w - size * 1.6 && text.length > 4) text = text.slice(0, -2);
    if (text !== line) text = text.replace(/\s*·?\s*$/, "") + "…";
    ctx.fillText(text, r.x + size * 0.8, r.y + r.h - size * 0.55);
    ctx.restore();
  }

  function photoDrawRect(img, r, slot) {
    const iw = img.width, ih = img.height;
    const s = (slot.fit === "fit" ? Math.min(r.w / iw, r.h / ih) : Math.max(r.w / iw, r.h / ih)) * slot.zoom;
    const dw = iw * s, dh = ih * s;
    const spanX = Math.abs(dw - r.w) / 2, spanY = Math.abs(dh - r.h) / 2;
    return { x: r.x + (r.w - dw) / 2 + slot.ox * spanX, y: r.y + (r.h - dh) / 2 + slot.oy * spanY, w: dw, h: dh, scale: s };
  }

  /**
   * Draw a page. opts.editing draws placeholders for empty slots.
   * Returns the geometry so the editor can hit-test clicks.
   */
  async function drawPage(canvas, album, page, opts = {}) {
    const W = canvas.width, H = canvas.height;
    const ctx = canvas.getContext("2d");
    const geo = geometry(album, page, W, H);
    // Load every photo first, then paint in one go (no flicker in the editor).
    const imgs = await Promise.all(page.slots.map(async (slot, i) => {
      const photo = slot.photoId && album.photos.find((p) => p.id === slot.photoId);
      if (!photo) return null;
      const r = geo.photos[i];
      if (!r) return null;
      const need = Math.max(r.w, r.h) * slot.zoom * (opts.quality || 1) * 1.15;
      const img = await FL.photos.edited(album.id, photo, need * Math.max(photo.w, photo.h) / Math.min(photo.w, photo.h));
      return img ? { img, photo } : null;
    }));
    ctx.save();
    ctx.fillStyle = page.background || album.paper;
    ctx.fillRect(0, 0, W, H);
    page.slots.forEach((slot, i) => {
      const r = geo.photos[i];
      if (!r) return;
      const it = imgs[i];
      if (!it) {
        if (opts.editing) {
          ctx.fillStyle = "rgba(128,128,128,0.16)";
          ctx.fillRect(r.x, r.y, r.w, r.h);
          ctx.strokeStyle = "rgba(128,128,128,0.45)";
          ctx.setLineDash([Math.max(4, H * 0.008), Math.max(4, H * 0.008)]);
          ctx.lineWidth = Math.max(1, H * 0.002);
          ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
          ctx.setLineDash([]);
          ctx.fillStyle = "rgba(110,110,110,0.8)";
          ctx.font = "500 " + Math.max(10, H * 0.026).toFixed(1) + "px " + M().FONTS.sans.css;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("Drop a photo here", r.x + r.w / 2, r.y + r.h / 2);
        }
        return;
      }
      const d = photoDrawRect(it.img, r, slot);
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(it.img, d.x, d.y, d.w, d.h);
      ctx.restore();
      if (slot.showMeta) drawMeta(ctx, album, FL.exif.metaLine(it.photo.info, album.metaFields), r, H);
    });
    geo.layout.t.forEach((def, i) => {
      const t = page.texts[i];
      if (!t) return;
      const ph = opts.editing ? (def.role === "heading" ? "Add a heading" : def.role === "subheading" ? "Add a subtitle" : def.role === "caption" ? "Add a caption" : "Write the story behind the photo…") : "";
      drawText(ctx, album, def, t, geo.texts[i], H, ph);
    });
    ctx.restore();
    return geo;
  }

  /** Render a page into a new canvas whose long edge is `long` px. */
  async function renderPage(album, page, long, opts) {
    const ar = M().aspectRatio(album);
    const w = ar >= 1 ? long : Math.round(long * ar);
    const h = ar >= 1 ? Math.round(long / ar) : long;
    const c = FL.photos.makeCanvas(w, h);
    await drawPage(c, album, page, opts);
    return c;
  }

  /** Plain text of a page, for screen readers in the player and exports. */
  function pageText(page) {
    return page.texts.map((t) => t.text).filter(Boolean).join(". ").slice(0, 600);
  }

  FL.render = { geometry, drawPage, renderPage, photoDrawRect, pageText };
})(window.FL);
