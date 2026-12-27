/* App shell: state, undo/redo, auto-save, toolbar, album library (start screen). */
"use strict";
(function (FL) {
  const { h, icon, clear, toast, modal } = FL;
  const M = FL.model;

  const app = {
    album: null,
    history: new M.History(),
    sel: { page: 0, kind: null, index: -1 }, // kind: "slot" | "text" | null
    tab: "page",
    saved: true,
    _merge: null,
    _mergeAt: 0,
    dirtyPages: new Set(),
  };
  FL.app = app;

  /* ---------- Changes, undo, auto-save ---------- */
  /**
   * Every edit goes through change(). opts.merge groups rapid edits (slider drags)
   * into one undo step. opts.pages: page ids whose thumbnails need redrawing ("all").
   */
  app.change = function (fn, opts = {}) {
    const now = performance.now();
    if (!(opts.merge && app._merge === opts.merge && now - app._mergeAt < 900)) app.history.push(JSON.stringify(app.album));
    app._merge = opts.merge || null;
    app._mergeAt = now;
    fn(app.album);
    markDirty(opts.pages);
    afterChange(opts);
  };
  function markDirty(pages) {
    if (pages === "all" || !pages || (app.album.pages[0] && pages.includes(app.album.pages[0].id))) coverDirty = true;
    if (pages === "all" || !pages) app.album.pages.forEach((p) => app.dirtyPages.add(p.id));
    else pages.forEach((id) => app.dirtyPages.add(id));
  }
  function afterChange(opts = {}) {
    app.saved = false;
    status();
    scheduleSave();
    FL.editor.render();
    FL.sidebar.refresh();
    if (opts.inspector !== false) FL.inspector.refresh(opts.keepFocus);
    if (opts.filmstrip) FL.filmstrip.refresh();
    updateToolbar();
  }
  function restore(json) {
    app.album = M.sanitizeAlbum(JSON.parse(json));
    app._merge = null;
    clampSelection();
    markDirty("all");
    afterChange({ filmstrip: true });
  }
  app.undo = function () {
    const prev = app.history.undo(JSON.stringify(app.album));
    if (prev) restore(prev); else toast("Nothing to undo");
  };
  app.redo = function () {
    const next = app.history.redo(JSON.stringify(app.album));
    if (next) restore(next); else toast("Nothing to redo");
  };
  function clampSelection() {
    const n = app.album.pages.length;
    app.sel.page = Math.min(Math.max(0, app.sel.page), n - 1);
    const page = app.album.pages[app.sel.page];
    if (app.sel.kind === "slot" && !(page && page.slots[app.sel.index])) app.sel.kind = null;
    if (app.sel.kind === "text" && !(page && page.texts[app.sel.index])) app.sel.kind = null;
  }
  app.select = function (pageIndex, kind, index) {
    app.sel = { page: pageIndex, kind: kind || null, index: kind ? index : -1 };
    if (kind === "slot") app.tab = "photo";
    else if (kind === "text") app.tab = "text";
    else if (app.tab === "photo" || app.tab === "text") app.tab = "page";
    FL.editor.render();
    FL.sidebar.refresh();
    FL.inspector.refresh();
  };
  app.currentPage = () => app.album.pages[app.sel.page];
  app.selectedSlot = function () {
    const p = app.currentPage();
    return app.sel.kind === "slot" && p ? p.slots[app.sel.index] : null;
  };
  app.selectedText = function () {
    const p = app.currentPage();
    return app.sel.kind === "text" && p ? p.texts[app.sel.index] : null;
  };
  app.photo = (id) => app.album.photos.find((p) => p.id === id);
  app.usage = function () {
    const u = new Map();
    for (const pg of app.album.pages) for (const s of pg.slots) if (s.photoId) u.set(s.photoId, (u.get(s.photoId) || 0) + 1);
    return u;
  };

  let saveTimer = 0;
  let coverDirty = true;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }
  async function saveNow() {
    clearTimeout(saveTimer);
    if (!app.album) return;
    try {
      let cover = null;
      if (coverDirty) {
        const c = await FL.render.renderPage(app.album, app.album.pages[0], 320, {});
        cover = await FL.canvasToBlob(c, "image/jpeg", 0.8);
        coverDirty = false;
      }
      await FL.store.saveAlbum(app.album, cover);
      app.saved = true;
      status();
    } catch (e) {
      app.saved = false;
      status("Could not save: " + (e && e.message ? e.message : "storage error"));
    }
  }
  app.saveNow = saveNow;
  app.coverChanged = () => { coverDirty = true; };

  /* ---------- Toolbar & status bar ---------- */
  let titleInput, undoBtn, redoBtn, statusEl;
  function buildToolbar() {
    const bar = document.getElementById("toolbar");
    clear(bar);
    titleInput = h("input", { type: "text", class: "title-input", maxlength: "120", spellcheck: "false", "aria-label": "Album title", on: {
      change: () => app.change((a) => { a.title = FL.str(titleInput.value, 120).trim() || "Untitled album"; }, { pages: [] }),
      keydown: (e) => { if (e.key === "Enter") titleInput.blur(); },
    } });
    undoBtn = h("button", { class: "ghost icon", title: "Undo (⌘Z / Ctrl+Z)", "aria-label": "Undo", on: { click: app.undo } }, icon("undo"));
    redoBtn = h("button", { class: "ghost icon", title: "Redo (⇧⌘Z / Ctrl+Y)", "aria-label": "Redo", on: { click: app.redo } }, icon("redo"));
    bar.append(
      h("button", { class: "plate", title: "All projects", on: { click: () => showLibrary() } },
        h("span", { class: "plate-mark" }, icon("book", 15)),
        h("span", { class: "plate-text" }, h("b", { text: "Frameloft" }), h("small", { text: "Digital Albums" }))),
      h("div", { class: "title" }, titleInput),
      h("div", { class: "seg" }, undoBtn, redoBtn),
      h("div", { class: "right" },
        h("button", { title: "See all projects and albums (⇧⌘L / Ctrl+Shift+L)", on: { click: () => showLibrary() } }, icon("folder"), "All projects"),
        h("button", { title: "Add photos to this album", on: { click: () => FL.filmstrip.importPhotos() } }, icon("import"), "Add photos"),
        h("button", { title: "Fill empty frames and add pages for unused photos", on: { click: () => FL.filmstrip.autoFill() } }, icon("wand"), "Auto-layout"),
        h("button", { title: "Play the album full screen (P)", on: { click: () => present() } }, icon("play"), "Present"),
        h("button", { class: "primary", title: "Export as video, interactive album, website embed, print…", on: { click: () => FL.exporter.open() } }, icon("export"), "Export"),
        h("button", { class: "ghost icon", title: "Light or dark theme", "aria-label": "Switch theme", on: { click: toggleTheme } }, icon(document.documentElement.dataset.theme === "light" ? "moon" : "sun"))));
    updateToolbar();
  }
  function updateToolbar() {
    if (!app.album || !titleInput) return;
    if (document.activeElement !== titleInput) titleInput.value = app.album.title;
    undoBtn.disabled = !app.history.past.length;
    redoBtn.disabled = !app.history.future.length;
    document.title = app.album.title + " — Frameloft Digital Albums";
  }
  function status(msg) {
    statusEl = statusEl || document.getElementById("statusbar");
    if (!app.album) return;
    const a = app.album;
    const used = app.usage().size;
    clear(statusEl).append(
      h("span", { text: a.pages.length + (a.pages.length === 1 ? " page" : " pages") }),
      h("span", { text: a.photos.length + " photos (" + used + " placed)" }),
      h("span", { text: M.ASPECTS[a.aspect].label + " · " + (a.display === "spread" ? "Book spreads" : "Single pages") }),
      h("span", { class: "grow" }),
      h("span", { class: msg ? "err" : "faint", text: msg || (app.saved ? "All changes saved on this device" : "Saving…") }));
  }
  app.status = status;

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("fl-theme", next); } catch (_) { /* private mode */ }
    buildToolbar();
  }

  /* ---------- Present (full-window player) ---------- */
  let player = null;
  async function present(fromStart) {
    if (!app.album || player) return;
    await saveNow();
    const a = app.album;
    const host = h("div", { class: "present" });
    document.body.appendChild(host);
    const rt = FL.rt;
    const V = rt.views(a.pages.length, a.display);
    const startView = fromStart ? 0 : Math.max(0, V.findIndex((v) => v.includes(app.sel.page)));
    let musicUrl = "";
    if (a.music.mode === "embed" && a.music.trackId) {
      const b = await FL.store.getBlob(a.id, "music", a.music.trackId);
      if (b instanceof Blob) musicUrl = URL.createObjectURL(b);
    }
    const long = Math.round(Math.max(window.innerWidth, window.innerHeight) * Math.min(2, window.devicePixelRatio || 1) / (a.display === "spread" ? 1.6 : 1));
    // In the desktop app, Present fills the screen using the native window.
    const win = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow ? window.__TAURI__.window.getCurrentWindow() : null;
    if (win) win.setFullscreen(true).catch(() => {});
    const close = () => {
      if (!player) return;
      player.destroy();
      player = null;
      host.remove();
      if (musicUrl) URL.revokeObjectURL(musicUrl);
      if (document.fullscreenElement) document.exitFullscreen();
      if (win) win.setFullscreen(false).catch(() => {});
    };
    player = rt.createPlayer(host, {
      count: a.pages.length,
      getPage: (i) => FL.render.renderPage(a, a.pages[i], long, {}),
      aspect: M.aspectRatio(a),
      display: a.display,
      colors: { stage: a.stage, paper: a.paper },
      transitionFor: (vi) => { const pi = V[vi].find((x) => x !== null); return M.pageTransition(a, a.pages[pi]); },
      pageSeconds: a.pageSeconds,
      transitionSeconds: a.transitionSeconds,
      autoplay: true,
      loop: a.music.mode !== "none",
      music: musicUrl ? { url: musicUrl, volume: a.music.volume, fadeIn: a.music.fadeIn, fadeOut: a.music.fadeOut, loop: a.music.loop } : null,
      external: a.music.mode === "external",
      title: a.title,
      labels: a.pages.map(FL.render.pageText),
      onClose: close,
    });
    if (startView > 0) player.goTo(startView);
  }
  app.present = present;

  /* ---------- All projects (start screen): see library.js ---------- */
  const showLibrary = (v) => FL.library.show(v);
  app.showLibrary = showLibrary;

  async function openAlbum(id) {
    let album;
    try { album = await FL.store.loadAlbum(id); } catch (e) { toast("Could not open that album.", "error"); return false; }
    FL.photos.resetCaches();
    app.album = album;
    app.history = new M.History();
    app.sel = { page: 0, kind: null, index: -1 };
    app.tab = "album";
    app.saved = true;
    coverDirty = true;
    markDirty("all");
    document.getElementById("library").hidden = true;
    document.getElementById("workspace").hidden = false;
    try { localStorage.setItem("fl-last", id); } catch (_) { /* private mode */ }
    FL.library.noteOpened(id);
    buildToolbar();
    FL.editor.mount();
    FL.sidebar.mount();
    FL.filmstrip.mount();
    FL.inspector.refresh();
    status();
    FL.store.persist();
    if (FL.menu) FL.menu.refresh();
    if (FL.backup) FL.backup.run(); // e.g. the album that was open before
    return true;
  }
  app.openAlbum = openAlbum;

  /* ---------- Commands (File menu, toolbar and keyboard all come here) ---------- */
  const COMMANDS = {
    "new-album": () => FL.library.newAlbum(),
    "new-project": () => FL.library.newProject(),
    open: () => FL.library.openFile(),
    library: () => showLibrary(),
    save: () => app.album && FL.exporter.saveProject(),
    "save-as": () => app.album && FL.exporter.saveProject({ as: true }),
    export: () => app.album && FL.exporter.open(),
    "backup-now": () => FL.backup.run({ manual: true }),
    "backup-settings": () => FL.backup.settings(),
    "clear-recent": () => { FL.library.clearRecent(); if (FL.menu) FL.menu.refresh(); },
  };
  let lastCommand = "", lastCommandAt = 0;
  /** Run a command. A key press can reach both the page and the native menu: run it once. */
  app.command = function (name, arg) {
    const now = performance.now();
    if (name === lastCommand && now - lastCommandAt < 400) return;
    lastCommand = name;
    lastCommandAt = now;
    if (player || document.querySelector(".backdrop")) return; // finish the open dialog or Present first
    if (name === "recent" && FL.isId(arg)) { openAlbum(arg).then((ok) => { if (!ok) showLibrary(); }); return; }
    if (Object.prototype.hasOwnProperty.call(COMMANDS, name)) COMMANDS[name]();
  };

  /* ---------- Keyboard ---------- */
  function typing(e) {
    const t = e.target;
    return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
  }
  document.addEventListener("keydown", (e) => {
    if (!app.album || player || document.querySelector(".backdrop")) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z" && !typing(e)) { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); return; }
    if (mod && e.key.toLowerCase() === "y" && !typing(e)) { e.preventDefault(); app.redo(); return; }
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); app.command(e.shiftKey ? "save-as" : "save"); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === "l") { e.preventDefault(); app.command("library"); return; }
    if (typing(e)) return;
    if (e.key === "ArrowRight") { FL.editor.step(1); e.preventDefault(); }
    else if (e.key === "ArrowLeft") { FL.editor.step(-1); e.preventDefault(); }
    else if (e.key === "p" || e.key === "P") present();
    else if ((e.key === "Backspace" || e.key === "Delete") && app.sel.kind === "slot") {
      const s = app.selectedSlot();
      if (s && s.photoId) app.change(() => { s.photoId = ""; s.zoom = 1; s.ox = 0; s.oy = 0; }, { pages: [app.currentPage().id], filmstrip: true });
    } else if (e.key === "Escape" && app.sel.kind) app.select(app.sel.page, null);
  });
  window.addEventListener("beforeunload", () => { if (app.album && !app.saved) saveNow(); });

  /* ---------- Start ---------- */
  function start() {
    try { const t = localStorage.getItem("fl-theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (_) { /* ignore */ }
    FL.rt = FLRuntime(); // eslint-disable-line no-undef
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(FL.rt.CSS);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch (_) { /* player.css fallback is linked in index.html */ }
    let last = null;
    try { last = localStorage.getItem("fl-last"); } catch (_) { /* ignore */ }
    if (FL.menu) FL.menu.install();
    if (FL.backup) FL.backup.start();
    FL.store.cleanUpImports().catch(() => null); // tried again at the next start
    if (last && FL.isId(last)) openAlbum(last).then((ok) => { if (!ok) showLibrary(); }); else showLibrary();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})(window.FL);
