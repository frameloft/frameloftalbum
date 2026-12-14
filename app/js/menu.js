/* The desktop app's menu bar (macOS, Windows, Linux).
 * Built here with Tauri's menu API, which the default core permission already allows;
 * no shell commands or new permissions are involved. Every item only calls
 * FL.app.command(), the same path the toolbar and keyboard use.
 * Not used in a browser or on iPhone/iPad, which have no menu bar.
 */
"use strict";
(function (FL) {
  const api = () => {
    const t = window.__TAURI__;
    return t && t.menu && t.menu.Menu && !FL.isIOS() ? t.menu : null;
  };
  const isMac = () => /Mac/.test(navigator.platform || navigator.userAgent);
  let current = null;
  let building = null;
  let again = false;

  const run = (name, arg) => () => FL.app.command(name, arg);

  /** The File menu's items, as plain data (tested in tests/tests.js). */
  function fileItems(hasAlbum, recent) {
    return [
      { id: "new-album", text: "New Album…", accelerator: "CmdOrCtrl+N" },
      { id: "new-project", text: "New Project…", accelerator: "CmdOrCtrl+Shift+N" },
      { sep: true },
      { id: "open", text: "Open Album File…", accelerator: "CmdOrCtrl+O" },
      { sub: "Open Recent", items: recent.length
        ? [...recent.map((a) => ({ id: "recent", arg: a.id, text: FL.str(a.title, 60) || "Untitled album" })), { sep: true }, { id: "clear-recent", text: "Clear Menu" }]
        : [{ id: "none", text: "No Recent Albums", enabled: false }] },
      { id: "library", text: "All Projects", accelerator: "CmdOrCtrl+Shift+L" },
      { sep: true },
      { id: "save", text: "Save", accelerator: "CmdOrCtrl+S", enabled: hasAlbum },
      { id: "save-as", text: "Save As…", accelerator: "CmdOrCtrl+Shift+S", enabled: hasAlbum },
      { sep: true },
      { id: "export", text: "Export…", accelerator: "CmdOrCtrl+E", enabled: hasAlbum },
      { sep: true },
      { id: "backup-now", text: "Back Up Changed Albums Now" },
      { id: "backup-settings", text: "Automatic Backups…" },
    ];
  }

  async function toNative(m, items) {
    const out = [];
    for (const it of items) {
      if (it.sep) out.push(await m.PredefinedMenuItem.new({ item: "Separator" }));
      else if (it.sub) out.push(await m.Submenu.new({ text: it.sub, items: await toNative(m, it.items) }));
      else out.push(await m.MenuItem.new({ text: it.text, accelerator: it.accelerator, enabled: it.enabled !== false, action: run(it.id, it.arg) }));
    }
    return out;
  }
  const pre = (m, item, text) => m.PredefinedMenuItem.new(text ? { item, text } : { item });

  async function build() {
    const m = api();
    if (!m) return;
    const recent = await FL.library.recentAlbums();
    const subs = [];
    if (isMac()) {
      subs.push(await m.Submenu.new({ text: "Frameloft Digital Albums", items: [
        await pre(m, { About: null }), await pre(m, "Separator"), await pre(m, "Services"), await pre(m, "Separator"),
        await pre(m, "Hide"), await pre(m, "HideOthers"), await pre(m, "ShowAll"), await pre(m, "Separator"), await pre(m, "Quit"),
      ] }));
    }
    const file = await toNative(m, fileItems(Boolean(FL.app.album), recent));
    if (!isMac()) file.push(await pre(m, "Separator"), await pre(m, "Quit", "Exit"));
    subs.push(await m.Submenu.new({ text: "File", items: file }));
    // Edit keeps the system's own text editing (and its shortcuts) working in text boxes.
    subs.push(await m.Submenu.new({ text: "Edit", items: [
      await pre(m, "Undo"), await pre(m, "Redo"), await pre(m, "Separator"),
      await pre(m, "Cut"), await pre(m, "Copy"), await pre(m, "Paste"), await pre(m, "SelectAll"),
    ] }));
    subs.push(await m.Submenu.new({ text: "View", items: [await pre(m, "Fullscreen")] }));
    subs.push(await m.Submenu.new({ text: "Window", items: [await pre(m, "Minimize"), await pre(m, "Maximize"), await pre(m, "Separator"), await pre(m, "CloseWindow")] }));
    const menu = await m.Menu.new({ items: subs });
    await menu.setAsAppMenu();
    const old = current;
    current = menu;
    if (old && old.close) old.close().catch(() => {});
  }

  /** Rebuild the menu (recent albums, and Save/Export only while an album is open). */
  function refresh() {
    if (!api()) return;
    if (building) { again = true; return; }
    building = build().catch(() => { /* keep the previous menu */ }).finally(() => {
      building = null;
      if (again) { again = false; refresh(); }
    });
  }

  FL.menu = { install: refresh, refresh, fileItems };
})(window.FL);
