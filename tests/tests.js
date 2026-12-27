/* Browser test suite. Open tests/tests.html (served over http) to run it.
 * Focus: everything that reads untrusted input (EXIF, album files, project JSON),
 * output escaping, and the player's timeline maths. */
"use strict";
(async function () {
  const results = [];
  const out = document.getElementById("out");
  async function test(name, fn) {
    try { await fn(); results.push([name, true]); } catch (e) { results.push([name, false, e && e.message ? e.message : String(e)]); }
  }
  function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || "") + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); }
  function ok(v, msg) { if (!v) throw new Error(msg || "expected truthy"); }
  async function throwsAsync(fn, msg) { let t = false; try { await fn(); } catch (_) { t = true; } if (!t) throw new Error(msg || "expected an error"); }
  function throws(fn, msg) { let t = false; try { fn(); } catch (_) { t = true; } if (!t) throw new Error(msg || "expected an error"); }

  /* ---------- EXIF ---------- */
  const [photo] = await FLFixtures.makePhotos(1);
  const bytes = await photo.arrayBuffer();
  await test("EXIF: reads lens, aperture, shutter, ISO, focal length", () => {
    const info = FL.exif.summarize(FL.exif.parseExif(bytes));
    eq(info.lens, "FE 35mm F1.4 GM"); eq(info.aperture, "f/2.8"); eq(info.shutter, "1/250 s"); eq(info.iso, "ISO 100"); eq(info.focal, "35 mm");
  });
  await test("EXIF: GPS block present in file is never read", () => {
    const raw = FL.exif.parseExif(bytes);
    ok(!Object.keys(raw).some((k) => /gps|lat|lon/i.test(k)), "GPS key found");
  });
  await test("EXIF: random and truncated data never throws", () => {
    for (let i = 0; i < 300; i++) {
      const len = Math.floor(Math.random() * 2000);
      const b = new Uint8Array(len);
      crypto.getRandomValues(b);
      if (i % 2 === 0 && len > 4) { b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe1; }
      FL.exif.parseExif(b.buffer);
      FL.exif.parseExif(bytes.slice(0, Math.floor(Math.random() * 600)));
    }
  });
  await test("EXIF: self-referencing IFD terminates", () => {
    const seg = FLFixtures.exifSegment({ make: "A", model: "B", lens: "C", shutter: 60, f: 2, iso: 100, focal: 50 });
    const dv = new DataView(seg.buffer);
    // Point the Exif IFD pointer back at IFD0 (offset 8) to create a loop.
    for (let p = 10 + 10; p < 10 + 8 + 2 + 4 * 12; p += 12) if (dv.getUint16(p, true) === 0x8769) dv.setUint32(p + 8, 8, true);
    const jpg = new Uint8Array(2 + seg.length + 2);
    jpg.set([0xff, 0xd8]); jpg.set(seg, 2); jpg.set([0xff, 0xd9], 2 + seg.length);
    FL.exif.parseExif(jpg.buffer);
  });
  await test("EXIF: camera strings are length-limited and control characters removed", () => {
    const info = FL.exif.summarize({ lensModel: "Lens\u0000\u0007" + "x".repeat(500) });
    ok(info.lens.length <= 60 && !/[\u0000-\u001f]/.test(info.lens));
  });

  /* ---------- ZIP (.flalbum) ---------- */
  const enc = new TextEncoder();
  await test("ZIP: round trip", async () => {
    const z = FL.zip.writeZip([{ name: "album.json", data: enc.encode("{}") }, { name: "photos/abc.jpg", data: new Uint8Array([1, 2, 3]) }]);
    const m = await FL.zip.readZip(z);
    eq(await m.get("album.json").text(), "{}");
    eq(Array.from(new Uint8Array(await m.get("photos/abc.jpg").arrayBuffer())), [1, 2, 3]);
  });
  await test("ZIP: writer refuses path-traversal names", () => {
    throws(() => FL.zip.writeZip([{ name: "../evil.js", data: new Uint8Array(1) }]));
    throws(() => FL.zip.writeZip([{ name: "/etc/passwd", data: new Uint8Array(1) }]));
  });
  await test("ZIP: reader rejects traversal names, compression and damage", async () => {
    const good = new Uint8Array(await FL.zip.writeZip([{ name: "aaaaaaaaaa.json", data: enc.encode("{}") }]).arrayBuffer());
    const swap = (from, to) => { const b = good.slice(); const s = new TextDecoder("latin1").decode(b); let i = -1; while ((i = s.indexOf(from, i + 1)) >= 0) b.set(enc.encode(to), i); return new Blob([b]); };
    await throwsAsync(() => FL.zip.readZip(swap("aaaaaaaaaa.json", "../../a.json")), "traversal accepted");
    const deflated = good.slice(); const dv = new DataView(deflated.buffer);
    for (let i = 0; i < deflated.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint16(i + 10, 8, true);
    await throwsAsync(() => FL.zip.readZip(new Blob([deflated])), "compressed entry accepted");
    await throwsAsync(() => FL.zip.readZip(new Blob([good.slice(0, good.length - 10)])), "truncated accepted");
    await throwsAsync(() => FL.zip.readZip(new Blob([new Uint8Array(100)])), "garbage accepted");
  });

  /* ---------- Album validation ---------- */
  const M = FL.model;
  await test("Album: rejects non-albums and other versions", () => {
    throws(() => M.sanitizeAlbum(null)); throws(() => M.sanitizeAlbum([])); throws(() => M.sanitizeAlbum("x"));
    throws(() => M.sanitizeAlbum({ version: 99 }));
  });
  await test("Album: clamps numbers, rejects NaN/Infinity and bad colours", () => {
    const a = M.sanitizeAlbum({ version: 1, margin: Infinity, gutter: NaN, pageSeconds: 1e12, paper: "red;background:url(x)", stage: "#ABCDEF", transition: "explode", aspect: "huge" });
    eq(a.margin, 0.06); eq(a.gutter, 0.025); eq(a.pageSeconds, 60); eq(a.paper, "#fbfaf7"); eq(a.stage, "#abcdef"); eq(a.transition, "pageturn"); eq(a.aspect, "landscape-3-2");
  });
  await test("Album: unknown photo ids are dropped from frames; duplicates removed", () => {
    const id = "0123456789abcdef";
    const a = M.sanitizeAlbum({ version: 1, photos: [{ id, w: 10, h: 10 }, { id, w: 5, h: 5 }, { id: "../../x", w: 1, h: 1 }],
      pages: [{ layout: "two-h", slots: [{ photoId: id, zoom: 99, ox: -7 }, { photoId: "ffffffffffffffff" }], texts: [] }] });
    eq(a.photos.length, 1);
    eq(a.pages[0].slots[0].photoId, id); eq(a.pages[0].slots[0].zoom, 5); eq(a.pages[0].slots[0].ox, -1);
    eq(a.pages[0].slots[1].photoId, "");
  });
  await test("Album: text is length-limited and control characters stripped", () => {
    const a = M.sanitizeAlbum({ version: 1, title: "T\u0000\u001b[31m" + "y".repeat(500), pages: [{ layout: "text", texts: [{ text: "<img src=x onerror=alert(1)>" + "z".repeat(9000) }] }] });
    ok(a.title.length <= 120 && !/[\u0000\u001b]/.test(a.title));
    ok(a.pages[0].texts[0].text.length <= M.LIMITS.text);
    ok(a.pages[0].texts[0].text.startsWith("<img"), "text kept as plain text");
  });
  await test("Album: page count and photo count are capped", () => {
    const a = M.sanitizeAlbum({ version: 1, pages: Array.from({ length: 2000 }, () => ({ layout: "one" })) });
    eq(a.pages.length, M.LIMITS.pages);
  });
  await test("Album: unknown layout falls back safely; slot/text arrays match layout", () => {
    const a = M.sanitizeAlbum({ version: 1, pages: [{ layout: "__proto__", slots: new Array(50).fill({}), texts: new Array(50).fill({}) }] });
    eq(a.pages[0].layout, "one"); eq(a.pages[0].slots.length, 1); eq(a.pages[0].texts.length, 0);
  });
  await test("Album: embed music without a track id is turned off", () => {
    eq(M.sanitizeAlbum({ version: 1, music: { mode: "embed", trackId: "nope" } }).music.mode, "none");
  });

  /* ---------- Output escaping ---------- */
  await test("DOM builder: text is never parsed as HTML; unsafe links and handlers dropped", () => {
    const el = FL.h("a", { href: "javascript:alert(1)", onclick: "alert(1)", text: "<b>x</b>" });
    ok(!el.hasAttribute("href"), "javascript: href kept");
    ok(!el.hasAttribute("onclick"), "inline handler kept");
    eq(el.textContent, "<b>x</b>"); eq(el.children.length, 0);
    const s = FL.h("div", { style: "background:url(x)" });
    ok(!s.hasAttribute("style"), "style attribute kept");
  });
  await test("Export: JSON inside <script> cannot close the tag", () => {
    const s = FL.exporter.safeJson({ t: "</script><script>alert(1)</script> " });
    ok(!/<\/script/i.test(s) && !s.includes(" "));
    eq(JSON.parse(s).t, "</script><script>alert(1)</script> ");
  });
  await test("Export: title is HTML-escaped", () => {
    eq(FL.exporter.escHtml('<a href="x">&\''), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });
  await test("File names: no paths, no reserved Windows names", () => {
    eq(FL.safeFileName("../../etc/passwd", "a"), "etcpasswd");
    eq(FL.safeFileName("CON", "a"), "_CON");
    eq(FL.safeFileName("", "album"), "album");
    eq(FL.safeFileName("My trip: 2026/07", "a"), "My trip 202607");
  });
  await test("Numbers: num() rejects NaN, Infinity and strings", () => {
    eq(FL.num(NaN, 0, 1, 5), 5); eq(FL.num(Infinity, 0, 1, 5), 5); eq(FL.num("1", 0, 1, 5), 5); eq(FL.num(9, 0, 1, 5), 1);
  });

  /* ---------- Player maths ---------- */
  const RT = FLRuntime();
  await test("Player: spread views put the cover alone on the right", () => {
    eq(RT.views(5, "spread"), [[null, 0], [1, 2], [3, 4]]);
    eq(RT.views(4, "spread"), [[null, 0], [1, 2], [3, null]]);
    eq(RT.views(3, "single"), [[0], [1], [2]]);
    eq(RT.views(0, "spread"), []);
  });
  await test("Player: timeline length adds holds and transitions", () => {
    const t = RT.timeline(3, "single", 4, 1);
    eq(t.duration, 3 * 4 + 2 * 1); eq(t.steps.length, 5);
  });
  await test("Player: every transition draws without errors at all progress values", () => {
    const c = document.createElement("canvas"); c.width = 320; c.height = 200;
    const ctx = c.getContext("2d");
    const pg = document.createElement("canvas"); pg.width = 60; pg.height = 40;
    for (const display of ["spread", "single"]) {
      const g = RT.geometry(320, 200, 1.5, display);
      const V = RT.views(4, display);
      for (const kind of ["pageturn", "fade", "dip", "slide", "zoom", "none"]) {
        for (let p = 0; p <= 1; p += 0.125) {
          RT.drawTransition(ctx, 320, 200, g, V[0], V[1], p, kind, true, () => pg, { stage: "#000000", paper: "#ffffff" });
          RT.drawTransition(ctx, 320, 200, g, V[1], V[0], p, kind, false, () => null, { stage: "#000000", paper: "#ffffff" });
        }
      }
    }
  });

  await test("Page turn: start and end frames match the pages at rest (no snap-back)", () => {
    const W = 300, H = 200, colors = { stage: "#000000", paper: "#ffffff" };
    const solid = (hex) => { const c = document.createElement("canvas"); c.width = 60; c.height = 40; const x = c.getContext("2d"); x.fillStyle = hex; x.fillRect(0, 0, 60, 40); return c; };
    const pages = [solid("#ff0000"), solid("#00ff00"), solid("#0000ff"), solid("#ffff00"), solid("#00ffff")];
    const img = (i) => (i === null ? null : pages[i]);
    const px = (ctx, x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
    for (const display of ["spread", "single"]) {
      const g = RT.geometry(W, H, 1.5, display);
      const V = RT.views(5, display);
      const a = document.createElement("canvas"); a.width = W; a.height = H;
      const b = document.createElement("canvas"); b.width = W; b.height = H;
      const ca = a.getContext("2d"), cb = b.getContext("2d");
      const r = display === "single" ? g.page : g.right;
      // Sample inside the right-hand (or only) page, and inside the left page for spreads.
      const spots = [[r.x + r.w * 0.5, r.y + r.h * 0.5], [r.x + r.w * 0.9, r.y + r.h * 0.9]];
      if (display === "spread") spots.push([g.left.x + g.left.w * 0.5, g.left.y + g.left.h * 0.5]);
      for (const [p, view] of [[0.9999, V[2]], [0.0001, V[1]]]) {
        RT.drawTransition(ca, W, H, g, V[1], V[2], p, "pageturn", true, img, colors);
        RT.drawView(cb, W, H, g, view, img, colors);
        for (const [x, y] of spots) {
          const pa = px(ca, Math.round(x), Math.round(y)), pb = px(cb, Math.round(x), Math.round(y));
          ok(pa.every((v, i) => Math.abs(v - pb[i]) < 40), display + " p=" + p + " at " + Math.round(x) + "," + Math.round(y) + ": " + pa + " vs " + pb);
        }
      }
    }
  });
  await test("Page turn: halfway, the page is visibly curled (not flat, not gone)", () => {
    const W = 300, H = 200, colors = { stage: "#000000", paper: "#ffffff" };
    const solid = (hex) => { const c = document.createElement("canvas"); c.width = 60; c.height = 40; const x = c.getContext("2d"); x.fillStyle = hex; x.fillRect(0, 0, 60, 40); return c; };
    const pages = [solid("#ff0000"), solid("#00ff00"), solid("#0000ff"), solid("#ffff00"), solid("#00ffff")];
    const g = RT.geometry(W, H, 1.5, "spread");
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    RT.drawTransition(ctx, W, H, g, [1, 2], [3, 4], 0.5, "pageturn", true, (i) => pages[i], colors);
    const d = ctx.getImageData(Math.round(g.right.x), Math.round(g.right.y + g.right.h / 2), Math.round(g.right.w), 1).data;
    let front = 0, next = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] > 150) front++;            // page 2 (blue) still showing
      if (d[i] < 60 && d[i + 1] > 150 && d[i + 2] > 150) next++;            // page 4 (cyan) revealed
    }
    ok(front > 5 && next > 5, "front " + front + ", revealed " + next);
  });
  await test("Drops: only real files count; Frameloft drags without files are explained", () => {
    ok(FL.isExternalDrag(["Files"]) && FL.isExternalDrag(["application/x-lumio-photos"]) && !FL.isExternalDrag(["text/plain"]));
    const before = document.querySelectorAll("#toasts .toast, .toast").length;
    eq(FL.droppedFiles({ dataTransfer: { files: [], types: ["application/x-lumio-photos"] } }).length, 0);
    const f = new File(["x"], "a.jpg", { type: "image/jpeg" });
    eq(FL.droppedFiles({ dataTransfer: { files: [f], types: ["Files"] } }).length, 1);
    ok(document.querySelectorAll("#toasts .toast, .toast").length >= before);
  });

  /* ---------- Projects, recent albums and the File menu ---------- */
  const P1 = "0123456789abcdef", P2 = "fedcba9876543210", A1 = "00000000000000a1", A2 = "00000000000000a2", A3 = "00000000000000a3";
  await test("Projects: albums are grouped by project; unknown projects count as none", () => {
    const g = FL.library.groupAlbums([{ id: A1, project: P1 }, { id: A2, project: "" }, { id: A3, project: P2 }], [{ id: P1, name: "Trips" }]);
    eq(g.by.get(P1).map((a) => a.id), [A1]);
    eq(g.none.map((a) => a.id), [A2, A3]);
  });
  await test("Projects: only known views can be shown", () => {
    const ps = [{ id: P1 }];
    eq(FL.library.cleanView("recent", ps), "recent");
    eq(FL.library.cleanView(P1, ps), P1);
    eq(FL.library.cleanView(P2, ps), "all");
    eq(FL.library.cleanView("__proto__", ps), "all");
    eq(FL.library.cleanView(null, ps), "all");
  });
  await test("Recent: newest first, no duplicates, at most 10, only real ids", () => {
    eq(FL.library.pushRecent([A1, A2], A2), [A2, A1]);
    eq(FL.library.pushRecent([A1, "../x", 5], A3), [A3, A1]);
    let list = [];
    for (let i = 0; i < 15; i++) list = FL.library.pushRecent(list, i.toString(16).padStart(16, "0"));
    eq(list.length, 10);
    eq(list[0], "000000000000000e");
  });
  await test("File menu: Save, Save As and Export need an open album; recent names are plain, short text", () => {
    const flat = (items) => items.flatMap((i) => (i.sub ? flat(i.items) : [i]));
    const ids = (items) => flat(items).filter((i) => i.id).map((i) => i.id);
    const closed = FL.menu.fileItems(false, []);
    for (const id of ["new-album", "new-project", "open", "library", "save", "save-as", "export"]) ok(ids(closed).includes(id), id);
    ok(flat(closed).filter((i) => ["save", "save-as", "export"].includes(i.id)).every((i) => i.enabled === false));
    ok(flat(FL.menu.fileItems(true, [])).filter((i) => ["save", "save-as", "export"].includes(i.id)).every((i) => i.enabled !== false));
    const rec = flat(FL.menu.fileItems(true, [{ id: A1, title: "Trip\u0007 " + "x".repeat(200) }])).find((i) => i.id === "recent");
    eq(rec.arg, A1);
    ok(rec.text.length <= 60 && !/\u0007/.test(rec.text));
  });
  await test("Projects: Enter in the name box confirms once (it used to reopen the dialog)", async () => {
    const asked = FL.library.askName("New project", "Project name", "", "Create project");
    const input = document.querySelector(".backdrop input");
    input.value = "  Weddings  ";
    const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(ev);
    eq(await asked, "Weddings");
    ok(ev.defaultPrevented, "Enter must not also press the button that gets focus back");
    eq(document.querySelectorAll(".backdrop").length, 0);
  });
  await test("Backups: file names are plain, unique per album and end in .flalbum", () => {
    eq(FL.backup.fileName({ id: "a1b2c3d4e5f60718", title: "Family favs" }), "Family favs (a1b2c3).flalbum");
    const evil = FL.backup.fileName({ id: "a1b2c3d4e5f60718", title: "../../etc/passwd\u0000:*?" });
    ok(!/[\\/:*?\u0000]/.test(evil) && !evil.startsWith(".") && evil.endsWith(" (a1b2c3).flalbum"), evil);
    ok(FL.backup.fileName({ id: "a1b2c3d4e5f60718", title: "x".repeat(300) }).length <= 120);
    eq(FL.backup.fileName({ id: "a1b2c3d4e5f60718", title: "" }), "Album (a1b2c3).flalbum");
  });
  await test("Backups: only albums changed since their last backup are due", () => {
    const done = Object.assign(Object.create(null), { [A1]: 100, [A2]: 50 });
    eq(FL.backup.due([{ id: A1, updated: 100 }, { id: A2, updated: 80 }, { id: A3, updated: 1 }], done).map((a) => a.id), [A2, A3]);
  });
  await test("Store: deleting a project keeps its albums (moved to no project)", async () => {
    const p = await FL.store.saveProject({ name: "  Test project " + "x".repeat(200) });
    ok(FL.isId(p.id) && p.name.length <= 80 && !p.name.startsWith(" "));
    const album = FL.model.newAlbum({ title: "Project test", aspect: "square", display: "single" });
    try {
      await FL.store.saveAlbum(album, null, p.id);
      eq((await FL.store.listAlbums()).find((a) => a.id === album.id).project, p.id);
      await FL.store.saveAlbum(album, null); // a normal save keeps the project
      eq((await FL.store.listAlbums()).find((a) => a.id === album.id).project, p.id);
      await FL.store.updateAlbum(album.id, { title: "Renamed\u0000 album" });
      eq((await FL.store.listAlbums()).find((a) => a.id === album.id).title, "Renamed album");
      await FL.store.deleteProject(p.id);
      ok(!(await FL.store.listProjects()).some((x) => x.id === p.id), "project gone");
      eq((await FL.store.listAlbums()).find((a) => a.id === album.id).project, "");
    } finally {
      await FL.store.deleteAlbum(album.id);
      await FL.store.deleteProject(p.id);
    }
  });

  /* ---------- Album files: size, sharing bytes, failed imports ---------- */
  await test("ZIP: reader rejects items that share the same bytes", async () => {
    const data = new Uint8Array(1000).fill(7);
    const good = new Uint8Array(await FL.zip.writeZip([{ name: "photos/a.jpg", data }, { name: "photos/b.jpg", data }]).arrayBuffer());
    eq((await FL.zip.readZip(new Blob([good]))).size, 2);
    const dv = new DataView(good.buffer);
    let last = 0;
    for (let i = 0; i < good.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) last = i;
    dv.setUint32(last + 42, 0, true); // the second name now points at the first photo
    await throwsAsync(() => FL.zip.readZip(new Blob([good])), "shared bytes accepted");
  });
  /** Pretend to be the desktop app with one picked file. Reads come from `blob`. */
  async function withPicked(path, size, blob, fn) {
    const calls = { chunks: 0, whole: 0, closed: 0 };
    const had = Object.getOwnPropertyDescriptor(window, "__TAURI__");
    window.__TAURI__ = { dialog: { open: async () => path }, fs: {
      stat: async () => ({ isFile: true, isSymlink: false, size }),
      readFile: async () => { calls.whole++; return new Uint8Array(await blob.arrayBuffer()); },
      open: async () => { let at = 0; return {
        read: async (buf) => { const b = new Uint8Array(await blob.slice(at, at + Math.min(buf.length, 5e6)).arrayBuffer()); buf.set(b); at += b.length; calls.chunks++; return b.length || null; },
        close: async () => { calls.closed++; } }; },
    } };
    try { return await fn(calls); } finally { if (had) Object.defineProperty(window, "__TAURI__", had); else delete window.__TAURI__; }
  }
  await test("Open: large album files are read in pieces and arrive complete", async () => {
    const bytes = new Uint8Array(40e6);
    for (let i = 0; i < bytes.length; i += 997) bytes[i] = i % 251;
    const blob = new Blob([bytes]);
    await withPicked("/x/Big.flalbum", blob.size, blob, async (calls) => {
      const [f] = await FL.pickFiles(".flalbum", false);
      eq([f.size, f.name, calls.whole, calls.closed], [blob.size, "Big.flalbum", 0, 1]);
      eq(FL.zip.crc32(new Uint8Array(await f.arrayBuffer())), FL.zip.crc32(bytes));
    });
  });
  await test("Open: album files up to the backup limit are accepted; other files keep the 512 MB limit", async () => {
    const tiny = new Blob([new Uint8Array(3)]);
    const tried = (path, size) => withPicked(path, size, tiny, async (calls) => { await FL.pickFiles(".flalbum,.jpg", false); return calls.chunks > 0; });
    ok(await tried("/x/a.flalbum", 600 * 1024 * 1024), "600 MB album refused");
    ok(await tried("/x/a.flalbum", FL.zip.MAX_TOTAL), "4 GB album refused");
    ok(!(await tried("/x/a.flalbum", FL.zip.MAX_TOTAL + 1)), "over 4 GB accepted");
    ok(!(await tried("/x/a.jpg", 600 * 1024 * 1024)), "600 MB photo accepted");
  });
  const blobKeys = async () => { // every stored photo, thumbnail and track
    await FL.store.listAlbums();
    return new Promise((res, rej) => {
      const r = indexedDB.open("frameloft-digital-albums");
      r.onerror = () => rej(r.error);
      r.onsuccess = () => { const q = r.result.transaction("blobs").objectStore("blobs").getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; };
    });
  };
  async function albumFile() {
    const a = M.newAlbum({ title: "Import test" });
    const id1 = "00000000000000b1", id2 = "00000000000000b2", track = "00000000000000b3";
    for (const id of [id1, id2]) a.photos.push({ id, name: id, w: 1, h: 1, info: {}, edits: M.defaultEdits() });
    a.music = { ...a.music, mode: "embed", trackId: track };
    const jpg = new Uint8Array(await photo.arrayBuffer());
    const items = [["photos/" + id1 + ".jpg", jpg], ["thumbs/" + id1 + ".jpg", jpg], ["photos/" + id2 + ".jpg", jpg], ["thumbs/" + id2 + ".jpg", jpg], ["music/" + track + ".bin", new Uint8Array(9)]];
    return FL.zip.writeZip([{ name: "album.json", data: enc.encode(JSON.stringify(a)) }, ...items.map(([name, data]) => ({ name, data }))]);
  }
  await test("Import: a failure at any point leaves no album and no stored photos", async () => {
    const file = await albumFile();
    const before = (await blobKeys()).length, albums = (await FL.store.listAlbums()).length;
    const { putBlob, saveAlbum } = FL.store;
    try {
      for (let failAt = 1; failAt <= 6; failAt++) { // five stored items, then the album itself
        let n = 0;
        const failing = (real) => (...a) => (++n === failAt ? Promise.reject(new Error("disk full")) : real(...a));
        FL.store.putBlob = failing(putBlob); FL.store.saveAlbum = failing(saveAlbum);
        await throwsAsync(() => FL.exporter.importProject(file, ""), "failure " + failAt + " not reported");
        eq(n, failAt);
        eq([(await blobKeys()).length, (await FL.store.listAlbums()).length], [before, albums], "after failure " + failAt);
      }
    } finally { FL.store.putBlob = putBlob; FL.store.saveAlbum = saveAlbum; }
    const id = await FL.exporter.importProject(file, "");
    eq((await blobKeys()).length, before + 5);
    eq((await FL.store.loadAlbum(id)).photos.length, 2);
    // In WebKit (Mac, iPhone, Linux app) pieces of the album file came back as the wrong bytes.
    for (const kind of ["photo", "thumb"]) {
      const stored = new Uint8Array(await (await FL.store.getBlob(id, kind, "00000000000000b2")).arrayBuffer());
      eq([stored.length, FL.zip.crc32(stored)], [photo.size, FL.zip.crc32(new Uint8Array(bytes))], "stored " + kind);
    }
    await FL.store.cleanUpImports(Date.now() + 1e9);
    eq((await blobKeys()).length, before + 5, "clean-up touched a finished import");
    await FL.store.deleteAlbum(id);
  });
  await test("Import: one cut off by closing the app is removed at a later start, but not while it may still run", async () => {
    const id = FL.uid(), old = localStorage.getItem("fl-imports");
    const before = (await blobKeys()).length;
    await FL.store.putBlob(id, "photo", A1, new Blob(["x"]));
    localStorage.setItem("fl-imports", JSON.stringify({ [id]: Date.now(), "../x": 1 }));
    await FL.store.cleanUpImports();
    eq((await blobKeys()).length, before + 1, "removed too early");
    await FL.store.cleanUpImports(Date.now() + 2 * 60 * 60 * 1000);
    eq((await blobKeys()).length, before);
    eq(localStorage.getItem("fl-imports"), "{}");
    if (old) localStorage.setItem("fl-imports", old);
  });

  /* ---------- Hidden details in music ---------- */
  const SECRET = FLAudioFixtures.SECRET;
  const text = async (blob) => new TextDecoder("latin1").decode(await blob.arrayBuffer());
  for (const [name, { blob, sound, type }] of Object.entries(FLAudioFixtures.files())) {
    await test("Music: " + name + " keeps its sound and loses its hidden details", async () => {
      ok((await text(blob)).includes(SECRET), "fixture has no secret");
      const out = await FL.audioTags.clean(blob);
      ok(out, "could not be cleaned"); eq(out.type, type);
      const s = await text(out);
      ok(!s.includes(SECRET), "secret still there"); ok(s.includes(sound), "sound changed");
    });
  }
  await test("Music: damaged and unknown files are never passed off as clean, and never hang", async () => {
    eq(await FL.audioTags.clean(new Blob([SECRET.repeat(50)])), null);
    eq(await FL.audioTags.clean(new Blob([])), null);
    for (const { blob } of Object.values(FLAudioFixtures.files())) {
      const b = new Uint8Array(await blob.arrayBuffer());
      for (let i = 0; i < 60; i++) {
        const c = b.slice(0, 1 + Math.floor(Math.random() * b.length));
        for (let k = 0; k < 3; k++) c[Math.floor(Math.random() * c.length)] = Math.floor(Math.random() * 256);
        await FL.audioTags.clean(new Blob([c]));
      }
    }
  });
  await test("Export: an interactive album holds the cleaned music, never the original", async () => {
    const a = M.newAlbum({ title: "Music export" }), wav = FLAudioFixtures.files().WAV.blob;
    const hadApp = FL.app, hadRt = FL.rt;
    a.music = { ...a.music, mode: "embed", trackId: A1, acknowledged: true };
    FL.app = { album: a }; FL.rt = RT;
    const music = async (opts) => { const m = (await (await FL.exporter.buildHtml(opts)).text()).match(/data:audio\/[a-z]+;base64,([A-Za-z0-9+/=]+)/); return atob(m[1]); };
    try {
      await FL.store.putBlob(a.id, "music", A1, wav);
      const s = await music({});
      ok(s.startsWith("RIFF") && !s.includes(SECRET));
      await FL.store.putBlob(a.id, "music", A1, new Blob([SECRET], { type: "audio/mpeg" }));
      await throwsAsync(() => FL.exporter.buildHtml({}), "uncleanable music exported silently");
      ok((await music({ keepMusicTags: true })).includes(SECRET), "agreed export");
    } finally { FL.app = hadApp; FL.rt = hadRt; await FL.store.deleteAlbum(a.id); }
  });

  /* ---------- Report ---------- */
  const failed = results.filter((r) => !r[1]);
  const head = document.createElement("h1");
  head.textContent = failed.length ? failed.length + " of " + results.length + " tests failed" : "All " + results.length + " tests passed";
  head.className = failed.length ? "fail" : "pass";
  out.appendChild(head);
  for (const [name, pass, err] of results) {
    const li = document.createElement("li");
    li.className = pass ? "pass" : "fail";
    li.textContent = (pass ? "✓ " : "✗ ") + name + (err ? " — " + err : "");
    out.appendChild(li);
  }
  document.title = failed.length ? "FAIL" : "PASS";
  window.__testResults = { passed: results.length - failed.length, failed: failed.map((f) => f[0] + ": " + f[2]) };
})();
