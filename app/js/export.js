/* Exports: video (MP4 / MOV / WebM), interactive album (one HTML file), website
 * embed, print / PDF, page images, and the .flalbum project file.
 * Exported photos are re-encoded pixels only: no GPS, no file names, no metadata.
 * Music in shared albums is cleaned of its hidden tags first (audiotags.js).
 */
"use strict";
(function (FL) {
  const { h, icon, modal, toast } = FL;
  const M = FL.model;
  const app = () => FL.app;

  /* ---------- Progress modal ---------- */
  function progress(title) {
    const bar = h("div", { class: "progress" }, h("i"));
    const label = h("p", { class: "muted", text: "Preparing…" });
    let cancelled = false;
    const cancel = h("button", { on: { click: () => { cancelled = true; cancel.disabled = true; label.textContent = "Stopping…"; } } }, "Cancel");
    const box = h("div", { class: "backdrop" }, h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div", { class: "modal-head" }, icon("export", 18), h("h2", { text: title })),
      h("div", { class: "modal-body" }, label, bar),
      h("div", { class: "modal-foot" }, cancel)));
    document.body.append(box);
    return {
      set(frac, text) { bar.firstChild.style.width = Math.round(FL.clamp(frac, 0, 1) * 100) + "%"; if (text) label.textContent = text; },
      get cancelled() { return cancelled; },
      close() { box.remove(); },
    };
  }

  /** Render every page to JPEG blobs at `long` px. */
  async function renderAllPages(long, prog, from, to) {
    const a = app().album;
    const out = [];
    for (let i = 0; i < a.pages.length; i++) {
      if (prog && prog.cancelled) throw new Error("cancelled");
      const c = await FL.render.renderPage(a, a.pages[i], long, { quality: 1 });
      out.push(await FL.canvasToBlob(c, "image/jpeg", 0.9));
      if (prog) prog.set(from + (to - from) * ((i + 1) / a.pages.length), "Preparing page " + (i + 1) + " of " + a.pages.length + "…");
    }
    return out;
  }
  function fileBase() { return FL.safeFileName(app().album.title, "album"); }

  /* ---------- Video ---------- */
  const VIDEO_SIZES = {
    "1080p": { label: "1920 × 1080 (Full HD, TV)", w: 1920, h: 1080, bps: 12e6 },
    "720p": { label: "1280 × 720 (smaller file)", w: 1280, h: 720, bps: 6e6 },
    "4k": { label: "3840 × 2160 (4K)", w: 3840, h: 2160, bps: 40e6 },
    vertical: { label: "1080 × 1920 (phone, Reels, Shorts)", w: 1080, h: 1920, bps: 12e6 },
    square: { label: "1080 × 1080 (square)", w: 1080, h: 1080, bps: 10e6 },
  };
  function pickMime(format) {
    const mp4 = ['video/mp4;codecs="avc1.640028,mp4a.40.2"', 'video/mp4;codecs="avc1.4D4028,mp4a.40.2"', 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"', "video/mp4;codecs=avc1", "video/mp4"];
    const webm = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const list = format === "webm" ? webm : mp4;
    if (typeof MediaRecorder === "undefined") return "";
    return list.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  }

  async function exportVideo(opts) {
    const a = app().album;
    const size = VIDEO_SIZES[opts.size] || VIDEO_SIZES["1080p"];
    const mime = pickMime(opts.format);
    if (!mime) {
      toast(opts.format === "webm" ? "This device can't record WebM video." : "This browser can't record MP4. Use the desktop app, Safari or Chrome, or choose WebM.", "error", 7000);
      return;
    }
    if (!(await FL.music.checkBeforeExport("video"))) return;
    const rt = FL.rt;
    const geo = rt.geometry(size.w, size.h, M.aspectRatio(a), a.display, 0.05);
    const pageLong = Math.round(Math.max(geo.single ? geo.page.w : geo.left.w, geo.single ? geo.page.h : geo.left.h));
    const tl = rt.timeline(a.pages.length, a.display, a.pageSeconds, a.transitionSeconds);
    const end = tl.duration + 0.6;
    const prog = progress("Exporting video");
    let audioCtx = null;
    try {
      const jpgs = await renderAllPages(pageLong, prog, 0, 0.15);
      const canvas = FL.photos.makeCanvas(size.w, size.h);
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(30);
      const trackBlob = await FL.music.trackBlob();
      let source = null;
      if (trackBlob) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const buf = await audioCtx.decodeAudioData(await trackBlob.arrayBuffer());
        source = audioCtx.createBufferSource();
        source.buffer = buf;
        source.loop = a.music.loop;
        const gain = audioCtx.createGain();
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(gain).connect(dest);
        const t0 = audioCtx.currentTime + 0.05;
        const fin = Math.min(a.music.fadeIn, end / 3), fout = Math.min(a.music.fadeOut, end / 3);
        gain.gain.setValueAtTime(0, t0);
        gain.gain.linearRampToValueAtTime(a.music.volume, t0 + Math.max(0.05, fin));
        gain.gain.setValueAtTime(a.music.volume, t0 + Math.max(0.06, end - fout));
        gain.gain.linearRampToValueAtTime(0, t0 + end);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        source._t0 = t0;
      }
      // Decoded pages, kept for a few views around the current one.
      const bitmaps = new Map();
      const loadingSet = new Set();
      const need = (pi) => {
        if (pi === null || bitmaps.has(pi) || loadingSet.has(pi)) return;
        loadingSet.add(pi);
        createImageBitmap(jpgs[pi]).then((b) => { bitmaps.set(pi, b); loadingSet.delete(pi); });
      };
      const ensureViews = async (vi) => {
        for (let k = vi; k <= vi + 2; k++) if (tl.views[k]) tl.views[k].forEach(need);
        for (const [pi, b] of bitmaps) {
          const keep = [vi - 1, vi, vi + 1, vi + 2].some((k) => tl.views[k] && tl.views[k].includes(pi));
          if (!keep) { b.close(); bitmaps.delete(pi); }
        }
        const wanted = tl.views[vi].filter((x) => x !== null);
        for (let tries = 0; tries < 200 && wanted.some((x) => !bitmaps.has(x)); tries++) await new Promise((r) => setTimeout(r, 10));
      };
      await ensureViews(0);
      if (tl.views[1]) await ensureViews(1).then(() => ensureViews(0));
      const img = (i) => (i === null ? null : bitmaps.get(i) || null);
      const colors = { stage: a.stage, paper: a.paper };
      const transitionFor = (vi) => { const pi = tl.views[vi].find((x) => x !== null); return M.pageTransition(a, a.pages[pi]); };

      const chunks = [];
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: size.bps, audioBitsPerSecond: 192000 });
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise((r) => { rec.onstop = r; });
      rt.drawView(ctx, size.w, size.h, geo, tl.views[0], img, colors);
      rec.start(1000);
      if (source) source.start(source._t0);
      const start = performance.now();
      let lastView = -1;
      await new Promise((resolve) => {
        const frame = () => {
          if (prog.cancelled) { resolve(); return; }
          const t = (performance.now() - start) / 1000;
          if (t >= end) { resolve(); return; }
          const st = tl.steps.find((s) => t >= s.start && t < s.start + s.dur) || tl.steps[tl.steps.length - 1];
          const vi = st.kind === "hold" ? st.view : st.from;
          if (vi !== lastView) { lastView = vi; ensureViews(vi); }
          if (st.kind === "hold") rt.drawView(ctx, size.w, size.h, geo, tl.views[st.view], img, colors);
          else {
            const p = (t - st.start) / st.dur;
            rt.drawTransition(ctx, size.w, size.h, geo, tl.views[st.from], tl.views[st.to], p, transitionFor(st.to), true, img, colors);
          }
          prog.set(0.15 + 0.85 * (t / end), "Recording " + FL.formatTime(t) + " of " + FL.formatTime(end) + ". Keep this window open and visible.");
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      rec.stop();
      await stopped;
      for (const b of bitmaps.values()) b.close();
      if (prog.cancelled) { toast("Video export cancelled."); return; }
      const isMp4 = mime.startsWith("video/mp4");
      const ext = opts.format === "mov" && isMp4 ? "mov" : isMp4 ? "mp4" : "webm";
      const type = ext === "mov" ? "video/quicktime" : isMp4 ? "video/mp4" : "video/webm";
      const blob = new Blob(chunks, { type });
      prog.close();
      if (await FL.saveBlob(blob, fileBase(), "Video", ext)) toast("Video saved (" + FL.formatBytes(blob.size) + ").", "success");
    } catch (e) {
      if (!(e && e.message === "cancelled")) toast("Video export failed: " + (e && e.message ? e.message : "unknown error"), "error", 7000);
    } finally {
      prog.close();
      if (audioCtx) audioCtx.close();
    }
  }

  /* ---------- Interactive album (single HTML file) ---------- */
  function escHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
  function safeJson(v) {
    return JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }
  async function sha256b64(text) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    let s = "";
    new Uint8Array(d).forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s);
  }
  const BOOT = [
    "(function(){",
    "var RT=__RT__();",
    "var D=__DATA__;",
    "var host=document.getElementById('album');",
    "var V=RT.views(D.pages.length,D.display);",
    "RT.createPlayer(host,{count:D.pages.length,",
    "getPage:function(i){var im=new Image();im.src=D.pages[i];return im.decode().then(function(){return im;});},",
    "aspect:D.aspect,display:D.display,colors:D.colors,",
    "transitionFor:function(vi){var pi=V[vi][0]===null?V[vi][1]:V[vi][0];return D.transitions[pi]||'fade';},",
    "pageSeconds:D.pageSeconds,transitionSeconds:D.transitionSeconds,autoplay:D.autoplay,loop:D.loop,",
    "music:D.music,external:D.external,title:D.title,labels:D.labels,startOverlay:true});",
    "})();",
  ].join("\n");

  async function buildHtml(opts) {
    const a = app().album;
    const prog = progress(opts.embed ? "Preparing website embed" : "Exporting interactive album");
    try {
      const long = opts.quality === "high" ? 2400 : 1600;
      const jpgs = await renderAllPages(long, prog, 0, 0.9);
      const pages = [];
      for (const b of jpgs) pages.push(await FL.blobToDataURL(b));
      let music = null;
      const track = await FL.music.trackToShare(opts.keepMusicTags === true);
      if (track) music = { url: await FL.blobToDataURL(track), volume: a.music.volume, fadeIn: a.music.fadeIn, fadeOut: a.music.fadeOut, loop: a.music.loop };
      const data = {
        title: a.title, display: a.display, aspect: M.aspectRatio(a), colors: { stage: a.stage, paper: a.paper },
        transitions: a.pages.map((p) => M.pageTransition(a, p)), pageSeconds: a.pageSeconds, transitionSeconds: a.transitionSeconds,
        autoplay: opts.autoplay !== false, loop: opts.loop === true, music, external: a.music.mode === "external",
        labels: a.pages.map(FL.render.pageText), pages,
      };
      prog.set(0.95, "Packing the album…");
      const script = BOOT.replace("__RT__", () => "(" + FLRuntime.toString() + ")").replace("__DATA__", () => safeJson(data)); // eslint-disable-line no-undef
      const css = "html,body{margin:0;height:100%;background:" + a.stage + "}#album{position:fixed;inset:0}\n" + FL.rt.CSS;
      const csp = "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'sha256-" + (await sha256b64(css)) + "'; script-src 'sha256-" + (await sha256b64(script)) + "'; base-uri 'none'; form-action 'none'";
      const html = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n" +
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">\n" +
        "<meta http-equiv=\"Content-Security-Policy\" content=\"" + csp + "\">\n" +
        "<meta name=\"generator\" content=\"Frameloft Digital Albums\">\n" +
        "<title>" + escHtml(a.title) + "</title>\n<style>" + css + "</style>\n</head>\n<body>\n<div id=\"album\"></div>\n<script>" + script + "</script>\n</body>\n</html>\n";
      prog.close();
      return new Blob([html], { type: "text/html" });
    } finally {
      prog.close();
    }
  }

  async function exportHtml(opts) {
    if (!(await FL.music.checkBeforeExport(opts.embed ? "embed" : "html"))) return;
    const tags = await FL.music.checkTags();
    if (!tags) return;
    let blob;
    try { blob = await buildHtml({ ...opts, keepMusicTags: tags === "keep" }); } catch (e) { if (!(e && e.message === "cancelled")) toast("Export failed: " + (e && e.message ? e.message : "unknown error"), "error", 6000); return; }
    const name = fileBase();
    if (!(await FL.saveBlob(blob, name, "Web page", "html"))) return;
    toast("Interactive album saved (" + FL.formatBytes(blob.size) + ").", "success");
    if (opts.embed) showEmbedCode(name + ".html");
  }

  function showEmbedCode(fileName) {
    const a = app().album;
    const ar = M.ASPECTS[a.aspect];
    const ratio = a.display === "spread" ? ar.w * 2 + " / " + ar.h : ar.w + " / " + ar.h;
    const code = '<iframe src="' + fileName + '" title="' + escHtml(a.title) + '" style="width:100%;aspect-ratio:' + ratio + ';border:0" sandbox="allow-scripts" allow="fullscreen; autoplay" allowfullscreen loading="lazy"></iframe>';
    const ta = h("textarea", { rows: "5", readonly: true, spellcheck: "false", class: "code", value: code });
    ta.value = code;
    modal("Embed on your website", [
      h("ol", { class: "steps" },
        h("li", { text: "Upload “" + fileName + "” to your website, next to the page where the album should appear." }),
        h("li", { text: "Paste this code into that page (in an HTML or “custom code” block):" })),
      ta,
      h("p", { class: "hint", text: "The album runs in a locked-down frame (sandbox): it cannot read your website, cookies or visitors' data, and it loads nothing from the internet." }),
    ], [
      { label: "Copy code", value: "copy", kind: "", check: () => { navigator.clipboard.writeText(code).then(() => toast("Embed code copied.", "success"), () => { ta.select(); toast("Select the code and copy it."); }); return false; } },
      { label: "Done", value: true, kind: "primary" },
    ], { wide: true, icon: "globe" });
  }

  /* ---------- Print / PDF ---------- */
  async function exportPrint(opts) {
    const a = app().album;
    const ar = M.ASPECTS[a.aspect];
    const longIn = Number(opts.printSize) || 12;
    const wIn = ar.w >= ar.h ? longIn : longIn * ar.w / ar.h;
    const hIn = ar.w >= ar.h ? longIn * ar.h / ar.w : longIn;
    const prog = progress("Preparing pages for print");
    let holder = null, sheet = null;
    try {
      const jpgs = await renderAllPages(Math.min(4800, Math.round(longIn * 300)), prog, 0, 1);
      prog.close();
      holder = h("div", { id: "print-pages" });
      const urls = jpgs.map((b) => URL.createObjectURL(b));
      for (const u of urls) holder.append(h("img", { src: u, alt: "" }));
      document.body.append(holder);
      await Promise.all(Array.from(holder.querySelectorAll("img")).map((im) => im.decode().catch(() => null)));
      sheet = new CSSStyleSheet();
      sheet.replaceSync("@page{size:" + wIn.toFixed(2) + "in " + hIn.toFixed(2) + "in;margin:0}");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      document.body.classList.add("printing");
      window.print();
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000);
    } catch (e) {
      if (!(e && e.message === "cancelled")) toast("Print failed: " + (e && e.message ? e.message : "unknown error"), "error", 6000);
    } finally {
      prog.close();
      document.body.classList.remove("printing");
      if (holder) holder.remove();
      if (sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    }
  }

  /* ---------- Page images (ZIP of JPEGs) ---------- */
  async function exportImages(opts) {
    const prog = progress("Exporting page images");
    try {
      const jpgs = await renderAllPages(Number(opts.imageSize) || 3000, prog, 0, 0.95);
      const entries = [];
      for (let i = 0; i < jpgs.length; i++) entries.push({ name: "page-" + String(i + 1).padStart(3, "0") + ".jpg", data: new Uint8Array(await jpgs[i].arrayBuffer()) });
      const zip = FL.zip.writeZip(entries);
      prog.close();
      if (await FL.saveBlob(zip, fileBase() + " pages", "ZIP archive", "zip")) toast("Page images saved.", "success");
    } catch (e) {
      if (!(e && e.message === "cancelled")) toast("Export failed: " + (e && e.message ? e.message : "unknown error"), "error", 6000);
    } finally { prog.close(); }
  }

  /* ---------- Album file (.flalbum) ---------- */
  /** Session-only memory of the file each album was opened from or saved to. */
  const albumFiles = new Map();
  const rememberFile = (albumId, path) => { if (typeof path === "string" && path) albumFiles.set(albumId, path); };
  const albumFile = (albumId) => albumFiles.get(albumId) || "";

  /**
   * Pack an album (any album in storage, not only the open one) into .flalbum bytes:
   * album.json plus its photos, thumbnails and embedded music.
   */
  async function packAlbum(a, onPhoto) {
    const entries = [{ name: "album.json", data: new TextEncoder().encode(JSON.stringify(a)) }];
    let i = 0;
    for (const p of a.photos) {
      const b = await FL.store.getBlob(a.id, "photo", p.id);
      const t = await FL.store.getBlob(a.id, "thumb", p.id);
      if (b instanceof Blob) entries.push({ name: "photos/" + p.id + ".jpg", data: new Uint8Array(await b.arrayBuffer()) });
      if (t instanceof Blob) entries.push({ name: "thumbs/" + p.id + ".jpg", data: new Uint8Array(await t.arrayBuffer()) });
      if (onPhoto) onPhoto(++i, a.photos.length);
    }
    if (a.music.mode === "embed" && a.music.trackId) {
      const track = await FL.store.getBlob(a.id, "music", a.music.trackId);
      if (track instanceof Blob) entries.push({ name: "music/" + a.music.trackId + ".bin", data: new Uint8Array(await track.arrayBuffer()) });
    }
    return new Blob([FL.zip.writeZip(entries)], { type: "application/octet-stream" });
  }

  /**
   * Save the album as a .flalbum file. Save writes to the file it came from or was last
   * saved to (desktop app); Save As (opts.as), or no file yet, asks where to save.
   */
  async function saveProject(opts = {}) {
    const a = app().album;
    if (!a) return;
    const known = !opts.as && FL.tauri() ? albumFile(a.id) : "";
    const prog = progress(known ? "Saving " + FL.fileNameOf(known) : "Saving album file");
    try {
      await app().saveNow();
      const zip = await packAlbum(a, (i, n) => {
        if (prog.cancelled) throw new Error("cancelled");
        prog.set(i / (n + 1), "Packing photo " + i + " of " + n + "…");
      });
      prog.close();
      if (known) {
        try {
          await FL.writeChosenFile(known, zip);
          toast("Saved to “" + FL.fileNameOf(known) + "”.", "success");
          return;
        } catch (_) {
          albumFiles.delete(a.id); // e.g. moved or now read-only: ask where to save instead
        }
      }
      const where = await FL.saveBlob(zip, fileBase(), "Frameloft album", "flalbum");
      if (!where) return;
      rememberFile(a.id, where);
      toast(typeof where === "string" ? "Saved to “" + FL.fileNameOf(where) + "”. Open it on any device with Frameloft Digital Albums." : "Album file saved. Open it on any device with Frameloft Digital Albums.", "success", 5000);
    } catch (e) {
      if (!(e && e.message === "cancelled")) toast("Could not save: " + (e && e.message ? e.message : "unknown error"), "error", 6000);
    } finally { prog.close(); }
  }

  /** Open a .flalbum file as a new album copy (in a project, if given). Everything inside is validated. */
  async function importProject(file, project) {
    const files = await FL.zip.readZip(file);
    const json = files.get("album.json");
    if (!json || json.size > 20 * 1024 * 1024) throw new Error("This is not a Frameloft album file.");
    const album = M.sanitizeAlbum(JSON.parse(await json.text()));
    album.id = FL.uid();
    await FL.store.importing(album.id, () => storeImport(album, files, project));
    rememberFile(album.id, FL.pickedPath(file));
    return album.id;
  }
  /** A copy with its own bytes. WebKit stores the whole album file for every piece cut from it. */
  const ownBytes = async (b, type) => new Blob([await b.arrayBuffer()], { type });
  async function storeImport(album, files, project) {
    const keep = [];
    for (const p of album.photos) {
      const b = files.get("photos/" + p.id + ".jpg");
      if (!b) continue;
      const jpeg = await ownBytes(b, "image/jpeg");
      try { const bmp = await createImageBitmap(jpeg); p.w = bmp.width; p.h = bmp.height; bmp.close(); } catch (_) { continue; }
      await FL.store.putBlob(album.id, "photo", p.id, jpeg);
      let t = files.get("thumbs/" + p.id + ".jpg");
      if (!t) {
        const bmp = await createImageBitmap(jpeg);
        const [tw, th] = FL.photos.fitSize(bmp.width, bmp.height, 360);
        const c = FL.photos.makeCanvas(tw, th);
        c.getContext("2d").drawImage(bmp, 0, 0, tw, th);
        bmp.close();
        t = await FL.canvasToBlob(c, "image/jpeg", 0.82);
      }
      await FL.store.putBlob(album.id, "thumb", p.id, await ownBytes(t, "image/jpeg"));
      keep.push(p);
    }
    const ids = new Set(keep.map((p) => p.id));
    album.photos = keep;
    for (const pg of album.pages) for (const s of pg.slots) if (!ids.has(s.photoId)) s.photoId = "";
    if (album.music.mode === "embed") {
      const m = files.get("music/" + album.music.trackId + ".bin");
      if (m && m.size <= 80 * 1024 * 1024) await FL.store.putBlob(album.id, "music", album.music.trackId, await ownBytes(m, "audio/mpeg"));
      else { album.music.mode = "none"; album.music.trackId = ""; }
    }
    await FL.store.saveAlbum(album, null, project || "");
  }

  /* ---------- Export dialog ---------- */
  async function open() {
    const a = app().album;
    if (!a.photos.length && a.pages.length <= 1) { toast("Add some photos and pages first."); return; }
    const tl = FL.rt.timeline(a.pages.length, a.display, a.pageSeconds, a.transitionSeconds);
    const opts = { kind: "video", format: "mp4", size: "1080p", quality: "standard", autoplay: true, loop: false, printSize: "12", imageSize: "3000" };
    const detail = h("div", { class: "export-detail" });
    const kinds = [
      ["video", "film", "Video", "MP4 or MOV for TV, phones, YouTube and social media."],
      ["html", "book", "Interactive album", "One HTML file with page turning and music. Opens offline in any browser."],
      ["embed", "globe", "Website embed", "The interactive album plus ready-to-paste code for your website."],
      ["print", "printer", "Print / PDF", "Each page as a printed sheet. Choose “Save as PDF” to make a PDF."],
      ["images", "image", "Page images", "Every page as a high-resolution JPEG, in a ZIP file."],
      ["project", "save", "Album file (.flalbum)", "Back up the album, or move it to another computer, iPad or iPhone."],
    ];
    const cards = kinds.map(([id, ic, title, hint]) => {
      const c = h("button", { class: ["kind", id === opts.kind ? "active" : ""], on: { click: () => { opts.kind = id; cards.forEach((x) => x.classList.toggle("active", x === c)); fill(); } } },
        icon(ic, 20), h("b", { text: title }), h("small", { class: "muted", text: hint }));
      return c;
    });
    const { select, check } = FL.inspector.helpers;
    function fill() {
      FL.clear(detail);
      const music = a.music.mode === "embed" ? "Music: “" + a.music.trackName + "” is included." : a.music.mode === "external" ? "Music: none saved (you chose your own music player)." : "Music: none.";
      if (opts.kind === "video") {
        detail.append(
          select("Format", opts.format, [["mp4", "MP4 (H.264) — plays everywhere"], ["mov", "MOV — QuickTime file name for Apple apps (same H.264 video)"], ["webm", "WebM — for browsers that can't make MP4"]], (v) => { opts.format = v; }),
          select("Size", opts.size, Object.entries(VIDEO_SIZES).map(([k, v]) => [k, v.label]), (v) => { opts.size = v; }),
          h("p", { class: "hint", text: "Length: " + FL.formatTime(tl.duration) + ". " + music + " The video is recorded in real time, so it takes about as long as the album plays. Keep this window open and visible while it records." }));
      } else if (opts.kind === "html" || opts.kind === "embed") {
        detail.append(
          select("Quality", opts.quality, [["standard", "Standard — smaller file, quick to load"], ["high", "High — sharper on large screens"]], (v) => { opts.quality = v; }),
          check("Start playing automatically", opts.autoplay, (v) => { opts.autoplay = v; }),
          check("Start again after the last page", opts.loop, (v) => { opts.loop = v; }),
          h("p", { class: "hint", text: music + (opts.kind === "embed" ? " Websites are public: embedded music must be non-proprietary (royalty-free, public domain or licensed)." : "") }));
      } else if (opts.kind === "print") {
        detail.append(select("Page size (long edge)", opts.printSize, [["8", "8 inches (20 cm)"], ["10", "10 inches (25 cm)"], ["12", "12 inches (30 cm)"], ["14", "14 inches (36 cm)"]], (v) => { opts.printSize = v; }),
          h("p", { class: "hint", text: "Pages are rendered at 300 dpi. In the print window, pick your printer, or choose “Save as PDF”." }));
      } else if (opts.kind === "images") {
        detail.append(select("Image size (long edge)", opts.imageSize, [["2000", "2000 px"], ["3000", "3000 px"], ["4800", "4800 px (large prints)"]], (v) => { opts.imageSize = v; }));
      } else {
        detail.append(h("p", { class: "hint", text: "Saves photos, layout, text and music in one file. Opening it creates a copy of the album. It is meant for you: it keeps photo names and the original music file with its details. To share an album, choose Interactive album or Video." }));
      }
    }
    fill();
    const go = await modal("Export album", [h("div", { class: "kinds" }, cards), detail],
      [{ label: "Cancel", value: false }, { label: "Export", value: true, kind: "primary" }], { wide: true, icon: "export" });
    if (!go) return;
    await app().saveNow();
    if (opts.kind === "video") return exportVideo(opts);
    if (opts.kind === "html") return exportHtml(opts);
    if (opts.kind === "embed") return exportHtml({ ...opts, embed: true });
    if (opts.kind === "print") return exportPrint(opts);
    if (opts.kind === "images") return exportImages(opts);
    return saveProject();
  }

  FL.exporter = { open, saveProject, importProject, albumFile, packAlbum, buildHtml, exportVideo, pickMime, safeJson, escHtml };
})(window.FL);
