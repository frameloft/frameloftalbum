/* Automatic backups (desktop app).
 * Albums live in this app's private storage. With backups on, every album that changed
 * is also written as a .flalbum file into one folder the person chose (iCloud Drive,
 * Dropbox, an external disk…). The desktop shell does the writing and accepts only a
 * plain file name inside that folder (src-tauri/src/backup.rs). To restore an album,
 * open its backup with File ▸ Open Album File.
 */
"use strict";
(function (FL) {
  const { h, icon, toast, modal } = FL;
  const core = () => {
    const t = window.__TAURI__;
    return t && t.core && t.core.invoke && !FL.isIOS() ? t.core : null;
  };
  const available = () => Boolean(core());
  const EVERY_MS = 10 * 60 * 1000;
  const DONE_KEY = "fl-backed-up";

  let folder = ""; // the chosen folder's path, or "" when backups are off
  let checked = false;
  let running = false;
  let again = false;
  let lastRun = 0;
  let lastError = "";
  let warned = false;

  /* ---------- Pure helpers (tested) ---------- */
  /** The backup file name for an album: its name plus a short id, so names never clash. */
  function fileName(album) {
    return FL.safeFileName(album.title, "Album") + " (" + String(album.id).slice(0, 6) + ").flalbum";
  }
  /** Albums changed since their last backup. done: { albumId: updated time backed up }. */
  function due(albums, done) {
    return albums.filter((a) => !(typeof done[a.id] === "number" && done[a.id] >= a.updated));
  }
  function readDone() {
    const out = Object.create(null);
    try {
      const v = JSON.parse(localStorage.getItem(DONE_KEY) || "{}");
      if (v && typeof v === "object") for (const [k, t] of Object.entries(v)) if (FL.isId(k) && Number.isFinite(t)) out[k] = t;
    } catch (_) { /* start fresh */ }
    return out;
  }
  function writeDone(done) {
    try { localStorage.setItem(DONE_KEY, JSON.stringify(done)); } catch (_) { /* private mode */ }
  }

  /* ---------- Shell calls ---------- */
  async function refreshFolder() {
    if (!available()) return "";
    try { folder = (await core().invoke("backup_folder")) || ""; } catch (_) { folder = ""; }
    checked = true;
    return folder;
  }
  const errText = (e) => (typeof e === "string" ? e : e && e.message ? e.message : "unknown error");

  /** Back up every album that changed (or all of them). */
  async function run(opts = {}) {
    if (!available()) return;
    if (running) { again = true; return; }
    if (!checked || opts.manual) await refreshFolder();
    if (!folder) return;
    running = true;
    let ok = 0, failed = 0;
    try {
      if (FL.app.album) await FL.app.saveNow();
      const albums = await FL.store.listAlbums();
      const done = readDone();
      for (const al of opts.all ? albums : due(albums, done)) {
        try {
          const album = await FL.store.loadAlbum(al.id);
          const zip = await FL.exporter.packAlbum(album);
          const bytes = new Uint8Array(await zip.arrayBuffer());
          await core().invoke("backup_write", bytes, { headers: { "x-backup-name": encodeURIComponent(fileName(al)) } });
          done[al.id] = al.updated;
          writeDone(done);
          ok++;
        } catch (e) {
          failed++;
          lastError = errText(e);
        }
      }
      lastRun = Date.now();
      if (!failed) lastError = "";
    } finally {
      running = false;
      if (opts.manual) {
        if (failed) toast("Backed up " + ok + ", " + failed + " failed: " + lastError, "error", 7000);
        else toast(ok ? "Backed up " + ok + (ok === 1 ? " album." : " albums.") : "All albums are already backed up.", "success");
      } else if (failed && !warned) {
        warned = true; // say it once per session, not every ten minutes
        toast("Album backup failed: " + lastError + " Check Backups in All projects.", "error", 8000);
      }
      if (FL.library && FL.library.refreshBackup) FL.library.refreshBackup();
      if (again) { again = false; setTimeout(run, 1000); }
    }
  }

  /* ---------- Settings ---------- */
  function statusText() {
    if (!folder) return "Off";
    const name = folder.split(/[\\/]/).filter(Boolean).pop() || folder;
    return "On · " + name + (lastError ? " · last backup failed" : "");
  }
  async function settings() {
    if (!available()) return;
    await refreshFolder();
    const body = folder
      ? [h("p", {}, "Every album that changes is saved as an album file in:"),
        h("p", { class: "backup-path", text: folder }),
        h("p", { class: "faint", text: (lastRun ? "Last checked " + new Date(lastRun).toLocaleTimeString() + ". " : "") + (lastError ? "Last problem: " + lastError : "Backups run when you leave an album, when the app starts and every 10 minutes while you work.") }),
        h("p", { class: "faint", text: "To restore an album, use File ▸ Open Album File and pick its backup. Backups of deleted or renamed albums stay in the folder until you remove them." })]
      : [h("p", {}, "Albums are kept inside this app on this computer. If the app is reset or the computer is lost, they are lost too."),
        h("p", {}, "Choose a folder, ideally in iCloud Drive, Dropbox, OneDrive or on an external disk, and every album will be saved there automatically as an album file you can open on any device.")];
    const buttons = folder
      ? [{ label: "Turn off", value: "off" }, { label: "Change folder…", value: "choose" }, { label: "Back up all now", value: "now", kind: "primary" }]
      : [{ label: "Not now", value: false }, { label: "Choose folder…", value: "choose", kind: "primary" }];
    const r = await modal("Automatic backups", body, buttons, { icon: "save" });
    if (r === "choose") {
      try {
        const chosen = await core().invoke("backup_choose_folder");
        if (!chosen) return;
        folder = chosen;
        writeDone(Object.create(null)); // a new folder gets a full set
        toast("Backups are on. Saving your albums now…", "success");
        run({ manual: true, all: true });
      } catch (e) { toast(errText(e), "error", 6000); }
    } else if (r === "now") {
      run({ manual: true, all: true });
    } else if (r === "off") {
      try { await core().invoke("backup_turn_off"); folder = ""; toast("Backups are off. Existing backups were left in the folder."); } catch (e) { toast(errText(e), "error"); }
    }
    if (FL.library && FL.library.refreshBackup) FL.library.refreshBackup();
  }

  /** Start: catch up shortly after launch, then every 10 minutes while the app is open. */
  function start() {
    if (!available()) return;
    setTimeout(() => run(), 15000);
    setInterval(() => run(), EVERY_MS);
  }

  FL.backup = { available, run, settings, start, statusText, refreshFolder, fileName, due, isOn: () => Boolean(folder) };
})(window.FL);
