# Frameloft → Digital Albums: drag and drop

Goal: select photos in Frameloft, drag them onto Digital Albums (the photo strip, a page or a frame), and they're added to the album.

## What Digital Albums accepts

Digital Albums accepts **real files from the operating system's drag**, the same as a drag from Finder, Explorer or Files. It never reads Frameloft's database, photo ids or file paths. Supported: JPEG, PNG, WebP, AVIF, and HEIC on Apple devices. Many files can be dropped at once; dropped on a page, they fill its empty frames in order.

## Status

Done in Frameloft on branch `feat/drag-photos-out` (after 2.1.2). Photos dragged from the grid, list or filmstrip start a native, copy-only file drag (`src-tauri/src/dragout.rs`), so they can be dropped on Digital Albums, Finder or an email. Older Frameloft versions drag only internal ids (`application/x-frameloft-photos`, earlier `application/x-lumio-photos`); Digital Albums explains this when it happens.

## How it works in Frameloft

When a drag starts on photos in the grid, list or filmstrip, Frameloft starts a **native file drag** carrying the selected photos as files. Dropping on Finder, Mail or Messages works the same way.

1. The window sends only photo ids (`start_photo_drag`). Rust looks each id up in the library database. A file is handed over only if it is still a plain file inside a library folder (`commands::in_library`, strict: no links). At most 500 files go in one drag.
2. The drag is **copy only**. A drop on Finder can never move an original out of the library.
3. The originals are handed over, as Finder would. Digital Albums skips formats it can't open (RAW) and says so.
4. Frameloft's own drop targets (folders, tabs, photo area, map) still work during a native drag, using the ids Frameloft remembered when it started (`src/lib/dragdata.ts`). Files dropped anywhere else in Frameloft's window are refused, so they never open in it.
5. If the system drag can't start on a computer, Frameloft says so once and falls back to its in-window drag.
6. The only new dependency is `drag = "=2.1.1"` (CrabNebula, also used by tauri-plugin-drag), pinned exactly; `cargo audit` runs in CI.


## Later: "Open in Digital Albums"

A Frameloft menu item can hand the selection over in the same way. It should write the files (or previews) to a temp folder, then open Digital Albums with them by its fixed bundle id (`app.frameloft.albums`), never a path from the web view. Digital Albums would then need an "opened with files" handler. That will be designed together with the drag-and-drop work so both apps stay least-privilege.
