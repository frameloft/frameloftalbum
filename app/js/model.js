/* Album data model: defaults, page layouts, strict validation of anything loaded
 * from disk, and undo/redo history. Nothing loaded from a file is trusted: every
 * field is type-checked, clamped and length-limited before the app uses it.
 */
"use strict";
(function (FL) {
  const { num, str, oneOf, color, isId, uid } = FL;

  const VERSION = 1;
  const LIMITS = { pages: 500, photos: 2000, texts: 12, slots: 9, title: 120, text: 4000 };

  const ASPECTS = {
    "landscape-3-2": { label: "Landscape 3:2", w: 3, h: 2 },
    "landscape-4-3": { label: "Landscape 4:3", w: 4, h: 3 },
    "landscape-16-9": { label: "Widescreen 16:9 (TV)", w: 16, h: 9 },
    "portrait-2-3": { label: "Portrait 2:3", w: 2, h: 3 },
    "portrait-3-4": { label: "Portrait 3:4", w: 3, h: 4 },
    "square": { label: "Square 1:1", w: 1, h: 1 },
  };
  const TRANSITIONS = {
    pageturn: "Book page turn",
    fade: "Fade",
    dip: "Fade through black",
    slide: "Slide",
    zoom: "Zoom",
    none: "Cut (no transition)",
  };
  const FONTS = {
    serif: { label: "Classic serif", css: 'Georgia, "Times New Roman", serif' },
    elegant: { label: "Elegant", css: 'Didot, "Bodoni 72", "Palatino Linotype", Palatino, Georgia, serif' },
    sans: { label: "Clean sans", css: 'system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif' },
    script: { label: "Script", css: '"Snell Roundhand", "Segoe Script", "Brush Script MT", cursive' },
    mono: { label: "Typewriter", css: '"American Typewriter", "Courier New", ui-monospace, monospace' },
  };
  const ROLES = {
    heading: { label: "Heading", size: 70, font: "heading", weight: 600 },
    subheading: { label: "Subheading", size: 40, font: "body", weight: 400 },
    body: { label: "Story", size: 30, font: "body", weight: 400 },
    caption: { label: "Caption", size: 26, font: "body", weight: 400 },
  };

  /* Layout rectangles are fractions of the page's content area (inside the margins).
   * t = text slots. "bleed" layouts ignore margins. */
  const R = (x, y, w, h) => ({ x, y, w, h });
  const LAYOUTS = [
    { id: "cover", name: "Cover: photo + title", bleed: true, p: [R(0, 0, 1, 1)], t: [{ r: R(0.08, 0.72, 0.84, 0.2), role: "heading", align: "center", valign: "middle", overlay: true }] },
    { id: "title", name: "Title page", p: [], t: [{ r: R(0.1, 0.3, 0.8, 0.22), role: "heading", align: "center", valign: "bottom" }, { r: R(0.15, 0.55, 0.7, 0.15), role: "subheading", align: "center", valign: "top" }] },
    { id: "full", name: "Full bleed", bleed: true, p: [R(0, 0, 1, 1)], t: [] },
    { id: "one", name: "One photo", p: [R(0, 0, 1, 1)], t: [] },
    { id: "one-caption", name: "Photo + caption", p: [R(0, 0, 1, 0.84)], t: [{ r: R(0, 0.87, 1, 0.13), role: "caption", align: "center", valign: "top" }] },
    { id: "story-right", name: "Photo + story", p: [R(0, 0, 0.6, 1)], t: [{ r: R(0.65, 0.08, 0.35, 0.16), role: "heading", align: "left", valign: "bottom", size: 52 }, { r: R(0.65, 0.27, 0.35, 0.65), role: "body", align: "left", valign: "top" }] },
    { id: "story-left", name: "Story + photo", p: [R(0.4, 0, 0.6, 1)], t: [{ r: R(0, 0.08, 0.35, 0.16), role: "heading", align: "left", valign: "bottom", size: 52 }, { r: R(0, 0.27, 0.35, 0.65), role: "body", align: "left", valign: "top" }] },
    { id: "story-below", name: "Photo + story below", p: [R(0, 0, 1, 0.66)], t: [{ r: R(0, 0.7, 1, 0.08), role: "heading", align: "left", valign: "top", size: 46 }, { r: R(0, 0.79, 1, 0.21), role: "body", align: "left", valign: "top" }] },
    { id: "two-h", name: "Two side by side", p: [R(0, 0, 0.5, 1), R(0.5, 0, 0.5, 1)], t: [] },
    { id: "two-v", name: "Two stacked", p: [R(0, 0, 1, 0.5), R(0, 0.5, 1, 0.5)], t: [] },
    { id: "two-stories", name: "Two photos + captions", p: [R(0, 0, 0.5, 0.78), R(0.5, 0, 0.5, 0.78)], t: [{ r: R(0, 0.81, 0.48, 0.19), role: "caption", align: "left", valign: "top" }, { r: R(0.52, 0.81, 0.48, 0.19), role: "caption", align: "left", valign: "top" }] },
    { id: "three-left", name: "One large + two", p: [R(0, 0, 0.62, 1), R(0.62, 0, 0.38, 0.5), R(0.62, 0.5, 0.38, 0.5)], t: [] },
    { id: "three-row", name: "Three in a row", p: [R(0, 0, 1 / 3, 1), R(1 / 3, 0, 1 / 3, 1), R(2 / 3, 0, 1 / 3, 1)], t: [] },
    { id: "three-top", name: "One wide + two", p: [R(0, 0, 1, 0.58), R(0, 0.58, 0.5, 0.42), R(0.5, 0.58, 0.5, 0.42)], t: [] },
    { id: "four", name: "Grid of four", p: [R(0, 0, 0.5, 0.5), R(0.5, 0, 0.5, 0.5), R(0, 0.5, 0.5, 0.5), R(0.5, 0.5, 0.5, 0.5)], t: [] },
    { id: "five", name: "Five: hero + four", p: [R(0, 0, 0.5, 1), R(0.5, 0, 0.25, 0.5), R(0.75, 0, 0.25, 0.5), R(0.5, 0.5, 0.25, 0.5), R(0.75, 0.5, 0.25, 0.5)], t: [] },
    { id: "six", name: "Grid of six", p: [R(0, 0, 1 / 3, 0.5), R(1 / 3, 0, 1 / 3, 0.5), R(2 / 3, 0, 1 / 3, 0.5), R(0, 0.5, 1 / 3, 0.5), R(1 / 3, 0.5, 1 / 3, 0.5), R(2 / 3, 0.5, 1 / 3, 0.5)], t: [] },
    { id: "text", name: "Story page (text only)", p: [], t: [{ r: R(0.08, 0.06, 0.84, 0.16), role: "heading", align: "left", valign: "bottom", size: 56 }, { r: R(0.08, 0.26, 0.84, 0.68), role: "body", align: "left", valign: "top" }] },
  ];
  // Null-prototype lookup: names like "__proto__" or "constructor" from a file can never match.
  const LAYOUT_BY_ID = Object.assign(Object.create(null), Object.fromEntries(LAYOUTS.map((l) => [l.id, l])));

  function defaultEdits() {
    return { exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0, bw: false, rotate: 0, flipH: false };
  }
  function defaultMusic() {
    return { mode: "none", trackId: "", trackName: "", volume: 0.8, fadeIn: 2, fadeOut: 3, loop: true, use: "personal", acknowledged: false };
  }
  function newAlbum(opts = {}) {
    const a = {
      version: VERSION,
      id: uid(),
      title: str(opts.title, LIMITS.title) || "Untitled album",
      created: Date.now(),
      updated: Date.now(),
      aspect: oneOf(opts.aspect, Object.keys(ASPECTS), "landscape-3-2"),
      display: oneOf(opts.display, ["spread", "single"], "spread"),
      paper: "#fbfaf7",
      stage: "#1b1c1f",
      textColor: "#2a2723",
      margin: 0.06,
      gutter: 0.025,
      transition: "pageturn",
      pageSeconds: 5,
      transitionSeconds: 1.4,
      headingFont: "elegant",
      bodyFont: "serif",
      showMeta: false,
      metaFields: { camera: false, lens: true, focal: true, aperture: true, shutter: true, iso: true },
      music: defaultMusic(),
      photos: [],
      pages: [],
    };
    a.pages.push(newPage("title", a));
    a.pages[0].texts[0].text = a.title;
    return a;
  }
  function newPage(layoutId, album) {
    const L = LAYOUT_BY_ID[layoutId] || LAYOUT_BY_ID.one;
    return {
      id: uid(),
      layout: L.id,
      background: "",
      transition: "",
      slots: L.p.map(() => newSlot(album)),
      texts: L.t.map(() => newText()),
    };
  }
  function newSlot(album) {
    return { photoId: "", fit: "fill", zoom: 1, ox: 0, oy: 0, showMeta: album ? Boolean(album.showMeta) : false };
  }
  function newText() {
    return { text: "", font: "", size: 0, color: "", align: "", bold: false, italic: false };
  }
  /** Change a page's layout while keeping its photos and text in order. */
  function applyLayout(page, layoutId, album) {
    const L = LAYOUT_BY_ID[layoutId];
    if (!L) return;
    const photos = page.slots.filter((s) => s.photoId);
    const texts = page.texts.filter((t) => t.text);
    page.layout = L.id;
    page.slots = L.p.map((_, i) => (photos[i] ? photos[i] : newSlot(album)));
    page.texts = L.t.map((_, i) => (texts[i] ? { ...texts[i], size: 0, align: "" } : newText()));
  }

  /* ---------- Strict validation of loaded projects ---------- */
  function cleanEdits(e) {
    const s = e && typeof e === "object" ? e : {};
    return {
      exposure: num(s.exposure, -100, 100, 0),
      contrast: num(s.contrast, -100, 100, 0),
      saturation: num(s.saturation, -100, 100, 0),
      warmth: num(s.warmth, -100, 100, 0),
      vignette: num(s.vignette, 0, 100, 0),
      bw: s.bw === true,
      rotate: oneOf(s.rotate, [0, 90, 180, 270], 0),
      flipH: s.flipH === true,
    };
  }
  function cleanInfo(i) {
    const s = i && typeof i === "object" ? i : {};
    const o = {};
    for (const k of ["camera", "lens", "aperture", "shutter", "iso", "focal", "date"]) {
      const v = str(s[k], 64);
      if (v) o[k] = v;
    }
    return o;
  }
  function cleanSlot(s, photoIds) {
    const x = s && typeof s === "object" ? s : {};
    return {
      photoId: isId(x.photoId) && photoIds.has(x.photoId) ? x.photoId : "",
      fit: oneOf(x.fit, ["fill", "fit"], "fill"),
      zoom: num(x.zoom, 1, 5, 1),
      ox: num(x.ox, -1, 1, 0),
      oy: num(x.oy, -1, 1, 0),
      showMeta: x.showMeta === true,
    };
  }
  function cleanText(t) {
    const x = t && typeof t === "object" ? t : {};
    return {
      text: str(x.text, LIMITS.text),
      font: oneOf(x.font, ["", ...Object.keys(FONTS)], ""),
      size: num(x.size, 0, 240, 0),
      color: x.color === "" ? "" : color(x.color, ""),
      align: oneOf(x.align, ["", "left", "center", "right"], ""),
      bold: x.bold === true,
      italic: x.italic === true,
    };
  }
  /** Validate an album object read from a file or storage. Throws on unusable input. */
  function sanitizeAlbum(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("This is not a Frameloft album.");
    if (input.version !== VERSION) throw new Error("This album was made by a newer version of Frameloft Digital Albums.");
    const photosIn = Array.isArray(input.photos) ? input.photos.slice(0, LIMITS.photos) : [];
    const photos = [];
    const ids = new Set();
    for (const p of photosIn) {
      if (!p || typeof p !== "object" || !isId(p.id) || ids.has(p.id)) continue;
      ids.add(p.id);
      photos.push({
        id: p.id,
        name: str(p.name, 120),
        w: num(p.w, 1, 100000, 1),
        h: num(p.h, 1, 100000, 1),
        info: cleanInfo(p.info),
        edits: cleanEdits(p.edits),
      });
    }
    const pagesIn = Array.isArray(input.pages) ? input.pages.slice(0, LIMITS.pages) : [];
    const pages = [];
    const pageIds = new Set();
    for (const p of pagesIn) {
      if (!p || typeof p !== "object") continue;
      const L = LAYOUT_BY_ID[p.layout] || LAYOUT_BY_ID.one;
      const id = isId(p.id) && !pageIds.has(p.id) ? p.id : uid();
      pageIds.add(id);
      const slotsIn = Array.isArray(p.slots) ? p.slots : [];
      const textsIn = Array.isArray(p.texts) ? p.texts : [];
      pages.push({
        id,
        layout: L.id,
        background: p.background === "" ? "" : color(p.background, ""),
        transition: oneOf(p.transition, ["", ...Object.keys(TRANSITIONS)], ""),
        slots: L.p.map((_, i) => cleanSlot(slotsIn[i], ids)),
        texts: L.t.map((_, i) => cleanText(textsIn[i])),
      });
    }
    const m = input.music && typeof input.music === "object" ? input.music : {};
    const music = {
      mode: oneOf(m.mode, ["none", "embed", "external"], "none"),
      trackId: isId(m.trackId) ? m.trackId : "",
      trackName: str(m.trackName, 120),
      volume: num(m.volume, 0, 1, 0.8),
      fadeIn: num(m.fadeIn, 0, 10, 2),
      fadeOut: num(m.fadeOut, 0, 10, 3),
      loop: m.loop !== false,
      use: oneOf(m.use, ["personal", "web", "commercial"], "personal"),
      acknowledged: m.acknowledged === true,
    };
    if (music.mode === "embed" && !music.trackId) music.mode = "none";
    const mf = input.metaFields && typeof input.metaFields === "object" ? input.metaFields : {};
    const album = {
      version: VERSION,
      id: isId(input.id) ? input.id : uid(),
      title: str(input.title, LIMITS.title) || "Untitled album",
      created: num(input.created, 0, 8.64e15, Date.now()),
      updated: num(input.updated, 0, 8.64e15, Date.now()),
      aspect: oneOf(input.aspect, Object.keys(ASPECTS), "landscape-3-2"),
      display: oneOf(input.display, ["spread", "single"], "spread"),
      paper: color(input.paper, "#fbfaf7"),
      stage: color(input.stage, "#1b1c1f"),
      textColor: color(input.textColor, "#2a2723"),
      margin: num(input.margin, 0, 0.2, 0.06),
      gutter: num(input.gutter, 0, 0.12, 0.025),
      transition: oneOf(input.transition, Object.keys(TRANSITIONS), "pageturn"),
      pageSeconds: num(input.pageSeconds, 1, 60, 5),
      transitionSeconds: num(input.transitionSeconds, 0.2, 4, 1.4),
      headingFont: oneOf(input.headingFont, Object.keys(FONTS), "elegant"),
      bodyFont: oneOf(input.bodyFont, Object.keys(FONTS), "serif"),
      showMeta: input.showMeta === true,
      metaFields: {
        camera: mf.camera === true, lens: mf.lens !== false, focal: mf.focal !== false,
        aperture: mf.aperture !== false, shutter: mf.shutter !== false, iso: mf.iso !== false,
      },
      music,
      photos,
      pages,
    };
    if (!album.pages.length) album.pages.push(newPage("title", album));
    return album;
  }

  /* ---------- Undo / redo ---------- */
  function History(limit = 80) {
    this.past = [];
    this.future = [];
    this.limit = limit;
  }
  History.prototype.push = function (snapshot) {
    if (this.past[this.past.length - 1] === snapshot) return;
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  };
  History.prototype.undo = function (current) {
    if (!this.past.length) return null;
    this.future.push(current);
    return this.past.pop();
  };
  History.prototype.redo = function (current) {
    if (!this.future.length) return null;
    this.past.push(current);
    return this.future.pop();
  };

  function aspectRatio(album) { const a = ASPECTS[album.aspect]; return a.w / a.h; }
  function pageTransition(album, page) { return page && page.transition ? page.transition : album.transition; }

  FL.model = {
    VERSION, LIMITS, ASPECTS, TRANSITIONS, FONTS, ROLES, LAYOUTS, LAYOUT_BY_ID,
    newAlbum, newPage, newSlot, newText, applyLayout, defaultEdits, defaultMusic,
    sanitizeAlbum, cleanEdits, History, aspectRatio, pageTransition,
  };
})(window.FL);
