/* Right-hand panel: Album, Page, Photo, Text and Music settings. */
"use strict";
(function (FL) {
  const { h, icon, clear } = FL;
  const M = FL.model;
  const app = () => FL.app;

  const TABS = [["album", "Album"], ["page", "Page"], ["photo", "Photo"], ["text", "Text"], ["music", "Music"]];
  let host, body, textArea = null;

  /* ---------- Small control builders ---------- */
  function field(label, ...ctl) { return h("label", { class: "field" }, h("span", { text: label }), ...ctl); }
  function slider(label, value, min, max, stepv, fmt, onInput) {
    const out = h("output", { text: fmt(value) });
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(stepv), value: String(value), on: {
      input: () => { const v = Number(input.value); out.textContent = fmt(v); onInput(v); },
      dblclick: () => { const d = min < 0 ? 0 : min; input.value = String(d); out.textContent = fmt(d); onInput(d); },
    } });
    return h("label", { class: "field slider" }, h("span", {}, label, out), input);
  }
  function select(label, value, options, onChange) {
    const s = h("select", { on: { change: () => onChange(s.value) } }, options.map(([v, t]) => h("option", { value: v, selected: v === value, text: t })));
    s.value = value;
    return field(label, s);
  }
  function colorInput(label, value, onChange, resetLabel, onReset) {
    const c = h("input", { type: "color", value: value || "#000000", on: { input: () => onChange(c.value) } });
    return h("div", { class: "field color-row" }, h("span", { text: label }), h("div", { class: "row" }, c, resetLabel ? h("button", { class: "ghost small", on: { click: onReset } }, resetLabel) : null));
  }
  function check(label, value, onChange, hint) {
    const c = h("input", { type: "checkbox", checked: value, on: { change: () => onChange(c.checked) } });
    return h("label", { class: "check", title: hint || "" }, c, h("span", { text: label }));
  }
  function seg(options, value, onPick) {
    const btns = options.map(([v, label, ic]) => h("button", { class: v === value ? "active" : "", title: label, on: { click: () => { btns.forEach((b) => b.classList.remove("active")); btns[options.findIndex((o) => o[0] === v)].classList.add("active"); onPick(v); } } }, ic ? icon(ic, 15) : null, ic ? null : label));
    return h("div", { class: "seg full" }, btns);
  }
  function group(title, ...children) { return h("div", { class: "group" }, h("div", { class: "section-title", text: title }), ...children); }
  const pct = (v) => Math.round(v * 100) + "%";
  const sec = (v) => (Math.round(v * 10) / 10) + " s";
  const signed = (v) => (v > 0 ? "+" : "") + Math.round(v);

  function pagesWith(photoId) { return app().album.pages.filter((p) => p.slots.some((s) => s.photoId === photoId)).map((p) => p.id); }
  /** Change without rebuilding this panel (keeps slider drags smooth). */
  function quiet(fn, merge, pages) { app().change(fn, { merge, pages, inspector: false }); }

  /* ---------- Panel ---------- */
  function refresh(keepFocus) {
    host = host || document.getElementById("inspector");
    if (!app().album) return;
    if (keepFocus && host.contains(document.activeElement)) return;
    const scroll = body ? body.scrollTop : 0;
    clear(host);
    textArea = null;
    host.append(h("div", { class: "tabs", role: "tablist" }, TABS.map(([id, label]) =>
      h("button", { class: app().tab === id ? "active" : "", role: "tab", "aria-selected": app().tab === id ? "true" : "false", on: { click: () => { app().tab = id; refresh(); } } }, label))));
    body = h("div", { class: "inspector-body" });
    host.append(body);
    const build = { album: albumTab, page: pageTab, photo: photoTab, text: textTab, music: () => FL.music.panel(body) }[app().tab] || albumTab;
    build();
    body.scrollTop = scroll;
  }

  function albumTab() {
    const a = app().album;
    body.append(
      group("Album",
        field("Title", h("input", { type: "text", maxlength: "120", value: a.title, on: { change: (e) => app().change((al) => { al.title = FL.str(e.target.value, 120).trim() || "Untitled album"; }, { pages: [] }) } })),
        select("Page shape", a.aspect, Object.entries(M.ASPECTS).map(([k, v]) => [k, v.label]), (v) => app().change((al) => { al.aspect = v; }, { pages: "all" })),
        h("div", { class: "field" }, h("span", { text: "Shown as" }), seg([["spread", "Book spreads"], ["single", "Single pages"]], a.display, (v) => app().change((al) => { al.display = v; }, { pages: [] })))),
      group("Look",
        colorInput("Paper colour", a.paper, (v) => quiet((al) => { al.paper = v; }, "paper", "all")),
        colorInput("Background behind the book", a.stage, (v) => quiet((al) => { al.stage = v; }, "stage", [])),
        colorInput("Text colour", a.textColor, (v) => quiet((al) => { al.textColor = v; }, "tcolor", "all")),
        slider("Page margin", a.margin, 0, 0.2, 0.005, pct, (v) => quiet((al) => { al.margin = v; }, "margin", "all")),
        slider("Space between photos", a.gutter, 0, 0.12, 0.0025, pct, (v) => quiet((al) => { al.gutter = v; }, "gutter", "all")),
        select("Heading font", a.headingFont, Object.entries(M.FONTS).map(([k, v]) => [k, v.label]), (v) => app().change((al) => { al.headingFont = v; }, { pages: "all" })),
        select("Story font", a.bodyFont, Object.entries(M.FONTS).map(([k, v]) => [k, v.label]), (v) => app().change((al) => { al.bodyFont = v; }, { pages: "all" }))),
      group("Camera info",
        h("p", { class: "hint", text: "A small line on the photo with lens, aperture, shutter speed and ISO, when the photo has that information. Location is never shown." }),
        h("div", { class: "checks" },
          ...[["lens", "Lens"], ["focal", "Focal length"], ["aperture", "Aperture (f-stop)"], ["shutter", "Shutter speed"], ["iso", "ISO"], ["camera", "Camera model"]].map(([k, label]) =>
            check(label, a.metaFields[k], (v) => app().change((al) => { al.metaFields[k] = v; }, { pages: "all", inspector: false })))),
        h("div", { class: "row" },
          h("button", { on: { click: () => setMetaAll(true) } }, icon("camera", 14), "Show on every photo"),
          h("button", { class: "ghost", on: { click: () => setMetaAll(false) } }, "Hide all"))),
      group("Playback",
        select("Transition", a.transition, Object.entries(M.TRANSITIONS), (v) => app().change((al) => { al.transition = v; }, { pages: [] })),
        slider("Time on each page", a.pageSeconds, 1, 20, 0.5, sec, (v) => quiet((al) => { al.pageSeconds = v; }, "psec", [])),
        slider("Transition length", a.transitionSeconds, 0.3, 3, 0.1, sec, (v) => quiet((al) => { al.transitionSeconds = v; }, "tsec", [])),
        h("button", { class: "full-btn", on: { click: () => app().present(true) } }, icon("play", 14), "Preview from the start")));
  }
  function setMetaAll(on) {
    app().change((al) => {
      al.showMeta = on;
      for (const p of al.pages) for (const s of p.slots) s.showMeta = on;
    }, { pages: "all" });
  }

  function pageTab() {
    const a = app().album;
    const pi = app().sel.page;
    const page = a.pages[pi];
    if (!page) return;
    body.append(
      group("Page " + (pi + 1) + " layout",
        FL.sidebar.layoutPicker((id) => app().change(() => { M.applyLayout(page, id, a); }, { pages: [page.id], filmstrip: true }), page.layout)),
      group("This page",
        colorInput("Page colour", page.background || a.paper, (v) => quiet(() => { page.background = v; }, "pbg" + page.id, [page.id]), "Use album colour", () => app().change(() => { page.background = ""; }, { pages: [page.id] })),
        select("Transition onto this page", page.transition, [["", "Album default (" + M.TRANSITIONS[a.transition] + ")"], ...Object.entries(M.TRANSITIONS)], (v) => app().change(() => { page.transition = v; }, { pages: [] }))),
      group("Arrange",
        h("div", { class: "row wrap" },
          h("button", { disabled: pi === 0, on: { click: () => FL.sidebar.movePage(pi, pi - 1) } }, icon("up", 14), "Move earlier"),
          h("button", { disabled: pi >= a.pages.length - 1, on: { click: () => FL.sidebar.movePage(pi, pi + 1) } }, icon("down", 14), "Move later")),
        h("div", { class: "row wrap" },
          h("button", { on: { click: () => FL.sidebar.addPageMenu() } }, icon("plus", 14), "Add page"),
          h("button", { on: { click: () => FL.sidebar.duplicatePage(pi) } }, icon("copy", 14), "Duplicate"),
          h("button", { class: "danger-text", on: { click: () => FL.sidebar.deletePage(pi) } }, icon("trash", 14), "Delete"))));
  }

  function photoTab() {
    const slot = app().selectedSlot();
    const page = app().currentPage();
    if (!slot) { body.append(h("div", { class: "empty-panel" }, icon("image", 26), h("p", { text: "Click a photo frame on the page to adjust its photo." }))); return; }
    const photo = slot.photoId ? app().photo(slot.photoId) : null;
    if (!photo) {
      body.append(h("div", { class: "empty-panel" }, icon("image", 26),
        h("p", { text: "This frame is empty. Drag a photo onto it from the strip below, or click a photo in the strip." }),
        h("button", { on: { click: () => FL.filmstrip.importPhotos(app().sel.page, app().sel.index) } }, icon("plus", 14), "Add a photo from disk")));
      return;
    }
    const thumb = h("img", { alt: "" });
    FL.photos.thumbURL(app().album.id, photo.id).then((u) => { if (u) thumb.src = u; });
    const line = FL.exif.metaLine(photo.info, { camera: true, lens: true, focal: true, aperture: true, shutter: true, iso: true });
    const pages = () => pagesWith(photo.id);
    const e = photo.edits;
    const edit = (key, v) => quiet(() => { e[key] = v; }, "edit-" + key + photo.id, pages());
    body.append(
      h("div", { class: "photo-head" }, thumb, h("div", {}, h("b", { text: photo.name || "Photo" }), h("div", { class: "faint small", text: line || "No camera information in this file" }))),
      group("In this frame",
        h("div", { class: "field" }, h("span", { text: "Fit" }), seg([["fill", "Fill the frame"], ["fit", "Show whole photo"]], slot.fit, (v) => app().change(() => { slot.fit = v; slot.ox = 0; slot.oy = 0; }, { pages: [page.id] }))),
        slider("Zoom", slot.zoom, 1, 5, 0.01, (v) => Math.round(v * 100) + "%", (v) => quiet(() => { slot.zoom = v; }, "zoom", [page.id])),
        h("p", { class: "hint", text: "Drag the photo on the page to choose which part shows." }),
        check("Show camera info on this photo", slot.showMeta, (v) => app().change(() => { slot.showMeta = v; }, { pages: [page.id], inspector: false }), line || "This photo has no camera information"),
        h("div", { class: "row wrap" },
          h("button", { on: { click: () => app().change(() => { slot.zoom = 1; slot.ox = 0; slot.oy = 0; }, { pages: [page.id] }) } }, icon("fit", 14), "Reset framing"),
          h("button", { class: "danger-text", on: { click: () => app().change(() => { slot.photoId = ""; slot.zoom = 1; slot.ox = 0; slot.oy = 0; }, { pages: [page.id], filmstrip: true }) } }, icon("close", 14), "Remove from frame"))),
      group("Basic edits",
        h("p", { class: "hint", text: "Edits apply everywhere this photo is used. Double-click a slider to reset it." }),
        slider("Exposure", e.exposure, -100, 100, 1, signed, (v) => edit("exposure", v)),
        slider("Contrast", e.contrast, -100, 100, 1, signed, (v) => edit("contrast", v)),
        slider("Saturation", e.saturation, -100, 100, 1, signed, (v) => edit("saturation", v)),
        slider("Warmth", e.warmth, -100, 100, 1, signed, (v) => edit("warmth", v)),
        slider("Vignette", e.vignette, 0, 100, 1, (v) => String(Math.round(v)), (v) => edit("vignette", v)),
        check("Black & white", e.bw, (v) => app().change(() => { e.bw = v; }, { pages: pages(), inspector: false })),
        h("div", { class: "row wrap" },
          h("button", { title: "Rotate left", on: { click: () => app().change(() => { e.rotate = (e.rotate + 270) % 360; }, { pages: pages() }) } }, icon("rotate", 14), "Rotate"),
          h("button", { title: "Mirror left to right", on: { click: () => app().change(() => { e.flipH = !e.flipH; }, { pages: pages() }) } }, icon("flip", 14), "Flip"),
          h("button", { class: "ghost", on: { click: () => app().change(() => { photo.edits = M.defaultEdits(); }, { pages: pages() }) } }, "Reset edits"))));
  }

  function textTab() {
    const t = app().selectedText();
    const page = app().currentPage();
    if (!t) {
      body.append(h("div", { class: "empty-panel" }, icon("text", 26), h("p", { text: "Click a heading, caption or story area on the page to write in it." }),
        h("p", { class: "faint", text: "Need a place for a story? Choose a layout such as “Photo + story” in the Page panel." })));
      return;
    }
    const def = (M.LAYOUT_BY_ID[page.layout].t[app().sel.index]) || { role: "body" };
    const role = M.ROLES[def.role] || M.ROLES.body;
    const a = app().album;
    textArea = h("textarea", { rows: def.role === "body" ? "10" : "3", maxlength: String(M.LIMITS.text), placeholder: def.role === "body" ? "The story behind this photo…" : role.label, value: t.text, on: {
      input: () => quiet(() => { t.text = FL.str(textArea.value, M.LIMITS.text); }, "text" + page.id, [page.id]),
    } });
    textArea.value = t.text;
    const autoSize = def.size || role.size;
    body.append(
      group(role.label, textArea),
      group("Style",
        select("Font", t.font, [["", "Album " + (role.font === "heading" ? "heading" : "story") + " font (" + M.FONTS[role.font === "heading" ? a.headingFont : a.bodyFont].label + ")"], ...Object.entries(M.FONTS).map(([k, v]) => [k, v.label])], (v) => app().change(() => { t.font = v; }, { pages: [page.id], inspector: false })),
        slider("Size", t.size || autoSize, 10, 200, 1, (v) => String(Math.round(v)), (v) => quiet(() => { t.size = v; }, "tsize", [page.id])),
        h("div", { class: "field" }, h("span", { text: "Alignment" }),
          seg([["left", "Left"], ["center", "Centre"], ["right", "Right"]], t.align || def.align || "left", (v) => app().change(() => { t.align = v; }, { pages: [page.id], inspector: false }))),
        h("div", { class: "row" },
          check("Bold", t.bold, (v) => app().change(() => { t.bold = v; }, { pages: [page.id], inspector: false })),
          check("Italic", t.italic, (v) => app().change(() => { t.italic = v; }, { pages: [page.id], inspector: false }))),
        colorInput("Colour", t.color || (def.overlay ? "#ffffff" : a.textColor), (v) => quiet(() => { t.color = v; }, "tcol", [page.id]), "Use album colour", () => app().change(() => { t.color = ""; }, { pages: [page.id] })),
        h("button", { class: "ghost", on: { click: () => app().change(() => { Object.assign(t, { font: "", size: 0, color: "", align: "", bold: false, italic: false }); }, { pages: [page.id] }) } }, "Reset style")));
  }

  function focusText() {
    app().tab = "text";
    refresh();
    if (textArea) { textArea.focus(); textArea.setSelectionRange(textArea.value.length, textArea.value.length); }
  }

  FL.inspector = { refresh, focusText, helpers: { field, slider, select, colorInput, check, seg, group } };
})(window.FL);
