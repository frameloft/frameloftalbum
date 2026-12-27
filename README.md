# Frameloft Digital Albums

Digital album for displaying your cherished snaps. Version 1.3.1

The vast majority of us take photos on our phones or cameras to cherish the moments we share with our loved ones and friends, the places we visit, and the events we attend. These photos are a treasure trove, and most often they sit on our hard drives, in Google Photos, or on our computers. Google Photos, iOS, and similar platforms create moments, and there are software tools, often paid, to create and print albums. What if we could create albums and watch them on our computers, phones, TVs, etc.? We could enjoy them with our friends and family. This is simple, free-forever software for that. For those aspiring to be the next Ansel Adams or Anne Leibovitz, there is plenty of content and software on the internet. But this is for the majority who just want to enjoy the moments of life. 
Lay out your photos like a printed album, add headings, stories and camera details, choose how pages turn, add music, then share the album as a video, an interactive book, a website embed or print.

It has the same look and workflow as Frameloft, so the two can later be joined: select photos in Frameloft → open them as an album here.

## What it does

- **Album layout.** Landscape (3:2, 4:3, 16:9), portrait (2:3, 3:4) or square pages, shown as **book spreads** or **single pages**. 18 page layouts: cover with title, title page, full bleed, one to six photos, photo + caption, and **photo + story** (story beside or below the photo).
- **Edit each page.** Drag photos onto frames (or select a frame and click a photo), pan and zoom inside a frame, fill or fit, change layout at any time and keep your photos. Page colour, margins and spacing.
- **Text.** Headings, subtitles, captions and stories, with five font styles, size, colour, alignment, bold and italic.
- **Camera info.** A small line on the photo with lens, focal length, aperture, shutter speed and ISO (optionally camera model). Location is never read or shown.
- **Basic edits.** Exposure, contrast, saturation, warmth, vignette, black & white, rotate and flip. No advanced editing.
- **Transitions.** A realistic 3D **book page turn** (the page curls, casts a shadow and shows its back), fade, fade through black, slide, zoom and cut. Set one for the album and override it per page.
- **Music, two ways.** *Embed* a music file in the album and its exports (volume, fade in/out, repeat), or *use your own music player* (Apple Music, Spotify…) while the album plays. A copyright notice explains that any music is fine for personal viewing, but web and commercial use needs non-proprietary (royalty-free, public domain, suitable Creative Commons or licensed) music. Website embeds always ask for that confirmation.
- **Present** full screen with play/pause, arrows, swipe, keyboard and auto-hiding controls.
- **Exports**
  | Export | What you get |
  |---|---|
  | Video | MP4 (H.264) or MOV for TV, phones, YouTube and social media; 720p, 1080p, 4K, vertical 9:16 or square, with music. WebM where MP4 isn't available. |
  | Interactive album | One `.html` file with page turning and music. Opens offline in any browser on any device. |
  | Website embed | The interactive album plus ready-to-paste `<iframe>` code (sandboxed). |
  | Print / PDF | Each page at 300 dpi as a printed sheet (8–14 inch); choose "Save as PDF" in the print window. |
  | Page images | Every page as a high-resolution JPEG, in a ZIP. |
  | Album file (`.flalbum`) | Photos, layout, text and music in one file, to back up or move between Mac, Windows, Linux, iPad and iPhone. |
- **Projects.** Organise albums into named projects (a wedding, a trip, a family). **All projects** shows every album in one window, grouped by project; drag an album onto a project to move it, or rename, move and delete it from its options.
- **File menu** (desktop app): New Album, New Project, Open Album File, Open Recent, All Projects, Save, Save As and Export, with the usual shortcuts (⌘N, ⌘O, ⌘S, ⇧⌘S, ⌘E, ⇧⌘L; Ctrl on Windows and Linux).
- **Automatic backups** (desktop app): choose a folder (iCloud Drive, Dropbox, an external disk…) and every album that changes is saved there as an album file. Restore one with Open Album File.
- **Undo/redo**, auto-save on the device, light and dark themes.

## Folders

| Folder | Contents |
|---|---|
| `app/` | The app itself (HTML, CSS, JavaScript). No build step and no third-party code. Every platform uses this folder. |
| `desktop/` | macOS and Windows app (Tauri 2 shell): `.dmg`, `.app`, `.exe` installer, `.msi`. |
| `linux/` | Linux app (Tauri 2 shell): `.deb`, `.rpm`. |
| `ios/` | iPhone and iPad app (Tauri 2 shell for Xcode). Also works as a home-screen web app. |
| `tests/` | Browser test suite (`tests/tests.html`). |
| `tools/` | `dev-server.pl` (local test server) and `make-shells.sh` (regenerates the three shells from one template). |

## Try it now (no installs)

```bash
perl tools/dev-server.pl 8765
```

Then open <http://127.0.0.1:8765/app/index.html>. The server listens on your computer only. Tests: <http://127.0.0.1:8765/tests/tests.html>.

## Download

Installers for every desktop are on the [Releases](../../releases) page:

| System | File |
|---|---|
| macOS (Apple silicon and Intel) | `.dmg` |
| Windows | `-setup.exe` (recommended) or `.msi` |
| Linux | `.deb` (Ubuntu, Debian, Mint) or `.rpm` (Fedora, openSUSE) |

`SHA256SUMS.txt` lists each file's checksum. The installers are not yet signed, so the first time you open the app:

- **macOS:** open the app once and close the message that it can't be verified. Then go to **System Settings → Privacy & Security**, scroll down, and choose **Open Anyway** next to Frameloft Digital Albums. You only do this once. (Version 1.3.0 and earlier may be reported as “damaged”; download the latest version instead.)
- **Windows:** if SmartScreen appears, choose **More info** → **Run anyway**.

GitHub builds them (`.github/workflows/build.yml`): every change is security-audited and test-built, and pushing a version tag such as `v1.1.0` publishes a release.

## Build the installable apps yourself

You need [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) (for the Tauri command-line tool only), plus each platform's own tools. See the README in each folder:

- [desktop/README.md](desktop/README.md): macOS (needs Xcode Command Line Tools) and Windows (needs Visual Studio Build Tools and WebView2).
- [linux/README.md](linux/README.md): Ubuntu/Debian/Fedora packages.
- [ios/README.md](ios/README.md): iPhone and iPad (needs Xcode and an Apple developer account to install on a device).

## Security

Built to avoid every class of issue found in Frameloft's security audit. See [SECURITY.md](SECURITY.md).

## Licence

MIT. See [LICENSE](LICENSE).
