# Security

Frameloft Digital Albums was designed after the Frameloft (Lumio) security audit, so that the same kinds of problem cannot happen here. Most were removed by design (the risky feature doesn't exist) rather than patched.

## Guarantees

1. **No network access.** The app makes no internet requests: no updates check, analytics, fonts, maps or cloud services. The Content Security Policy blocks connections to anywhere except the app itself.
2. **No commands, no file browsing.** The desktop/iOS shell registers no custom commands and has no shell, "open with" or process permissions. The app reads only files the person picks in an Open dialog (or drags onto the window), and writes only to the file the person chooses in a Save dialog.
3. **No secrets stored.** No accounts, API keys, tokens or passwords exist anywhere in the app.
4. **No location leaks.** GPS data is never read. Every exported photo is re-encoded from pixels, so videos, HTML albums, embeds, page images and print contain no EXIF, GPS, IPTC or XMP data and no original file names. Music in HTML albums and embeds is stripped of its tags, and videos contain newly encoded sound (see “Music tags” below). Album files (`.flalbum`) are editable backups, not anonymous copies: they keep photo names and the original music file.
5. **No third-party code in the app.** `app/` contains only our own files. The shells depend only on Tauri and two official plugins (dialog, fs).

## How each Frameloft finding is avoided

| Frameloft finding | Digital Albums |
|---|---|
| 1. Unverified ExifTool download bundled into installers; unpinned CI actions | Nothing is downloaded at run time, and nothing unverified at build time. No ExifTool: camera info comes from our own read-only parser. Tauri CLI is pinned to an exact version; commit `package-lock.json` and `Cargo.lock`. CI (`.github/workflows/build.yml`) pins every action to a full commit SHA, gives the build jobs read-only access, builds with `--locked`, and runs `cargo audit` and `npm audit` first. Linux ships `.deb` and `.rpm` only: the AppImage packager downloads unpinned helper tools at build time. Windows' NSIS and WiX downloads are checked against fixed hashes by the Tauri bundler. |
| 2. Arbitrary OS command execution through `open_with` | No opener/shell plugin, and no custom commands except the four backup commands described below. Permissions: `dialog:allow-save` + `fs:allow-write-file` (only to the path chosen in that dialog), window full screen, and on desktop `dialog:allow-open` + `fs:allow-read-file` + `fs:allow-stat` + `fs:allow-open` + `fs:allow-read`. The last two (1.3.1) read a large album file in pieces instead of all at once; they obey the same scope, so they reach no other file. The fs plugin has no paths in scope of its own: the dialog plugin adds exactly the files picked in that dialog, so the web view cannot read any other path. (Added in 1.1.0 because the system web view's file picker was unreliable for selecting many photos at once.) The File menu (1.2.0) is built by the web app with Tauri's menu API, allowed by `core:default`; no permission was added, and every item only calls the app's own commands. Save writes again only to a file chosen in a Save or Open dialog during the same session. |
| Backups (1.3.0): the first custom commands | `src-tauri/src/backup.rs` (generated from `tools/shell/backup.rs`), desktop only. The folder is picked in a native dialog opened by Rust, never named by the web view, and kept in the app's settings folder. The web view can only send the bytes of one file plus its name; Rust accepts only a plain name ending in `.flalbum` (letters, digits, spaces, `- _ . ( )`; no separators, no leading dot, no Windows device names), refuses links and non-files at the target, writes a temporary file with create-new and renames it into place, and caps the size at 4 GB. Nothing can be read back. Unit tests cover names, decoding, replacement and links. |
| 3. ExifTool argument injection, `%` expansion, hangs | No external tools. `app/js/exif.js` bounds-checks every offset, caps every loop and entry count, ignores GPS, and is fuzz-tested with random and truncated data. |
| 4. File-system enumeration and symlink escape | The app never lists, moves, renames or deletes files on disk. Albums live in the browser's private storage; deleting an album never touches originals. |
| 5. API keys silently stored in plaintext | There are no keys. |
| 6. SSRF, token leaks, predictable nonces, sensitive logs | No network code and no logs. Random ids use `crypto.getRandomValues`. |
| 7. Local video server, `*` CORS, weak CSP (`unsafe-inline`) | No local server or custom protocols. CSP: `default-src 'self'`, no `unsafe-inline`, no `eval`, `object-src 'none'`, `base-uri 'none'`. Tauri `freezePrototype` is on. Exported HTML albums carry their own hash-based CSP (only the album's own script and style can run; nothing can load from the internet), and website embeds use `sandbox="allow-scripts"` so they cannot read the host site. |
| 8. Vulnerable npm/Cargo dependencies | The app has zero npm runtime dependencies. Shell: `tauri`, `tauri-plugin-dialog`, `tauri-plugin-fs` only. Run `cargo audit` and `npm audit` before each release. |
| 9. Release crashes (`panic = "abort"`), integer overflow, NaN | No Rust logic beyond start-up, which reports errors instead of panicking. All numbers from files are checked: `NaN`, `Infinity`, strings and out-of-range values are rejected or clamped. |
| 11. GPS/location kept in "location-free" exports | GPS is never read, and exports contain re-encoded pixels only (see guarantee 4). |
| Cross-app drag and drop (Frameloft integration) | Only real files from the operating system's drag are accepted, exactly like a drop from Finder. Frameloft photo ids, paths or database contents are never read, so a drag can't make the app touch anything the person didn't hand over. See `docs/FRAMELOFT_INTEGRATION.md`. |
| Untrusted JSON cast without validation | `sanitizeAlbum()` validates every field of every album file: types, ranges, lengths, colours, ids, layout names. Lookups use null-prototype objects, so names like `__proto__` can't match. The tests found and fixed one such case. |
| Zip-slip in archives | `.flalbum` files are read in memory only (never extracted to disk), entry names are checked against a strict pattern, sizes and offsets are bounds-checked, and only stored entries are accepted. Entries may not share bytes, so a small file can't expand into a large one, and a failed or interrupted import is removed from storage. |
| Music tags | `app/js/audiotags.js` keeps only the parts of an MP3, AAC, WAV, FLAC, M4A or Ogg file that are needed to play it. Anything it can't clean with certainty is never shared without asking. |
| XSS | No `innerHTML`/`outerHTML`/`document.write` with data anywhere. The DOM helper drops `javascript:` links, inline handlers and style attributes. Story text is drawn on a canvas or set with `textContent`. Data placed inside the exported `<script>` is escaped so it can't close the tag. |

## Tests

Open `tests/tests.html` through the local server (`perl tools/dev-server.pl`). The 49 app tests (plus the shell's Rust tests: `cargo test` in `desktop/src-tauri`) cover the EXIF parser (including fuzzing and loop protection), ZIP reader/writer (traversal names, compression, truncation, shared bytes), large and failed album imports, removing music tags, album validation (NaN/Infinity, oversized input, unknown ids, `__proto__`), escaping, file names, every transition (including start/end frames of the page curl), drop handling, and projects, recent albums, the File menu and backup file names (unknown project ids, names and menu text are cleaned).

## Reporting a problem

Please report security problems privately to the maintainers rather than in a public issue.
