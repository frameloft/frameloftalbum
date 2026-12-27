# Frameloft Digital Albums — macOS and Windows

This folder is the desktop app shell. The app itself is in `../app`.

## One-time setup

- **Rust**: install from <https://rustup.rs>.
- **Node.js** (LTS): only used to run the Tauri build tool.
- **macOS**: Xcode Command Line Tools: `xcode-select --install`.
- **Windows**: Microsoft C++ Build Tools ("Desktop development with C++") and WebView2 (already on Windows 11).

## Build

```bash
cd desktop
npm install          # first time only; then commit package-lock.json
npm run icons        # makes icon.icns (macOS) and icon.ico (Windows)
npm run build
```

Installers appear in `desktop/src-tauri/target/release/bundle/` (or under `$CARGO_TARGET_DIR/release/bundle/` if you set it; on this Mac builds use `~/Library/Caches/FrameloftDigitalAlbums/target` so the multi-GB build files stay out of iCloud):

- macOS: `dmg/Frameloft Digital Albums_<version>_aarch64.dmg` and the `.app`
- Windows: `nsis/…-setup.exe` and `msi/….msi`

Copy finished installers to `../../Installers/<system>/` (next to this project, in the `Digital album` folder), which is where people look for them.

Build each on its own system (macOS on a Mac, Windows on a PC). For Apple Silicon and Intel Macs in one build: `npm run tauri build -- --target universal-apple-darwin` (after `rustup target add x86_64-apple-darwin`).

To try it without packaging: `npm run dev`.

## Signing

The Mac app gets an ad-hoc signature (`signingIdentity: "-"`), which is free and needs no Apple account. Without it, macOS reports a downloaded copy as “damaged”. `tools/check-macos-app.sh <file.dmg>` checks it, and GitHub runs that check on every Mac build.

People still see a warning the first time (macOS: open it once, then System Settings → Privacy & Security → Open Anyway; Windows: More info → Run anyway). To remove the warning, follow Tauri's guides for Apple notarisation and Windows code signing. Never commit signing keys.
