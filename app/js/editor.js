/* Page editor (centre of the window): shows the current page or spread, and lets
 * the person select frames and text, drop photos, pan and zoom inside a frame.
 */
"use strict";
(function (FL) {
  const { h, icon, clear } = FL;
  const M = FL.model;
  const app = () => FL.app;

  let stage, spreadEl, navLabel, boxes = [];
  let renderToken = 0;
  let renderQueued = false;

  function views() { const a = app().album; return FL.rt.views(a.pages.length, a.display); }
  function currentViewIndex() {
    const V = views();
    const i = V.findIndex((v) => v.includes(app().sel.page));
    return i < 0 ? 0 : i;
  }

  function mount() {
    const host = document.getElementById("editor");
    clear(host);
    stage = h("div", { class: "stage", on: { dragover: onStageDragOver, drop: onStageDrop } });
    spreadEl = h("div", { class: "spread" });
    stage.append(spreadEl);
    navLabel = h("span", { class: "nav-label" });
    host.append(stage,
      h("div", { class: "editor-nav" },
        h("button", { class: "ghost icon", title: "Previous (←)", "aria-label": "Previous page", on: { click: () => step(-1) } }, icon("left")),
        navLabel,
        h("button", { class: "ghost icon", title: "Next (→)", "aria-label": "Next page", on: { click: () => step(1) } }, icon("right"))));
    new ResizeObserver(() => render()).observe(stage);
    render();
  }

  function step(d) {
    const V = views();
    const vi = Math.min(V.length - 1, Math.max(0, currentViewIndex() + d));
    const v = V[vi];
    const target = v.find((x) => x !== null);
    if (target !== undefined) app().select(target, null);
  }

  /** Re-draw the visible page(s). Calls are coalesced into one frame. */
  function render() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; draw(); });
  }

  async function draw() {
    const a = app().album;
    if (!a || !stage) return;
    const token = ++renderToken;
    const V = views();
    const vi = currentViewIndex();
    const view = V[vi] || [0];
    const ar = M.aspectRatio(a);
    const cols = a.display === "spread" ? 2 : 1;
    const availW = stage.clientWidth - 48, availH = stage.clientHeight - 48;
    let pw = availW / cols, ph = pw / ar;
    if (ph > availH) { ph = availH; pw = ph * ar; }
    pw = Math.max(40, Math.floor(pw)); ph = Math.max(30, Math.floor(ph));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    // Reuse boxes when the shape is unchanged, so canvases don't flash.
    if (boxes.length !== view.length || spreadEl.dataset.key !== view.join(",") + "|" + pw + "x" + ph) {
      clear(spreadEl);
      boxes = view.map((pi, k) => {
        const box = h("div", { class: ["pagebox", pi === null ? "ghost" : "", cols === 2 ? (k === 0 ? "left" : "right") : ""] });
        box.style.width = pw + "px";
        box.style.height = ph + "px";
        const canvas = h("canvas", {});
        const overlay = h("div", { class: "overlay" });
        box.append(canvas, overlay);
        spreadEl.append(box);
        const b = { pi, box, canvas, overlay, geo: null };
        if (pi !== null) wire(b);
        else box.append(h("div", { class: "ghost-label", text: k === 0 ? "Inside cover" : "End" }));
        return b;
      });
      spreadEl.dataset.key = view.join(",") + "|" + pw + "x" + ph;
    }
    const pages = view.filter((x) => x !== null).map((x) => x + 1);
    navLabel.textContent = (pages.length > 1 ? "Pages " + pages.join("–") : "Page " + pages[0]) + " of " + a.pages.length;

    await Promise.all(boxes.map(async (b) => {
      if (b.pi === null) return;
      const page = a.pages[b.pi];
      if (!page) return;
      const off = FL.photos.makeCanvas(pw * dpr, ph * dpr);
      const geo = await FL.render.drawPage(off, a, page, { editing: true });
      if (token !== renderToken) return;
      b.canvas.width = off.width;
      b.canvas.height = off.height;
      b.canvas.getContext("2d").drawImage(off, 0, 0);
      b.geo = geo;
      b.scale = 1 / dpr;
      b.box.classList.toggle("current", b.pi === app().sel.page);
      drawOverlay(b);
    }));
  }

  function rectCss(b, r) { return { x: r.x * b.scale, y: r.y * b.scale, w: r.w * b.scale, h: r.h * b.scale }; }
  function place(el, r) {
    el.style.left = r.x + "px"; el.style.top = r.y + "px";
    el.style.width = r.w + "px"; el.style.height = r.h + "px";
  }
  function drawOverlay(b) {
    clear(b.overlay);
    if (!b.geo) return;
    const s = app().sel;
    const page = app().album.pages[b.pi];
    b.geo.photos.forEach((r, i) => {
      const el = h("div", { class: ["hit", "slot", s.page === b.pi && s.kind === "slot" && s.index === i ? "selected" : ""], "data-i": String(i) });
      place(el, rectCss(b, r));
      if (page.slots[i] && page.slots[i].photoId && s.page === b.pi && s.kind === "slot" && s.index === i) el.title = "Drag to move the photo in its frame. Scroll or pinch to zoom.";
      b.overlay.append(el);
    });
    b.geo.texts.forEach((r, i) => {
      const el = h("div", { class: ["hit", "text", s.page === b.pi && s.kind === "text" && s.index === i ? "selected" : ""], "data-i": String(i), title: "Double-click to edit text" });
      place(el, rectCss(b, r));
      b.overlay.append(el);
    });
  }

  /** Which frame/text is under a point (css px inside the page box)? Text wins over photos. */
  function hit(b, x, y) {
    if (!b.geo) return null;
    const inside = (r) => { const c = rectCss(b, r); return x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h; };
    for (let i = 0; i < b.geo.texts.length; i++) if (inside(b.geo.texts[i])) return { kind: "text", index: i };
    for (let i = 0; i < b.geo.photos.length; i++) if (inside(b.geo.photos[i])) return { kind: "slot", index: i };
    return null;
  }
  function local(b, e) {
    const r = b.box.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function wire(b) {
    let drag = null;
    b.box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const p = local(b, e);
      const t = hit(b, p.x, p.y);
      const s = app().sel;
      const page = app().album.pages[b.pi];
      const already = t && s.page === b.pi && s.kind === t.kind && s.index === t.index;
      if (t && t.kind === "slot" && page.slots[t.index].photoId) {
        drag = { x: e.clientX, y: e.clientY, slot: page.slots[t.index], r: b.geo.photos[t.index], moved: false, start: { ox: page.slots[t.index].ox, oy: page.slots[t.index].oy } };
        b.box.setPointerCapture(e.pointerId);
      }
      if (!already) app().select(b.pi, t ? t.kind : null, t ? t.index : -1);
    });
    b.box.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      const photo = app().photo(drag.slot.photoId);
      if (!photo) return;
      const rot = photo.edits.rotate === 90 || photo.edits.rotate === 270;
      const img = { width: rot ? photo.h : photo.w, height: rot ? photo.w : photo.h };
      const d = FL.render.photoDrawRect(img, drag.r, drag.slot);
      const spanX = Math.abs(d.w - drag.r.w) / 2 * b.scale, spanY = Math.abs(d.h - drag.r.h) / 2 * b.scale;
      const slot = drag.slot;
      const start = drag.start;
      app().change(() => {
        slot.ox = spanX > 0.5 ? FL.clamp(start.ox + dx / spanX, -1, 1) : 0;
        slot.oy = spanY > 0.5 ? FL.clamp(start.oy + dy / spanY, -1, 1) : 0;
      }, { merge: "pan", pages: [app().album.pages[b.pi].id], inspector: false });
    });
    const end = () => { if (drag && drag.moved) FL.inspector.refresh(); drag = null; };
    b.box.addEventListener("pointerup", end);
    b.box.addEventListener("pointercancel", end);
    b.box.addEventListener("dblclick", (e) => {
      const p = local(b, e);
      const t = hit(b, p.x, p.y);
      if (t && t.kind === "text") { app().select(b.pi, "text", t.index); FL.inspector.focusText(); }
      else if (t && t.kind === "slot" && !app().album.pages[b.pi].slots[t.index].photoId) FL.filmstrip.importPhotos(b.pi, t.index);
    });
    b.box.addEventListener("wheel", (e) => {
      const p = local(b, e);
      const t = hit(b, p.x, p.y);
      const s = app().sel;
      if (!t || t.kind !== "slot" || s.page !== b.pi || s.kind !== "slot" || s.index !== t.index) return;
      const slot = app().album.pages[b.pi].slots[t.index];
      if (!slot.photoId) return;
      e.preventDefault();
      app().change(() => { slot.zoom = FL.clamp(slot.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), 1, 5); }, { merge: "zoom", pages: [app().album.pages[b.pi].id], keepFocus: true });
    }, { passive: false });
    b.box.addEventListener("dragover", (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const p = local(b, e);
      const t = hit(b, p.x, p.y);
      b.overlay.querySelectorAll(".slot").forEach((el) => el.classList.toggle("drop", Boolean(t && t.kind === "slot" && el.dataset.i === String(t.index))));
    });
    b.box.addEventListener("dragleave", () => b.overlay.querySelectorAll(".drop").forEach((el) => el.classList.remove("drop")));
    b.box.addEventListener("drop", async (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const p = local(b, e);
      const t = hit(b, p.x, p.y);
      const photoId = e.dataTransfer.getData("application/x-fl-photo");
      const slotIndex = t && t.kind === "slot" ? t.index : firstEmpty(b.pi);
      if (photoId && FL.isId(photoId) && app().photo(photoId)) {
        if (slotIndex >= 0) placePhoto(b.pi, slotIndex, photoId);
        else FL.toast("This page has no empty frame. Drop onto a frame to replace its photo, or pick a layout with more frames.");
      } else {
        const files = FL.droppedFiles(e);
        if (!files.length) return;
        const added = await FL.filmstrip.addFiles(files);
        if (added.length && slotIndex >= 0) fillFrom(b.pi, slotIndex, added.map((x) => x.id));
      }
    });
  }
  function accepts(e) {
    const types = Array.from(e.dataTransfer ? e.dataTransfer.types : []);
    return types.includes("application/x-fl-photo") || FL.isExternalDrag(types);
  }
  function firstEmpty(pi) {
    const page = app().album.pages[pi];
    return page ? page.slots.findIndex((s) => !s.photoId) : -1;
  }
  /** Put photos into the frame dropped on, then into the page's other empty frames. */
  function fillFrom(pi, slotIndex, ids) {
    const page = app().album.pages[pi];
    if (!page || !ids.length) return;
    const order = [slotIndex].concat(page.slots.map((s, i) => i).filter((i) => i !== slotIndex && !page.slots[i].photoId));
    app().change(() => {
      order.forEach((i, k) => { if (k < ids.length) { const s = page.slots[i]; s.photoId = ids[k]; s.zoom = 1; s.ox = 0; s.oy = 0; } });
    }, { pages: [page.id], filmstrip: true });
    app().select(pi, "slot", slotIndex);
  }
  function placePhoto(pi, slotIndex, photoId) {
    const page = app().album.pages[pi];
    app().change(() => {
      const s = page.slots[slotIndex];
      s.photoId = photoId; s.zoom = 1; s.ox = 0; s.oy = 0;
    }, { pages: [page.id], filmstrip: true });
    app().select(pi, "slot", slotIndex);
  }
  function onStageDragOver(e) { if (accepts(e)) e.preventDefault(); }
  async function onStageDrop(e) {
    if (!accepts(e)) return;
    e.preventDefault();
    const files = FL.droppedFiles(e);
    if (files.length) await FL.filmstrip.addFiles(files);
  }

  FL.editor = { mount, render, step, placePhoto, firstEmpty, currentViewIndex };
})(window.FL);
