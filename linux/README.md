# Frameloft Digital Albums — Linux

This folder is the Linux app shell. The app itself is in `../app`.

## One-time setup (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Fedora: `sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel` and the "C Development Tools and Libraries" group.

Then install Rust (<https://rustup.rs>) and Node.js (LTS).

## Build

```bash
cd linux
npm install          # first time only; then commit package-lock.json
npm run build
```

Packages appear in `linux/src-tauri/target/release/bundle/`: `deb/` (Ubuntu/Debian) and `rpm/` (Fedora/openSUSE). There is no AppImage, because its packager downloads unpinned tools at build time (see SECURITY.md).

Video export uses the system web engine (WebKitGTK). If MP4 isn't available on a distribution, the app offers WebM instead.
