/* All projects: every album on this device, organised into named projects.
 * A project is a named group of albums; an album belongs to one project or none.
 * Albums and projects live only in this app's private storage (FL.store).
 */
"use strict";
(function (FL) {
  const { h, icon, clear, toast, modal } = FL;
  const app = () => FL.app;

  /* ---------- Pure helpers (tested in tests/tests.js) ---------- */
  const VIEWS = ["all", "recent", "none"];
  /** The view to show: "all", "recent", "none" (albums in no project) or a project id. */
  function cleanView(v, projects) {
    if (VIEWS.includes(v)) return v;
    return FL.isId(v) && projects.some((p) => p.id === v) ? v : "all";
  }
  /** Group albums by project. Albums whose project no longer exists count as "none". */
  function groupAlbums(albums, projects) {
    const known = new Set(projects.map((p) => p.id));
    const by = new Map(projects.map((p) => [p.id, []]));
    const none = [];
    for (const a of albums) (known.has(a.project) ? by.get(a.project) : none).push(a);
    return { by, none };
  }
  const MAX_RECENT = 10;
  /** Most recently opened album ids, newest first, without duplicates. */
  function pushRecent(list, id) {
    return [id, ...list.filter((x) => x !== id)].filter(FL.isId).slice(0, MAX_RECENT);
  }
  function readRecent() {
    try {
      const v = JSON.parse(localStorage.getItem("fl-recent") || "[]");
      return Array.isArray(v) ? v.filter(FL.isId).slice(0, MAX_RECENT) : [];
    } catch (_) { return []; }
  }
  function writeRecent(list) {
    try { localStorage.setItem("fl-recent", JSON.stringify(list)); } catch (_) { /* private mode */ }
  }
  function noteOpened(id) { writeRecent(pushRecent(readRecent(), id)); }
  function clearRecent() { writeRecent([]); }
  /** Recent albums that still exist, newest first. */
  async function recentAlbums() {
    const albums = await FL.store.listAlbums().catch(() => []);
    const byId = new Map(albums.map((a) => [a.id, a]));
    return readRecent().map((id) => byId.get(id)).filter(Boolean);
  }

  /* ---------- Window ---------- */
  let view = "all";
  try { view = localStorage.getItem("fl-lib-view") || "all"; } catch (_) { /* ignore */ }
  const coverUrls = [];

  async function show(nextView) {
    if (app().album) await app().saveNow();
    app().album = null;
    document.getElementById("workspace").hidden = true;
    document.title = "All projects — Frameloft Digital Albums";
    const lib = document.getElementById("library");
    lib.hidden = false;
    const [albums, projects] = await Promise.all([FL.store.listAlbums().catch(() => []), FL.store.listProjects().catch(() => [])]);
    view = cleanView(nextView !== undefined ? nextView : view, projects);
    try { localStorage.setItem("fl-lib-view", view); } catch (_) { /* ignore */ }
    coverUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const { by, none } = groupAlbums(albums, projects);
    const recent = readRecent().map((id) => albums.find((a) => a.id === id)).filter(Boolean);
    const project = projects.find((p) => p.id === view);

    clear(lib).append(
      h("div", { class: "lib-head" },
        h("div", { class: "lib-brand" }, h("span", { class: "plate-mark big" }, icon("book", 26)),
          h("div", {}, h("h1", { text: "All projects" }), h("p", { class: "muted", text: "Every album on this device, organised into projects. Drag an album onto a project to move it." }))),
        h("div", { class: "lib-actions" },
          backupPill(),
          h("button", { on: { click: () => openFile() } }, icon("folder"), "Open album file…"),
          h("button", { on: { click: () => newProject() } }, icon("plus"), "New project"),
          h("button", { class: "primary", on: { click: () => newAlbum() } }, icon("plus"), "New album"))),
      h("div", { class: "lib-body" },
        h("nav", { class: "lib-nav", "aria-label": "Projects" },
          navItem("all", "All albums", "layout", albums.length),
          navItem("recent", "Recent", "undo", recent.length),
          navItem("none", "No project", "book", none.length),
          h("div", { class: "section-title", text: "Projects" }),
          projects.length ? projects.map((p) => navItem(p.id, p.name, "folder", by.get(p.id).length)) : h("p", { class: "faint lib-nav-empty", text: "No projects yet." }),
          h("button", { class: "ghost lib-nav-add", on: { click: () => newProject() } }, icon("plus"), "New project")),
        h("div", { class: "lib-main" }, mainArea())));
    if (FL.menu) FL.menu.refresh();
    if (FL.backup) FL.backup.run(); // back up what changed in the album just closed

    function mainArea() {
      if (view === "all") {
        if (!albums.length) return empty("No albums yet.", "Create your first album");
        return [
          ...projects.filter((p) => by.get(p.id).length).map((p) => section(p.name, by.get(p.id), p)),
          none.length ? section(projects.length ? "No project" : "Albums", none) : null,
        ];
      }
      if (view === "recent") return recent.length ? section("Recently opened", recent) : empty("Albums you open appear here.");
      if (view === "none") return none.length ? section("No project", none) : empty("Every album is in a project.");
      return [
        h("div", { class: "lib-project-head" },
          h("h2", { text: project.name }),
          h("span", { class: "faint", text: by.get(project.id).length + (by.get(project.id).length === 1 ? " album" : " albums") }),
          h("span", { class: "grow" }),
          h("button", { class: "ghost", on: { click: () => renameProject(project) } }, "Rename"),
          h("button", { class: "ghost danger-text", on: { click: () => deleteProject(project, by.get(project.id).length) } }, icon("trash"), "Delete project")),
        by.get(project.id).length ? grid(by.get(project.id)) : empty("No albums in this project yet.", "New album in “" + project.name + "”"),
      ];
    }
    function navItem(id, label, ic, count) {
      const active = view === id;
      const el = h("button", { class: ["lib-nav-item", active ? "active" : ""], "aria-current": active ? "page" : undefined, on: {
        click: () => show(id),
        dragover: (e) => { if (canDropOn(id) && e.dataTransfer.types.includes("application/x-fl-album")) { e.preventDefault(); el.classList.add("drop"); } },
        dragleave: () => el.classList.remove("drop"),
        drop: (e) => {
          el.classList.remove("drop");
          const albumId = e.dataTransfer.getData("application/x-fl-album");
          if (!FL.isId(albumId) || !canDropOn(id)) return;
          e.preventDefault();
          moveAlbum(albumId, id === "none" ? "" : id);
        },
      } }, icon(ic, 15), h("span", { class: "label", text: label }), h("span", { class: "count", text: String(count) }));
      return el;
    }
    function section(title, list, p) {
      return h("section", { class: "lib-section" },
        h("div", { class: "section-title" }, p ? h("button", { class: "link", on: { click: () => show(p.id) } }, title) : title, h("span", { class: "faint", text: " · " + list.length })),
        grid(list));
    }
    function grid(list) { return h("div", { class: "lib-grid" }, list.map((al) => card(al, projects))); }
    function empty(text, action) {
      return h("div", { class: "lib-empty" }, h("p", { text }), action ? h("button", { class: "primary", on: { click: () => newAlbum() } }, icon("plus"), action) : null);
    }
  }
  /* ---------- Backup status (desktop app) ---------- */
  let pill = null;
  function backupPill() {
    if (!FL.backup || !FL.backup.available()) return null;
    pill = h("button", { class: "backup-pill", title: "Automatic backups of every album to a folder you choose", on: { click: () => FL.backup.settings() } });
    refreshBackup();
    FL.backup.refreshFolder().then(refreshBackup);
    return pill;
  }
  function refreshBackup() {
    if (!pill) return;
    FL.clear(pill).append(icon("save"), "Backups: " + FL.backup.statusText());
    pill.classList.toggle("off", !FL.backup.isOn());
  }

  const canDropOn = (id) => id === "none" || FL.isId(id);

  function card(al, projects) {
    let img;
    if (al.cover) { const u = URL.createObjectURL(al.cover); coverUrls.push(u); img = h("img", { alt: "", src: u }); }
    else img = h("div", { class: "nocover" }, icon("book", 28));
    const proj = projects.find((p) => p.id === al.project);
    const open = () => app().openAlbum(al.id);
    return h("div", { class: "lib-card", tabindex: "0", role: "button", draggable: "true", "aria-label": "Open " + al.title, on: {
      click: open,
      keydown: (e) => { if (e.key === "Enter") open(); },
      dragstart: (e) => { e.dataTransfer.setData("application/x-fl-album", al.id); e.dataTransfer.effectAllowed = "move"; },
    } },
      h("div", { class: "cover" }, img),
      h("div", { class: "meta" },
        h("div", { class: "name", text: al.title }),
        h("div", { class: "faint", text: (proj ? proj.name + " · " : "") + al.pages + (al.pages === 1 ? " page · " : " pages · ") + new Date(al.updated).toLocaleDateString() })),
      h("button", { class: "ghost icon more", title: "Rename, move or delete", "aria-label": "Options for " + al.title, on: { click: (e) => { e.stopPropagation(); albumOptions(al, projects); } } }, icon("settings")));
  }

  /* ---------- Dialogs ---------- */
  function projectSelect(projects, current) {
    return h("select", {}, h("option", { value: "", text: "No project", selected: !current }),
      projects.map((p) => h("option", { value: p.id, text: p.name, selected: p.id === current })));
  }
  async function askName(title, label, value, okLabel) {
    const input = h("input", { type: "text", maxlength: "80", value, placeholder: label });
    const name = () => FL.str(input.value, 80).trim();
    const ok = await modal(title, [h("label", { class: "field" }, h("span", { text: label }), input)],
      [{ label: "Cancel", value: false }, { label: okLabel, value: true, kind: "primary", check: () => Boolean(name()) }], { icon: "folder",
        onOpen: (box, btns, close) => { input.select(); input.addEventListener("keydown", (e) => { if (e.key === "Enter" && name()) { e.preventDefault(); close(true); } }); } });
    return ok ? name() : null;
  }
  async function newProject() {
    const name = await askName("New project", "Project name", "", "Create project");
    if (!name) return null;
    const p = await FL.store.saveProject({ name });
    toast("Project “" + p.name + "” created.", "success");
    await show(p.id);
    return p;
  }
  async function renameProject(p) {
    const name = await askName("Rename project", "Project name", p.name, "Rename");
    if (!name) return;
    await FL.store.saveProject({ ...p, name });
    show(p.id);
  }
  async function deleteProject(p, count) {
    const msg = count ? "The " + count + (count === 1 ? " album" : " albums") + " in it are kept and moved to “No project”." : "It has no albums.";
    if (!(await FL.confirmDialog("Delete project “" + p.name + "”?", msg, "Delete project", "danger"))) return;
    await FL.store.deleteProject(p.id);
    show("all");
  }
  async function moveAlbum(albumId, projectId) {
    await FL.store.updateAlbum(albumId, { project: projectId });
    show();
  }
  async function albumOptions(al, projects) {
    const title = h("input", { type: "text", maxlength: "120", value: al.title });
    const sel = projectSelect(projects, al.project);
    const r = await modal("Album", [
      h("label", { class: "field" }, h("span", { text: "Name" }), title),
      h("label", { class: "field" }, h("span", { text: "Project" }), sel),
    ], [{ label: "Delete album…", value: "delete", kind: "danger" }, { label: "Cancel", value: false }, { label: "Save", value: "save", kind: "primary" }], { icon: "book" });
    if (r === "save") {
      await FL.store.updateAlbum(al.id, { title: title.value, project: sel.value });
      show();
    } else if (r === "delete") {
      if (await FL.confirmDialog("Delete album?", "“" + al.title + "” and its photos will be removed from this device. Photo files on your disk are not touched. This cannot be undone.", "Delete", "danger")) {
        await FL.store.deleteAlbum(al.id);
        writeRecent(readRecent().filter((x) => x !== al.id));
        show();
        if (FL.menu) FL.menu.refresh();
      }
    }
  }

  /** New album dialog. The project defaults to the one being viewed (or the open album's). */
  async function newAlbum() {
    const M = FL.model;
    const projects = await FL.store.listProjects().catch(() => []);
    let current = FL.isId(view) ? view : "";
    if (app().album) {
      const mine = (await FL.store.listAlbums().catch(() => [])).find((a) => a.id === app().album.id);
      if (mine) current = mine.project;
    }
    let aspect = "landscape-3-2", display = "spread";
    const title = h("input", { type: "text", maxlength: "120", value: "My album", placeholder: "Album name" });
    const sel = projectSelect(projects, current);
    const shapeBtns = Object.entries(M.ASPECTS).map(([id, a]) => {
      const box = h("span", { class: "shape-box" });
      const s = 46 / Math.max(a.w, a.h);
      box.style.width = Math.round(a.w * s) + "px";
      box.style.height = Math.round(a.h * s) + "px";
      const b = h("button", { class: id === aspect ? "active" : "", on: { click: () => { aspect = id; shapeBtns.forEach((x) => x.classList.toggle("active", x === b)); } } }, box, h("span", { text: a.label }));
      return b;
    });
    const dispBtns = [["spread", "Book spreads", "Two pages side by side; pages turn like a real album."], ["single", "Single pages", "One page at a time; best for TV and phones."]].map(([id, label, hint]) => {
      const b = h("button", { class: ["disp", id === display ? "active" : ""], on: { click: () => { display = id; dispBtns.forEach((x) => x.classList.toggle("active", x === b)); } } }, h("b", { text: label }), h("small", { class: "muted", text: hint }));
      return b;
    });
    const ok = await modal("New album", [
      h("div", { class: "row2" },
        h("label", { class: "field" }, h("span", { text: "Name" }), title),
        h("label", { class: "field" }, h("span", { text: "Project" }), sel)),
      h("div", { class: "field" }, h("span", { class: "label", text: "Page shape" }), h("div", { class: "shape-pick" }, shapeBtns)),
      h("div", { class: "field" }, h("span", { class: "label", text: "How it is shown" }), h("div", { class: "disp-pick" }, dispBtns)),
      h("p", { class: "faint", text: "You can change all of this later. Make projects in All projects." }),
    ], [{ label: "Cancel", value: false }, { label: "Create album", value: true, kind: "primary" }], { wide: true, icon: "book" });
    if (!ok) return;
    if (app().album) await app().saveNow();
    const album = M.newAlbum({ title: title.value, aspect, display });
    await FL.store.saveAlbum(album, null, sel.value);
    await app().openAlbum(album.id);
    toast("Album created. Add photos to begin.", "success");
  }

  /** Open a .flalbum file. It is added to the project being viewed, if any. */
  async function openFile() {
    const [file] = await FL.pickFiles(".flalbum,application/zip", false);
    if (!file) return;
    try {
      if (app().album) await app().saveNow();
      const id = await FL.exporter.importProject(file, !app().album && FL.isId(view) ? view : "");
      await app().openAlbum(id);
      toast("Album opened.", "success");
    } catch (e) {
      toast(e && e.message ? e.message : "That file could not be opened.", "error", 5000);
    }
  }

  FL.library = { show, newAlbum, newProject, openFile, refreshBackup, noteOpened, clearRecent, recentAlbums, cleanView, groupAlbums, pushRecent, askName };
})(window.FL);
