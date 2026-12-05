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
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("albums")) db.createObjectStore("albums", { keyPath: "id" });
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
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
      .map((r) => ({ id: r.id, title: typeof r.title === "string" ? r.title : "Untitled", updated: Number(r.updated) || 0, pages: Number(r.pages) || 0, cover: r.cover instanceof Blob ? r.cover : null }))
      .sort((a, b) => b.updated - a.updated);
  }
  async function loadAlbum(id) {
    const r = await tx("albums", "readonly", (s) => s.get(id));
    if (!r || typeof r.json !== "string") throw new Error("Album not found");
    return FL.model.sanitizeAlbum(JSON.parse(r.json));
  }
  function saveAlbum(album, cover) {
    album.updated = Date.now();
    const rec = { id: album.id, title: album.title, updated: album.updated, pages: album.pages.length, json: JSON.stringify(album) };
    return tx("albums", "readwrite", (s) => s.get(album.id)).then((old) => {
      rec.cover = cover || (old && old.cover) || null;
      return tx("albums", "readwrite", (s) => s.put(rec));
    });
  }
  async function deleteAlbum(id) {
    await tx("albums", "readwrite", (s) => s.delete(id));
    await tx("blobs", "readwrite", (s) => s.delete(IDBKeyRange.bound(id + "/", id + "/￿")));
  }
  const putBlob = (albumId, kind, id, blob) => tx("blobs", "readwrite", (s) => s.put(blob, key(albumId, kind, id)));
  const getBlob = (albumId, kind, id) => tx("blobs", "readonly", (s) => s.get(key(albumId, kind, id)));
  const deleteBlob = (albumId, kind, id) => tx("blobs", "readwrite", (s) => s.delete(key(albumId, kind, id)));

  async function estimate() {
    try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (_) { return null; }
  }
  async function persist() {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) { /* optional */ }
  }

  FL.store = { listAlbums, loadAlbum, saveAlbum, deleteAlbum, putBlob, getBlob, deleteBlob, estimate, persist };
})(window.FL);
