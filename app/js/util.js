/* Frameloft Digital Albums — shared helpers.
 * Security rules for the whole app (see SECURITY.md):
 *  - never use innerHTML / outerHTML / insertAdjacentHTML / document.write with any data;
 *  - user text is only ever placed with textContent or drawn on a canvas;
 *  - no network requests, no eval, no inline event handlers.
 */
"use strict";
window.FL = window.FL || {};

(function (FL) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const SAFE_ATTR = /^(id|class|title|type|value|min|max|step|placeholder|href|download|accept|multiple|checked|disabled|selected|for|name|rows|maxlength|tabindex|draggable|role|aria-[a-z-]+|data-[a-z-]+|width|height|src|alt|spellcheck|autocomplete|readonly|list|inputmode)$/;

  /** Build a DOM element safely. Strings become text nodes, never markup. */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "text") el.textContent = String(v);
        else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
        else if (k === "class") el.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : String(v);
        else if (k === "value" && "value" in el) el.value = String(v);
        else if (k === "checked" && "checked" in el) el.checked = Boolean(v);
        else if (SAFE_ATTR.test(k)) {
          if ((k === "href" || k === "src") && !/^(blob:|data:image\/|#|\.\/|[a-z0-9_-]+\.html$)/i.test(String(v))) continue;
          el.setAttribute(k, v === true ? "" : String(v));
        }
      }
    }
    append(el, children);
    return el;
  }
  function append(el, children) {
    for (const c of children.flat(4)) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  /* ---------- Icons: simple original line icons drawn on a 24×24 grid ---------- */
  const ICONS = {
    plus: ["M12 5v14", "M5 12h14"],
    play: ["M7 5l12 7-12 7z"],
    pause: ["M8 5v14", "M16 5v14"],
    export: ["M12 3v12", "M7 10l5 5 5-5", "M4 19h16"],
    import: ["M12 15V3", "M7 8l5-5 5 5", "M4 19h16"],
    image: ["M4 5h16v14H4z", "M4 16l5-5 4 4 3-3 4 4", "M15.5 9.5h.01"],
    text: ["M5 6h14", "M12 6v13", "M9 19h6"],
    music: ["M9 18V6l11-2v12", "M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z", "M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"],
    undo: ["M9 14L4 9l5-5", "M4 9h11a5 5 0 0 1 0 10h-3"],
    redo: ["M15 14l5-5-5-5", "M20 9H9a5 5 0 0 0 0 10h3"],
    settings: ["M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3", "M4.9 4.9l2.1 2.1", "M17 17l2.1 2.1", "M4.9 19.1L7 17", "M17 7l2.1-2.1"],
    trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13"],
    layout: ["M4 4h16v16H4z", "M4 11h16", "M11 11v9"],
    left: ["M15 5l-7 7 7 7"],
    right: ["M9 5l7 7-7 7"],
    up: ["M5 15l7-7 7 7"],
    down: ["M5 9l7 7 7-7"],
    book: ["M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2", "M12 6c2-1.5 5-2 8-2v14c-3 0-6 .5-8 2", "M12 6v14"],
    copy: ["M8 8h12v12H8z", "M4 16V4h12"],
    close: ["M6 6l12 12", "M18 6L6 18"],
    camera: ["M4 8h4l2-3h4l2 3h4v11H4z", "M12 10.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"],
    fit: ["M4 9V4h5", "M20 9V4h-5", "M4 15v5h5", "M20 15v5h-5"],
    folder: ["M3 6h6l2 2h10v11H3z"],
    save: ["M5 4h11l3 3v13H5z", "M8 4v5h7V4", "M8 20v-6h8v6"],
    sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2", "M12 20v2", "M2 12h2", "M20 12h2"],
    moon: ["M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"],
    fullscreen: ["M4 9V4h5", "M15 4h5v5", "M20 15v5h-5", "M9 20H4v-5"],
    rotate: ["M20 12a8 8 0 1 1-2.3-5.6", "M20 4v4h-4"],
    flip: ["M12 3v18", "M8 7L4 12l4 5z", "M16 7l4 5-4 5z"],
    info: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 11v6", "M12 7.5h.01"],
    warn: ["M12 3l10 18H2z", "M12 10v5", "M12 18h.01"],
    globe: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18", "M12 3c3 3 3 15 0 18", "M12 3c-3 3-3 15 0 18"],
    film: ["M4 4h16v16H4z", "M8 4v16", "M16 4v16", "M4 8h4", "M4 12h4", "M4 16h4", "M16 8h4", "M16 12h4", "M16 16h4"],
    printer: ["M7 9V3h10v6", "M5 9h14v8H5z", "M7 14h10v7H7z"],
    wand: ["M4 20L16 8", "M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z", "M19 11l.6 1.4L21 13l-1.4.6L19 15l-.6-1.4L17 13l1.4-.6z"],
  };
  function icon(name, size = 16) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ICONS[name] || []) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  /* ---------- Numbers & ids ---------- */
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  /** Finite number within [lo, hi], else the fallback. Rejects NaN/Infinity/strings. */
  function num(v, lo, hi, fallback) {
    return typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  }
  function str(v, maxLen, fallback = "") {
    if (typeof v !== "string") return fallback;
    // Drop control characters except tab/newline; cap length.
    return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, maxLen);
  }
  function oneOf(v, allowed, fallback) { return allowed.includes(v) ? v : fallback; }
  const COLOR_RE = /^#[0-9a-f]{6}$/i;
  function color(v, fallback) { return typeof v === "string" && COLOR_RE.test(v) ? v.toLowerCase() : fallback; }
  function uid() {
    const b = new Uint8Array(8);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  const ID_RE = /^[0-9a-f]{16}$/;
  function isId(v) { return typeof v === "string" && ID_RE.test(v); }

  function debounce(fn, ms) {
    let t = 0;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }
  function formatBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(0) + " KB";
    if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
    return (n / 1073741824).toFixed(2) + " GB";
  }
  function formatTime(sec) {
    const s = Math.max(0, Math.round(sec));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  /** Safe file name: letters, digits, space, dash, underscore, dot. Never a path. */
  function safeFileName(name, fallback) {
    const s = String(name || "").replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/^[.\s]+/, "").trim().slice(0, 80);
    const base = s || fallback;
    return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? "_" + base : base;
  }

  /* ---------- Toasts ---------- */
  function toast(message, kind = "info", ms = 3200) {
    let host = document.getElementById("toasts");
    if (!host) { host = h("div", { id: "toasts", role: "status", "aria-live": "polite" }); document.body.appendChild(host); }
    const t = h("div", { class: ["toast", kind] }, message);
    host.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 300); }, ms);
  }

  /* ---------- Modal dialog ---------- */
  /** Shows a modal. buttons: [{label, value, kind}] → resolves with the value (or null on Esc). */
  function modal(title, body, buttons, opts = {}) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const close = (v) => {
        document.removeEventListener("keydown", onKey, true);
        backdrop.remove();
        if (prevFocus && prevFocus.focus) prevFocus.focus();
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key === "Escape") { e.stopPropagation(); close(null); }
      };
      const btns = (buttons || [{ label: "OK", value: true, kind: "primary" }]).map((b) =>
        h("button", { class: b.kind || "", disabled: b.disabled, on: { click: () => (b.check && !b.check() ? null : close(b.value)) } }, b.label));
      const box = h("div", { class: ["modal", opts.wide ? "wide" : ""], role: "dialog", "aria-modal": "true", "aria-label": title },
        h("div", { class: "modal-head" }, opts.icon ? icon(opts.icon, 18) : null, h("h2", { text: title })),
        h("div", { class: "modal-body" }, body),
        h("div", { class: "modal-foot" }, btns));
      const backdrop = h("div", { class: "backdrop", on: { mousedown: (e) => { if (e.target === backdrop && !opts.sticky) close(null); } } }, box);
      document.body.appendChild(backdrop);
      document.addEventListener("keydown", onKey, true);
      const first = box.querySelector("input, select, textarea") || btns[btns.length - 1];
      if (first) first.focus();
      if (opts.onOpen) opts.onOpen(box, btns, close);
    });
  }
  function confirmDialog(title, message, okLabel = "OK", kind = "primary") {
    return modal(title, h("p", { text: message }), [
      { label: "Cancel", value: false },
      { label: okLabel, value: true, kind },
    ]);
  }

  /* ---------- Saving files (browser, desktop shell, iPhone/iPad) ---------- */
  function tauri() {
    const t = window.__TAURI__;
    return t && t.dialog && t.fs ? t : null;
  }
  /**
   * Save a Blob. Desktop shell: native Save dialog, written only to the path the person picks.
   * iPhone/iPad: share sheet when available. Browser: normal download.
   * Returns the chosen path in the desktop shell, true elsewhere, false if cancelled.
   */
  async function saveBlob(blob, fileName, filterName, ext) {
    const name = safeFileName(fileName, "album") + (ext ? "." + ext : "");
    const t = tauri();
    if (t) {
      const path = await t.dialog.save({ defaultPath: name, filters: ext ? [{ name: filterName || ext.toUpperCase(), extensions: [ext] }] : [] });
      if (!path) return false;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await t.fs.writeFile(path, bytes);
      return path;
    }
    const isTouch = isIOS();
    if (isTouch && navigator.canShare) {
      const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e && e.name === "AbortError") return false; }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  /**
   * Write again to a file the person chose in a Save or Open dialog during this session
   * (the dialog is what allows it; the shell refuses any other path).
   */
  async function writeChosenFile(path, blob) {
    const t = tauri();
    if (!t || typeof path !== "string" || !path) throw new Error("No file to save to.");
    await t.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  }
  /** The path a file came from, when it was picked in the desktop Open dialog. */
  const pickedPaths = new WeakMap();
  const pickedPath = (file) => pickedPaths.get(file) || "";
  const fileNameOf = (path) => str(String(path || "").split(/[\\/]/).pop() || "", 255);

  const MIME_BY_EXT = Object.assign(Object.create(null), {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", avif: "image/avif",
    mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac", opus: "audio/ogg",
    flalbum: "application/zip", zip: "application/zip",
  });
  const MAX_PICKED = 512 * 1024 * 1024; // photos and music
  /** Album files may be as large as the ones the app itself saves and backs up. */
  const maxPicked = (ext) => (ext === "flalbum" || ext === "zip" ? FL.zip.MAX_TOTAL : MAX_PICKED);
  const READ_CHUNK = 16 * 1024 * 1024;
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  /** Read a picked file's bytes as Blob parts, in pieces when it is large. */
  async function readParts(t, path, size) {
    if (size <= READ_CHUNK || !t.fs.open) return [await t.fs.readFile(path)];
    const parts = [];
    const file = await t.fs.open(path, { read: true });
    try {
      let got = 0;
      while (got < size) {
        const buf = new Uint8Array(Math.min(READ_CHUNK, size - got));
        const n = await file.read(buf);
        if (!n) throw new Error("The file ended early.");
        parts.push(new Blob([n === buf.length ? buf : buf.subarray(0, n)]));
        got += n;
      }
    } finally { await file.close(); }
    return parts;
  }
  /** Turn paths the person picked in the native Open dialog into File objects. */
  async function readPicked(t, paths, onSkip) {
    const files = [];
    for (const p of paths) {
      if (typeof p !== "string" || !p) continue;
      const name = str(p.split(/[\\/]/).pop() || "file", 255) || "file";
      const ext = (name.match(/\.([a-z0-9]{1,8})$/i) || ["", ""])[1].toLowerCase();
      try {
        const info = await t.fs.stat(p);
        if (!info || !info.isFile || info.isSymlink) { onSkip(name); continue; }
        if (info.size > maxPicked(ext)) { onSkip(name + " (too large)"); continue; }
        const file = new File(await readParts(t, p, info.size), name, { type: MIME_BY_EXT[ext] || "" });
        pickedPaths.set(file, p);
        files.push(file);
      } catch (e) {
        onSkip(name);
      }
    }
    return files;
  }

  /**
   * Ask for files. Desktop shells use the native Open dialog (reliable multi-select; only
   * the picked files become readable). Browsers and iPhone/iPad use a normal file input.
   */
  async function pickFiles(accept, multiple) {
    const t = tauri();
    if (t && t.dialog.open && t.fs.readFile && t.fs.stat && !isIOS()) {
      const exts = accept.split(",").map((s) => s.trim()).filter((s) => /^\.[a-z0-9]{1,8}$/i.test(s)).map((s) => s.slice(1));
      const picked = await t.dialog.open({ multiple: Boolean(multiple), directory: false, filters: exts.length ? [{ name: "Supported files", extensions: exts }] : [] });
      if (!picked) return [];
      const skipped = [];
      const files = await readPicked(t, Array.isArray(picked) ? picked : [picked], (n) => skipped.push(n));
      if (skipped.length) toast("Could not open: " + skipped.slice(0, 4).join(", ") + (skipped.length > 4 ? " and " + (skipped.length - 4) + " more" : ""), "error", 6000);
      return files;
    }
    return pickWithInput(accept, multiple);
  }
  /* ---------- Drops from Finder, Explorer, Files and Frameloft ----------
   * Only real files are accepted. Frameloft hands photos over as a normal file drag
   * (the same as dragging them from Finder), so no Frameloft data or paths are read here.
   */
  // Frameloft's in-window drag types (older versions used the Lumio name).
  const FRAMELOFT_DRAG = ["application/x-frameloft-photos", "application/x-lumio-photos"];
  const isFrameloftDrag = (types) => FRAMELOFT_DRAG.some((t) => types.includes(t));
  function isExternalDrag(types) {
    return types.includes("Files") || isFrameloftDrag(types) || types.includes("text/uri-list");
  }
  function droppedFiles(e) {
    const dt = e.dataTransfer;
    const files = Array.from((dt && dt.files) || []);
    if (files.length) return files;
    const types = Array.from((dt && dt.types) || []);
    if (isFrameloftDrag(types)) toast("This version of Frameloft doesn't hand over photo files yet. Update Frameloft, or drag the photos in from Finder for now.", "error", 7000);
    else toast("Only photo files can be dropped here (JPEG, PNG, WebP, HEIC).", "error", 5000);
    return [];
  }

  function pickWithInput(accept, multiple) {
    return new Promise((resolve) => {
      const input = h("input", { type: "file", accept, multiple: multiple || undefined, class: "hidden-input" });
      input.addEventListener("change", () => { resolve(Array.from(input.files || [])); input.remove(); });
      input.addEventListener("cancel", () => { resolve([]); input.remove(); });
      document.body.appendChild(input);
      input.click();
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), type, quality);
    });
  }
  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  Object.assign(FL, {
    h, append, clear, icon, clamp, num, str, oneOf, color, uid, isId, debounce,
    formatBytes, formatTime, safeFileName, toast, modal, confirmDialog,
    saveBlob, writeChosenFile, isIOS, pickedPath, fileNameOf, pickFiles, isExternalDrag, droppedFiles, canvasToBlob, blobToDataURL, tauri,
  });
})(window.FL);
