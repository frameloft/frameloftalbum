/* Left sidebar: page navigator (like Lightroom's page panel) and the photo
 * filmstrip along the bottom.
 */
"use strict";
(function (FL) {
  const { h, icon, clear, toast } = FL;
  const M = FL.model;
  const app = () => FL.app;

  /* ======================= Pages ======================= */
  const thumbs = new Map(); // page id → canvas
  let listEl, rendering = false;

  function mount() {
    const host = document.getElementById("sidebar");
    clear(host);
    thumbs.clear();
    listEl = h("div", { class: "pages" });
    host.append(
      h("div", { class: "section-title" }, h("span", { text: "Pages" }),
        h("span", { class: "row-btns" },
          h("button", { class: "ghost icon", title: "Add a page after this one", "aria-label": "Add page", on: { click: (e) => addPageMenu(e.currentTarget) } }, icon("plus", 15)))),
      listEl);
    refresh();
  }

  function refresh() {
    if (!listEl || !app().album) return;
    const a = app().album;
    const V = FL.rt.views(a.pages.length, a.display);
    clear(listEl);
    V.forEach((view) => {
      const row = h("div", { class: ["view-row", a.display === "spread" ? "spread" : ""] });
      view.forEach((pi, k) => {
        if (pi === null) { row.append(h("div", { class: "pthumb empty" })); return; }
        const page = a.pages[pi];
        let c = thumbs.get(page.id);
        if (!c) { c = h("canvas", { width: "10", height: "10" }); thumbs.set(page.id, c); app().dirtyPages.add(page.id); }
        const cell = h("div", {
          class: ["pthumb", pi === app().sel.page ? "current" : ""], draggable: "true", tabindex: "0", role: "button",
          "aria-label": "Page " + (pi + 1), title: "Page " + (pi + 1) + " · " + (M.LAYOUT_BY_ID[page.layout] || {}).name,
          on: {
            click: () => app().select(pi, null),
            keydown: (e) => { if (e.key === "Enter") app().select(pi, null); },
            dragstart: (e) => { e.dataTransfer.setData("application/x-fl-page", String(pi)); e.dataTransfer.effectAllowed = "move"; },
            dragover: (e) => { if (Array.from(e.dataTransfer.types).includes("application/x-fl-page")) { e.preventDefault(); cell.classList.add("drop"); } },
            dragleave: () => cell.classList.remove("drop"),
            drop: (e) => {
              cell.classList.remove("drop");
              const from = Number(e.dataTransfer.getData("application/x-fl-page"));
              if (!Number.isInteger(from)) return;
              e.preventDefault();
              movePage(from, pi);
            },
          },
        }, c, h("span", { class: "pnum", text: String(pi + 1) }));
        if (a.display === "spread") cell.classList.add(k === 0 ? "l" : "r");
        row.append(cell);
      });
      listEl.append(row);
    });
    const cur = listEl.querySelector(".pthumb.current");
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    drawThumbs();
  }

  async function drawThumbs() {
    if (rendering) return;
    rendering = true;
    try {
      const a = app().album;
      for (const page of a.pages) {
        if (!app().dirtyPages.has(page.id)) continue;
        app().dirtyPages.delete(page.id);
        const c = thumbs.get(page.id);
        if (!c) continue;
        const src = await FL.render.renderPage(a, page, 200, { editing: false, quality: 0.6 });
        if (app().album !== a) break;
        c.width = src.width; c.height = src.height;
        c.getContext("2d").drawImage(src, 0, 0);
      }
    } finally {
      rendering = false;
    }
    if (app().album && app().album.pages.some((p) => app().dirtyPages.has(p.id) && thumbs.has(p.id))) setTimeout(drawThumbs, 50);
  }

  function movePage(from, to) {
    if (from === to) return;
    app().change((a) => {
      const [p] = a.pages.splice(from, 1);
      a.pages.splice(to, 0, p);
    }, { pages: [] });
    app().select(to, null);
  }

  function layoutPicker(onPick, current) {
    const grid = h("div", { class: "layout-grid" });
    const a = app().album;
    const ar = M.aspectRatio(a);
    for (const L of M.LAYOUTS) {
      const mini = h("span", { class: "mini" });
      const W = 64, H = Math.round(64 / ar);
      mini.style.width = W + "px"; mini.style.height = Math.min(H, 80) + "px";
      const pad = L.bleed ? 0 : 5, gap = L.bleed ? 0 : 1.5;
      const inner = { w: W - pad * 2, h: Math.min(H, 80) - pad * 2 };
      for (const r of L.p) {
        const d = h("i", { class: "mp" });
        d.style.left = pad + r.x * inner.w + gap + "px"; d.style.top = pad + r.y * inner.h + gap + "px";
        d.style.width = Math.max(2, r.w * inner.w - gap * 2) + "px"; d.style.height = Math.max(2, r.h * inner.h - gap * 2) + "px";
        mini.append(d);
      }
      for (const t of L.t) {
        const area = t.overlay ? { x: 0, y: 0, w: W, h: Math.min(H, 80) } : { x: pad, y: pad, w: inner.w, h: inner.h };
        const d = h("i", { class: ["mt", t.role] });
        d.style.left = area.x + t.r.x * area.w + "px"; d.style.top = area.y + t.r.y * area.h + "px";
        d.style.width = t.r.w * area.w + "px"; d.style.height = Math.max(2, t.r.h * area.h) + "px";
        mini.append(d);
      }
      grid.append(h("button", { class: ["layout-btn", L.id === current ? "active" : ""], title: L.name, on: { click: () => onPick(L.id) } }, mini, h("small", { text: L.name })));
    }
    return grid;
  }

  async function addPageMenu() {
    let closer = null;
    const picker = layoutPicker((id) => closer && closer(id), "");
    const chosen = await FL.modal("Add a page", [h("p", { class: "muted", text: "Choose a layout for the new page. You can change it any time." }), picker],
      [{ label: "Cancel", value: null }], { wide: true, icon: "layout", onOpen: (box, btns, close) => { closer = close; } });
    if (chosen) addPage(chosen);
  }
  function addPage(layoutId, at) {
    const idx = at === undefined ? app().sel.page + 1 : at;
    if (app().album.pages.length >= M.LIMITS.pages) { toast("An album can have up to " + M.LIMITS.pages + " pages."); return; }
    const page = M.newPage(layoutId, app().album);
    app().change((a) => { a.pages.splice(idx, 0, page); }, { pages: [page.id] });
    app().select(idx, null);
  }
  async function deletePage(pi) {
    const a = app().album;
    if (a.pages.length <= 1) { toast("An album needs at least one page."); return; }
    app().change((al) => { al.pages.splice(pi, 1); }, { pages: [], filmstrip: true });
    app().select(Math.min(pi, a.pages.length - 1), null);
    toast("Page deleted. Undo with ⌘Z / Ctrl+Z.");
  }
  function duplicatePage(pi) {
    const src = app().album.pages[pi];
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = FL.uid();
    app().change((a) => { a.pages.splice(pi + 1, 0, copy); }, { pages: [copy.id], filmstrip: true });
    app().select(pi + 1, null);
  }

  FL.sidebar = { mount, refresh, layoutPicker, addPage, addPageMenu, deletePage, duplicatePage, movePage };

  /* ======================= Filmstrip ======================= */
  let stripEl, unusedOnly = false;

  function mountStrip() {
    const host = document.getElementById("filmstrip");
    clear(host);
    stripEl = h("div", { class: "strip", on: {
      dragover: (e) => { if (FL.isExternalDrag(Array.from(e.dataTransfer.types))) e.preventDefault(); },
      drop: (e) => {
        if (!FL.isExternalDrag(Array.from(e.dataTransfer.types))) return;
        e.preventDefault();
        const files = FL.droppedFiles(e);
        if (files.length) addFiles(files);
      },
    } });
    const filter = h("button", { class: "ghost", title: "Show only photos not yet placed on a page", on: { click: () => { unusedOnly = !unusedOnly; filter.classList.toggle("active", unusedOnly); refreshStrip(); } } }, "Unused only");
    host.append(
      h("div", { class: "strip-tools" },
        h("button", { title: "Add photos (JPEG, PNG, WebP, HEIC on Apple devices)", on: { click: () => importPhotos() } }, icon("plus", 15), "Add photos"),
        filter,
        h("span", { class: "faint strip-hint", text: "Drag a photo onto a frame, or select a frame and click a photo." })),
      stripEl);
    refreshStrip();
  }

  async function refreshStrip() {
    if (!stripEl || !app().album) return;
    const a = app().album;
    const usage = app().usage();
    clear(stripEl);
    const list = a.photos.filter((p) => !unusedOnly || !usage.has(p.id));
    if (!a.photos.length) {
      stripEl.append(h("button", { class: "strip-empty", on: { click: () => importPhotos() } }, icon("image", 22), h("span", { text: "Add photos to start — or drag them here from Finder, Explorer or Files." })));
      return;
    }
    if (!list.length) { stripEl.append(h("div", { class: "faint strip-none", text: "Every photo is placed. " })); return; }
    for (const p of list) {
      const img = h("img", { alt: p.name, draggable: "false" });
      const n = usage.get(p.id) || 0;
      const item = h("div", { class: ["film", n ? "used" : ""], draggable: "true", tabindex: "0", title: p.name + (n ? " — on " + n + (n === 1 ? " page" : " pages") : " — not placed yet"), on: {
        dragstart: (e) => { e.dataTransfer.setData("application/x-fl-photo", p.id); e.dataTransfer.effectAllowed = "copy"; },
        click: () => clickPhoto(p.id),
        keydown: (e) => { if (e.key === "Enter") clickPhoto(p.id); },
      } }, img,
        n ? h("span", { class: "badge", text: String(n) }) : null,
        h("button", { class: "rm", title: "Remove from album", "aria-label": "Remove " + p.name, on: { click: (e) => { e.stopPropagation(); removePhoto(p.id); } } }, icon("close", 12)));
      stripEl.append(item);
      FL.photos.thumbURL(a.id, p.id).then((u) => { if (u) img.src = u; });
    }
  }

  function clickPhoto(id) {
    const sel = app().sel;
    const page = app().currentPage();
    if (sel.kind === "slot") { FL.editor.placePhoto(sel.page, sel.index, id); return; }
    const empty = FL.editor.firstEmpty(sel.page);
    if (page && empty >= 0) { FL.editor.placePhoto(sel.page, empty, id); return; }
    toast("Select a frame on the page first, or drag the photo onto a frame.");
  }

  async function removePhoto(id) {
    const n = app().usage().get(id) || 0;
    if (n && !(await FL.confirmDialog("Remove photo?", "This photo is used on " + n + (n === 1 ? " page" : " pages") + ". It will be removed from those frames too. The original file on your disk is not touched.", "Remove", "danger"))) return;
    app().change((a) => {
      a.photos = a.photos.filter((p) => p.id !== id);
      for (const pg of a.pages) for (const s of pg.slots) if (s.photoId === id) s.photoId = "";
    }, { pages: "all", filmstrip: true });
    // The stored copy is kept until the album is deleted, so Undo can bring it back.
  }

  let importing = false;
  async function addFiles(files) {
    if (importing) { toast("Still adding the previous photos…"); return []; }
    importing = true;
    const a = app().album;
    const prog = h("div", { class: "toast info sticky" }, "Adding photos…");
    (document.getElementById("toasts") || document.body).append(prog);
    try {
      const { added, skipped } = await FL.photos.importFiles(a, files, (i, n) => { prog.textContent = "Adding photo " + i + " of " + n + "…"; });
      if (added.length) app().change((al) => { al.photos.push(...added); }, { pages: [], filmstrip: true });
      if (added.length) toast(added.length + (added.length === 1 ? " photo added." : " photos added."), "success");
      if (skipped.length) toast("Skipped: " + skipped.slice(0, 4).join(", ") + (skipped.length > 4 ? " and " + (skipped.length - 4) + " more" : ""), "error", 6000);
      return added;
    } catch (e) {
      toast("Could not add photos: " + (e && e.message ? e.message : "unknown error"), "error", 6000);
      return [];
    } finally {
      prog.remove();
      importing = false;
    }
  }
  async function importPhotos(pageIndex, slotIndex) {
    const files = await FL.pickFiles(FL.photos.ACCEPT, true);
    if (!files.length) return;
    const added = await addFiles(files);
    if (added.length && pageIndex !== undefined && slotIndex >= 0) FL.editor.placePhoto(pageIndex, slotIndex, added[0].id);
  }

  /** Fill empty frames with unused photos, then add pages for any left over. */
  function autoFill() {
    const a = app().album;
    const used = new Set(app().usage().keys());
    const queue = a.photos.filter((p) => !used.has(p.id));
    if (!queue.length) { toast(a.photos.length ? "All photos are already placed." : "Add some photos first."); return; }
    const pattern = ["one", "two-h", "story-right", "three-left", "one-caption", "four", "two-stories", "full"];
    const portrait = (p) => (p.edits.rotate % 180 ? p.w > p.h : p.h > p.w);
    let added = 0;
    app().change((al) => {
      for (const pg of al.pages) for (const s of pg.slots) if (!s.photoId && queue.length) s.photoId = queue.shift().id;
      let k = 0;
      while (queue.length && al.pages.length < M.LIMITS.pages) {
        let id = pattern[k++ % pattern.length];
        if (id === "two-h" && queue[0] && !portrait(queue[0]) && al.aspect.startsWith("portrait")) id = "two-v";
        const L = M.LAYOUT_BY_ID[id];
        if (L.p.length > queue.length) id = queue.length === 1 ? "one" : queue.length === 2 ? "two-h" : "three-left";
        const page = M.newPage(id, al);
        for (const s of page.slots) if (queue.length) s.photoId = queue.shift().id;
        al.pages.push(page);
        added++;
      }
    }, { pages: "all", filmstrip: true });
    toast("Photos placed" + (added ? " and " + added + " page" + (added === 1 ? "" : "s") + " added" : "") + ". Undo with ⌘Z / Ctrl+Z.", "success");
  }

  FL.filmstrip = { mount: mountStrip, refresh: refreshStrip, importPhotos, addFiles, autoFill };
})(window.FL);
