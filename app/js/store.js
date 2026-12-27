/* Local storage for albums (IndexedDB, private to this app on this device).
 * Albums auto-save here so nothing is lost if the window closes. Nothing leaves
 * the device unless the person exports or saves a file themselves.
 */
"use strict";
(function (FL) {
  const DB_NAME = "frameloft-digital-albums";
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2); // 2: projects
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("albums")) db.createObjectStore("albums", { keyPath: "id" });
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
        if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Storage is not available"));
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      const r = fn(s);
      if (r && "onsuccess" in r) r.onsuccess = () => { result = r.result; };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("Storage write was cancelled (the disk may be full)."));
    }));
  }

  const key = (albumId, kind, id) => albumId + "/" + kind + "/" + id;

  async function listAlbums() {
    const all = (await tx("albums", "readonly", (s) => s.getAll())) || [];
    return all
      .filter((r) => FL.isId(r.id))
      .map((r) => ({ id: r.id, title: FL.str(r.title, 120) || "Untitled album", updated: Number(r.updated) || 0, pages: Number(r.pages) || 0, project: FL.isId(r.project) ? r.project : "", cover: r.cover instanceof Blob ? r.cover : null }))
      .sort((a, b) => b.updated - a.updated);
  }
  async function loadAlbum(id) {
    const r = await tx("albums", "readonly", (s) => s.get(id));
    if (!r || typeof r.json !== "string") throw new Error("Album not found");
    return FL.model.sanitizeAlbum(JSON.parse(r.json));
  }
  /**
   * Save an album. The project it belongs to is kept with the album on this device,
   * not inside the album (album files moved to another device arrive without one).
   * project: an id, "" for none, or undefined to keep the current one.
   */
  function saveAlbum(album, cover, project) {
    album.updated = Date.now();
    const rec = { id: album.id, title: album.title, updated: album.updated, pages: album.pages.length, json: JSON.stringify(album) };
    return tx("albums", "readonly", (s) => s.get(album.id)).then((old) => {
      rec.cover = cover || (old && old.cover) || null;
      rec.project = project !== undefined ? (FL.isId(project) ? project : "") : (old && FL.isId(old.project) ? old.project : "");
      return tx("albums", "readwrite", (s) => s.put(rec));
    });
  }
  /** Change an album's name and/or project without opening it. */
  async function updateAlbum(id, changes) {
    const r = await tx("albums", "readonly", (s) => s.get(id));
    if (!r || typeof r.json !== "string") throw new Error("Album not found");
    if (changes.project !== undefined) r.project = FL.isId(changes.project) ? changes.project : "";
    if (changes.title !== undefined) {
      const album = FL.model.sanitizeAlbum(JSON.parse(r.json));
      album.title = FL.str(changes.title, 120).trim() || "Untitled album";
      album.updated = Date.now();
      r.json = JSON.stringify(album);
      r.title = album.title;
      r.updated = album.updated;
    }
    return tx("albums", "readwrite", (s) => s.put(r));
  }

  /* ---------- Projects: named groups of albums ---------- */
  async function listProjects() {
    const all = (await tx("projects", "readonly", (s) => s.getAll())) || [];
    return all
      .filter((p) => FL.isId(p.id))
      .map((p) => ({ id: p.id, name: FL.str(p.name, 80).trim() || "Untitled project", created: Number(p.created) || 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }
  function saveProject(project) {
    const rec = { id: FL.isId(project.id) ? project.id : FL.uid(), name: FL.str(project.name, 80).trim() || "Untitled project", created: Number(project.created) || Date.now() };
    return tx("projects", "readwrite", (s) => s.put(rec)).then(() => rec);
  }
  /** Delete a project. Its albums are kept and move to "No project". */
  async function deleteProject(id) {
    const albums = (await tx("albums", "readonly", (s) => s.getAll())) || [];
    for (const r of albums) if (r.project === id) { r.project = ""; await tx("albums", "readwrite", (s) => s.put(r)); }
    await tx("projects", "readwrite", (s) => s.delete(id));
  }
  async function deleteAlbum(id) {
    await tx("albums", "readwrite", (s) => s.delete(id));
    await tx("blobs", "readwrite", (s) => s.delete(IDBKeyRange.bound(id + "/", id + "/￿")));
  }
  const putBlob = (albumId, kind, id, blob) => tx("blobs", "readwrite", (s) => s.put(blob, key(albumId, kind, id)));
  const getBlob = (albumId, kind, id) => tx("blobs", "readonly", (s) => s.get(key(albumId, kind, id)));
  const deleteBlob = (albumId, kind, id) => tx("blobs", "readwrite", (s) => s.delete(key(albumId, kind, id)));

  /* ---------- Opening album files ----------
   * An opened file's photos are stored before its album record, so an interrupted one
   * leaves photos that no album lists. Each import is noted here until it has finished. */
  const IMPORTS_KEY = "fl-imports";
  const ABANDONED_MS = 60 * 60 * 1000; // an import in another window may still be running
  function readImports() {
    const out = Object.create(null);
    try {
      const v = JSON.parse(localStorage.getItem(IMPORTS_KEY) || "{}");
      if (v && typeof v === "object") for (const [id, t] of Object.entries(v)) if (FL.isId(id) && Number.isFinite(t)) out[id] = t;
    } catch (_) { /* none */ }
    return out;
  }
  function noteImport(id, time) {
    const all = readImports();
    if (time) all[id] = time; else delete all[id];
    try { localStorage.setItem(IMPORTS_KEY, JSON.stringify(all)); } catch (_) { /* private mode */ }
  }
  /** Run an import into album `id`. If it fails, everything it stored is removed again. */
  async function importing(id, fn) {
    noteImport(id, Date.now());
    try {
      const result = await fn();
      noteImport(id, 0);
      return result;
    } catch (e) {
      // If this fails too, the note stays and the next start tries again.
      try { await deleteAlbum(id); noteImport(id, 0); } catch (_) { /* see above */ }
      throw e;
    }
  }
  /** At start: remove what an import left behind when the app closed in the middle of it. */
  async function cleanUpImports(now = Date.now()) {
    const all = readImports();
    for (const id of Object.keys(all)) {
      if (now - all[id] < ABANDONED_MS) continue;
      if (!(await tx("albums", "readonly", (s) => s.get(id)))) await deleteAlbum(id);
      noteImport(id, 0);
    }
  }

  async function estimate() {
    try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (_) { return null; }
  }
  async function persist() {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) { /* optional */ }
  }

  FL.store = { listAlbums, loadAlbum, saveAlbum, updateAlbum, deleteAlbum, listProjects, saveProject, deleteProject, putBlob, getBlob, deleteBlob, importing, cleanUpImports, estimate, persist };
})(window.FL);
