# Changelog

## 1.3.1 — 2026-12-27

- **Large backups open again.** The desktop app refused album files over 512 MB, even though it saves and backs up albums of up to 4 GB. It now opens any album file it can write, reading large ones in pieces.
- **Opened album files keep their photos.** In the Linux app, and possibly on Mac and iPhone, photos from an opened album file could come back blank, and each one took up as much disk space as the whole file. Each photo is now stored on its own.
- **Private music details stay private.** Interactive albums and website embeds used to contain the original music file with its hidden tags (names, comments, cover pictures, and in some shops' files the buyer's details). These are now removed without changing the sound. If a file can't be cleaned, the app says so and asks first.
- **Safer album files.** A crafted album file could list the same photo thousands of times and fill the disk; such files are now refused. If opening an album file fails or is interrupted, everything it had stored is removed.
- **Mac downloads.** The Mac app now has an ad-hoc signature, so macOS no longer calls a download “damaged”, and the first-time instructions match current macOS (System Settings → Privacy & Security → Open Anyway).

## 1.3.0 — 2026-12-14

- **Automatic backups** (desktop app). Choose a folder once (ideally in iCloud Drive, Dropbox, OneDrive or on an external disk) and every album that changes is saved there as a `.flalbum` file: when you leave an album, when the app starts and every 10 minutes while you work. Set it up from **Backups** in All projects or **File ▸ Automatic Backups…**; **File ▸ Back Up Changed Albums Now** runs one straight away. Restore an album by opening its backup.
- The desktop shell gains four small commands for this (see SECURITY.md). They can only write plain `.flalbum` files into the chosen folder, by way of a temporary file, and never follow links.
- Four new Rust tests and two new app tests (34 in all). GitHub now runs the Rust tests on every build.

## 1.2.0 — 2026-12-14

- **Projects.** Albums can be organised into named projects, each holding any number of albums with their own names. Create, rename and delete projects; deleting a project keeps its albums (they move to "No project").
- **All projects window.** Every album in one place, grouped by project, with views for All albums, Recent and No project. Drag an album onto a project to move it, or use its options to rename, move or delete it. New albums and opened album files go into the project you are viewing.
- **All projects button** in the toolbar, next to Add photos (the Frameloft badge still works too).
- **File menu** in the desktop app: New Album, New Project, Open Album File, Open Recent (the last 10 albums, with Clear Menu), All Projects, Save, Save As and Export. Save writes back to the album file it was opened from or last saved to; Save As always asks.
- Fixed: pressing Enter in a name box could reopen the dialog straight away.
- Security: updated `serde_json` to 1.0.157 (RUSTSEC-2026-0649) and `serde` to 1.0.230 (1.0.229 was withdrawn). Found by the release's own security check.
- Six new tests (32 in all).

## 1.1.0 — 2026-12-05

- **Real page curl.** The page turn has been rebuilt: the bottom corner lifts first, the paper rolls diagonally over itself with shading and a highlight, shows its back (the next page) as it turns, casts a soft shadow and settles flat on the left. Forward, backward, cover and single-page turns all use it, in Present mode, video and interactive exports.
- **Add many photos at once in the desktop app.** The Mac/Windows/Linux apps now use the system's own Open dialog, so you can select many photos (⌘A / Ctrl+A or Shift-click). Only the files you pick can be read.
- **Drop many photos onto a page** and they fill that page's empty frames in order.
- **Frameloft drag and drop.** Photos dragged as files (from Finder, Explorer, Files, or Frameloft once it hands over files) are accepted anywhere: the photo strip, a frame or the page. If an older Frameloft drags photos without files, a message explains what to do. See `docs/FRAMELOFT_INTEGRATION.md`.
- **New icon, matching Frameloft.** The open book now sits inside Frameloft's brackets, with the LA monogram on the page and Frameloft's colours. iPhone and iPad get an edge-to-edge version, because iOS rounds the corners itself.
- **Installers built by GitHub** for macOS (one `.dmg` for Apple silicon and Intel), Windows (`.exe` and `.msi`) and Linux (`.deb` and `.rpm`), with checksums. Each build is security-audited first; actions are pinned to exact commits.
- Three new tests (26 in all), including one that would have caught the page snapping back at the end of a turn.


## 1.0.0 — 2026-12-05

First release.

- Album editor in the Frameloft style: page list, page/spread editor, photo strip, Album/Page/Photo/Text/Music panels.
- Page shapes: landscape 3:2, 4:3, 16:9; portrait 2:3, 3:4; square. Book spreads or single pages.
- 18 layouts, including photo + story, captions, cover and title pages. Auto-layout for unplaced photos.
- Headings, captions and stories with font, size, colour, alignment, bold and italic.
- Camera info line (lens, focal length, aperture, shutter, ISO, optional camera). GPS never read.
- Basic edits: exposure, contrast, saturation, warmth, vignette, black & white, rotate, flip.
- Transitions: 3D book page turn, fade, fade through black, slide, zoom, cut; per-page override.
- Music: embed a track (volume, fades, repeat) or use your own music player; copyright notice with web/commercial confirmation.
- Present mode with keyboard, swipe and full screen.
- Exports: MP4/MOV/WebM video with music, interactive HTML album, website embed code, print/PDF, page images (ZIP), `.flalbum` album file.
- Undo/redo, auto-save, album library, light/dark theme.
- macOS/Windows, Linux and iOS shells (Tauri 2) with least-privilege permissions.
- Security design and 23 automated tests (see SECURITY.md).
