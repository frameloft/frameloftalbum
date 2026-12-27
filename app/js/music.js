/* Music: embed a track in the album, or play music from the person's own music
 * player while the album is shown. Includes the music-licence warning.
 */
"use strict";
(function (FL) {
  const { h, icon, modal, toast } = FL;
  const app = () => FL.app;
  const MAX_AUDIO = 80 * 1024 * 1024;
  const ACCEPT = "audio/mpeg,audio/mp4,audio/aac,audio/x-m4a,audio/wav,audio/x-wav,audio/ogg,audio/flac,.mp3,.m4a,.aac,.wav,.ogg,.oga,.flac";

  const USES = {
    personal: { label: "Personal viewing only", hint: "At home, with family and friends, on your own devices." },
    web: { label: "Sharing on the web", hint: "A website, blog, social media, or a public link." },
    commercial: { label: "Commercial use", hint: "For clients, sale, advertising, or a business." },
  };

  /**
   * The licence warning. Personal use: any music the person owns may be used.
   * Web or commercial: the music must be non-proprietary (royalty-free, public
   * domain, suitable Creative Commons, or properly licensed). Returns the chosen use or null.
   */
  async function licenceDialog(currentUse, context) {
    let use = currentUse || "personal";
    const confirmBox = h("input", { type: "checkbox" });
    const confirmText = h("span");
    const notice = h("div", { class: "notice" });
    const options = h("div", { class: "use-pick" });
    const okBtnRef = { el: null };
    function update() {
      FL.clear(notice);
      if (use === "personal") {
        notice.classList.remove("warn");
        notice.append(icon("info", 16), h("div", {},
          h("b", { text: "Any music is fine for personal viewing." }),
          h("p", { text: "You can use songs you own for albums you watch privately with family and friends. Please don't upload or share these albums publicly: most commercial songs are copyrighted, and platforms may mute or remove them." })));
        confirmText.textContent = "I will only use this album privately.";
      } else {
        notice.classList.add("warn");
        notice.append(icon("warn", 16), h("div", {},
          h("b", { text: "Use non-proprietary music only." }),
          h("p", { text: use === "web"
            ? "For albums shared on a website or social media, the music must be royalty-free, public domain, Creative Commons (with a licence that allows this use, credited as required), or music you have a licence for."
            : "For commercial use, the music must be royalty-free with a commercial licence, public domain, or licensed to you for this purpose. Keep a copy of the licence." }),
          h("p", { class: "faint", text: "Free sources include YouTube Audio Library, Free Music Archive and Pixabay Music — always check each track's licence." })));
        confirmText.textContent = "I confirm this music is royalty-free, public domain, or licensed for " + (use === "web" ? "web sharing" : "commercial use") + ".";
      }
      confirmBox.checked = false;
      if (okBtnRef.el) okBtnRef.el.disabled = true;
    }
    const btns = Object.entries(USES).map(([id, u]) => {
      const b = h("button", { class: ["use", id === use ? "active" : ""], on: { click: () => { use = id; btns.forEach((x) => x.classList.toggle("active", x === b)); update(); } } },
        h("b", { text: u.label }), h("small", { class: "muted", text: u.hint }));
      return b;
    });
    options.append(...btns);
    confirmBox.addEventListener("change", () => { if (okBtnRef.el) okBtnRef.el.disabled = !confirmBox.checked; });
    update();
    const result = await modal("About music and copyright", [
      context ? h("p", { class: "muted", text: context }) : null,
      h("div", { class: "field" }, h("span", { class: "label", text: "How will this album be used?" }), options),
      notice,
      h("label", { class: "check strong" }, confirmBox, confirmText),
    ], [
      { label: "Cancel", value: null },
      { label: "Continue", value: "ok", kind: "primary", check: () => confirmBox.checked },
    ], { wide: true, icon: "music", sticky: true, onOpen: (box, b) => { okBtnRef.el = b[1]; b[1].disabled = true; } });
    return result ? use : null;
  }

  async function chooseTrack() {
    const [file] = await FL.pickFiles(ACCEPT, false);
    if (!file) return;
    if (!file.type.startsWith("audio/") && !/\.(mp3|m4a|aac|wav|ogg|oga|flac)$/i.test(file.name)) { toast("That is not an audio file.", "error"); return; }
    if (file.size > MAX_AUDIO) { toast("That music file is too large (limit " + FL.formatBytes(MAX_AUDIO) + ").", "error"); return; }
    const use = await licenceDialog(app().album.music.use, "You're adding “" + file.name + "” to this album.");
    if (!use) return;
    // Check it really is playable audio before keeping it.
    const ok = await canPlay(file);
    if (!ok) { toast("This music file can't be played on this device. Try MP3 or M4A.", "error", 5000); return; }
    const a = app().album;
    const id = FL.uid();
    const blob = new Blob([await file.arrayBuffer()], { type: file.type || "audio/mpeg" });
    await FL.store.putBlob(a.id, "music", id, blob);
    app().change((al) => {
      al.music.mode = "embed";
      al.music.trackId = id;
      al.music.trackName = FL.str(file.name, 120);
      al.music.use = use;
      al.music.acknowledged = true;
    }, { pages: [] });
    toast("Music added.", "success");
  }
  function canPlay(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const el = new Audio();
      const done = (v) => { clearTimeout(t); URL.revokeObjectURL(url); el.removeAttribute("src"); resolve(v); };
      const t = setTimeout(() => done(false), 8000);
      el.addEventListener("loadedmetadata", () => done(Number.isFinite(el.duration) && el.duration > 0), { once: true });
      el.addEventListener("error", () => done(false), { once: true });
      el.preload = "metadata";
      el.src = url;
    });
  }

  let preview = null;
  async function togglePreview(btn) {
    if (preview) { preview.stop(); preview = null; btn.replaceChildren(icon("play", 14), "Preview"); return; }
    const a = app().album;
    const b = await FL.store.getBlob(a.id, "music", a.music.trackId);
    if (!(b instanceof Blob)) { toast("The music file is missing. Please choose it again.", "error"); return; }
    const url = URL.createObjectURL(b);
    preview = new (FL.rt.Music)(url, { volume: a.music.volume, fadeIn: 0.5, loop: false });
    preview.start();
    btn.replaceChildren(icon("pause", 14), "Stop");
    const stop = preview.stop.bind(preview);
    preview.stop = () => { stop(); URL.revokeObjectURL(url); };
  }

  function panel(body) {
    const a = app().album;
    const m = a.music;
    const { group, slider, check, seg } = FL.inspector.helpers;
    const pick = seg([["none", "No music"], ["embed", "Add a music file"], ["external", "My music player"]], m.mode, async (v) => {
      if (v === "embed" && !m.trackId) { await chooseTrack(); FL.inspector.refresh(); return; }
      app().change((al) => { al.music.mode = v; }, { pages: [] });
    });
    body.append(group("Music", pick));
    if (m.mode === "none") {
      body.append(h("p", { class: "hint pad", text: "Add a song that plays with the album and is saved inside videos and interactive albums — or choose “My music player” to play music from Apple Music, Spotify or any player while the album is shown." }));
    } else if (m.mode === "external") {
      body.append(group("Using your own music player",
        h("p", { class: "hint", text: "No music is saved in the album. When you press Present, start your music in Apple Music, Spotify or another player, then begin the album. Interactive albums you export will show the same reminder." }),
        h("p", { class: "hint", text: "Tip: set the album's time per page in the Album panel to match the song's length." })));
    } else {
      const prev = h("button", { on: { click: () => togglePreview(prev) } }, icon("play", 14), "Preview");
      body.append(
        group("Track",
          h("div", { class: "track" }, icon("music", 16), h("span", { class: "name", text: m.trackName || "Music" })),
          h("div", { class: "row wrap" }, prev,
            h("button", { on: { click: async () => { await chooseTrack(); FL.inspector.refresh(); } } }, "Replace…"),
            h("button", { class: "danger-text", on: { click: () => app().change((al) => { al.music.mode = "none"; al.music.trackId = ""; al.music.trackName = ""; }, { pages: [] }) } }, "Remove"))),
        group("Playback",
          slider("Volume", m.volume, 0, 1, 0.01, (v) => Math.round(v * 100) + "%", (v) => app().change((al) => { al.music.volume = v; }, { merge: "vol", pages: [], inspector: false })),
          slider("Fade in", m.fadeIn, 0, 10, 0.5, (v) => v + " s", (v) => app().change((al) => { al.music.fadeIn = v; }, { merge: "fin", pages: [], inspector: false })),
          slider("Fade out at the end", m.fadeOut, 0, 10, 0.5, (v) => v + " s", (v) => app().change((al) => { al.music.fadeOut = v; }, { merge: "fout", pages: [], inspector: false })),
          check("Repeat the song if the album is longer", m.loop, (v) => app().change((al) => { al.music.loop = v; }, { pages: [], inspector: false }))),
        group("Licence",
          h("div", { class: ["notice", m.use === "personal" ? "" : "warn"] }, icon(m.use === "personal" ? "info" : "warn", 16),
            h("div", {}, h("b", { text: USES[m.use].label }),
              h("p", { text: m.use === "personal" ? "Fine for private viewing. Exports for the web will ask you to confirm the music is non-proprietary." : "You confirmed this music is non-proprietary or licensed for this use." }))),
          h("button", { class: "ghost", on: { click: async () => {
            const use = await licenceDialog(m.use);
            if (use) app().change((al) => { al.music.use = use; al.music.acknowledged = true; }, { pages: [] });
          } } }, "Change intended use…")));
    }
  }

  /**
   * Called before any export that contains embedded music. Web embeds always need
   * non-proprietary music. Returns true to go ahead.
   */
  async function checkBeforeExport(kind) {
    const m = app().album.music;
    if (m.mode !== "embed") return true;
    const needsPublic = kind === "embed";
    if (needsPublic && m.use === "personal") {
      const use = await licenceDialog("web", "Website embeds are public, so the music must be non-proprietary.");
      if (!use) return false;
      if (use === "personal") { toast("Remove the music or confirm it is non-proprietary to embed this album on a website.", "error", 6000); return false; }
      app().change((al) => { al.music.use = use; al.music.acknowledged = true; }, { pages: [] });
      return true;
    }
    if (!m.acknowledged) return Boolean(await licenceDialog(m.use));
    return true;
  }

  async function trackBlob() {
    const a = app().album;
    if (a.music.mode !== "embed" || !a.music.trackId) return null;
    const b = await FL.store.getBlob(a.id, "music", a.music.trackId);
    return b instanceof Blob ? b : null;
  }

  /**
   * The music as it goes into a shared web album: the sound without the file's hidden
   * details. keepTags is true only when the person agreed to it in checkTags().
   */
  async function trackToShare(keepTags) {
    const b = await trackBlob();
    if (!b || keepTags) return b;
    const clean = await FL.audioTags.clean(b);
    if (!clean) throw new Error("the music file's hidden details could not be removed");
    return clean;
  }
  /** Before a web export: "clean", "keep" (can't be cleaned, but the person agreed) or "" to stop. */
  async function checkTags() {
    const b = await trackBlob();
    if (!b || (await FL.audioTags.clean(b))) return "clean";
    const go = await FL.confirmDialog("Hidden details in the music", "Music files can hold hidden details, such as names, comments or the buyer's email. They could not be removed from “" + app().album.music.trackName + "”, so anyone who gets this album could read them. To avoid this, cancel and use an MP3 or WAV version of the song.", "Include anyway", "danger");
    return go ? "keep" : "";
  }

  FL.music = { panel, licenceDialog, checkBeforeExport, trackBlob, trackToShare, checkTags, USES };
})(window.FL);
