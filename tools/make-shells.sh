#!/bin/bash
# Regenerates the three platform shells (desktop, linux, ios) from one template,
# so their security settings can never drift apart. Run from anywhere:
#   bash tools/make-shells.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CSP="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob: data:; connect-src 'self' blob: data: ipc: http://ipc.localhost; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"

# signingIdentity "-" is an ad-hoc signature of the whole app: free, no Apple account. Without
# it macOS calls a downloaded copy "damaged". APPLE_SIGNING_IDENTITY overrides it when set.
make_shell() {
  local plat="$1" targets="$2" desc="$3" schema="$4" platforms="$5" extra_scripts="$6" open_perms="${7:-}"
  local dir="$ROOT/$plat"
  local tauri="$dir/src-tauri"
  # iOS rounds the corners itself, so it gets the square, edge-to-edge icon.
  local iconfile="icon-1024.png"
  if [ "$plat" = ios ]; then iconfile="icon-ios-1024.png"; fi
  local icon="$ROOT/app/icons/$iconfile"
  mkdir -p "$tauri/src" "$tauri/capabilities" "$tauri/icons"

  cat > "$tauri/Cargo.toml" <<EOF
[package]
name = "frameloft-digital-albums"
version = "1.3.1"
description = "Frameloft Digital Albums ($desc)"
authors = ["Frameloft contributors"]
license = "MIT"
edition = "2021"
rust-version = "1.80"

[lib]
name = "frameloft_albums_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

# Deliberately tiny: the shell shows the app, offers native Open/Save dialogs and, on
# desktop, writes album backups into one chosen folder (src/backup.rs).
# No shell/process access, no network client.
# Commit Cargo.lock after the first build so every build uses the same, audited versions.
[dependencies]
tauri = { version = "2.12", features = [] }
tauri-plugin-dialog = "2.8"
tauri-plugin-fs = "2.7"

[profile.release]
codegen-units = 1
lto = true
opt-level = "s"
strip = true
EOF

  cat > "$tauri/build.rs" <<'EOF'
fn main() {
    tauri_build::build()
}
EOF

  cat > "$tauri/src/lib.rs" <<'EOF'
//! Frameloft Digital Albums shell. All album logic lives in the web app (../../app).
//! The web view can ask for native Open/Save dialogs and use only the files picked in
//! them. On desktop it can also write album backups, but only as plain `.flalbum` files
//! inside the one folder the person chose (see backup.rs). Nothing else.

#[cfg(desktop)]
mod backup;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        backup::backup_folder,
        backup::backup_choose_folder,
        backup::backup_turn_off,
        backup::backup_write
    ]);
    let result = builder.run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("Frameloft Digital Albums could not start: {e}");
        std::process::exit(1);
    }
}
EOF

  cp "$ROOT/tools/shell/backup.rs" "$tauri/src/backup.rs"

  cat > "$tauri/src/main.rs" <<'EOF'
// Hide the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    frameloft_albums_lib::run();
}
EOF

  cat > "$tauri/capabilities/default.json" <<EOF
{
  "\$schema": "../gen/schemas/$schema",
  "identifier": "default",
  "description": "Least privilege: a native Save dialog writing only the file chosen in it; on desktop also the native Open dialog, reading only the files picked in it; full screen for Present mode. Nothing else.",
  "windows": ["main"],
  "platforms": [$platforms],
  "permissions": [
    "core:default",
    "core:window:allow-set-fullscreen",
    "core:window:allow-is-fullscreen",
    "dialog:allow-save",
    "fs:allow-write-file"$open_perms
  ]
}
EOF

  cat > "$tauri/tauri.conf.json" <<EOF
{
  "\$schema": "https://schema.tauri.app/config/2",
  "productName": "Frameloft Digital Albums",
  "version": "1.3.1",
  "identifier": "app.frameloft.albums",
  "build": {
    "frontendDist": "../../app"
  },
  "app": {
    "withGlobalTauri": true,
    "windows": [
      {
        "label": "main",
        "title": "Frameloft Digital Albums",
        "width": 1440,
        "height": 900,
        "minWidth": 900,
        "minHeight": 600,
        "backgroundColor": "#16171a",
        "dragDropEnabled": false
      }
    ],
    "security": {
      "csp": "$CSP",
      "freezePrototype": true
    }
  },
  "bundle": {
    "active": true,
    "targets": $targets,
    "category": "Photography",
    "shortDescription": "Digital photo albums with page turning, stories and music",
    "longDescription": "Lay out photos like a printed album, add headings, stories and camera details, choose transitions such as a real page turn, add music, and export to video, an interactive album, a website embed or print.",
    "copyright": "© Frameloft contributors, MIT licence",
    "icon": ["icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png", "icons/icon.icns", "icons/icon.ico", "icons/icon.png"],
    "macOS": { "minimumSystemVersion": "11.0", "signingIdentity": "-" },
    "iOS": { "minimumSystemVersion": "15.0" }
  }
}
EOF

  cat > "$dir/package.json" <<EOF
{
  "name": "frameloft-digital-albums-$plat",
  "version": "1.3.1",
  "private": true,
  "description": "Build scripts for Frameloft Digital Albums ($desc). The app itself has no npm dependencies.",
  "scripts": {
    "tauri": "tauri",
    "dev": "tauri dev",
    "build": "tauri build",
    "icons": "tauri icon ../app/icons/$iconfile"$extra_scripts
  },
  "devDependencies": {
    "@tauri-apps/cli": "2.13.0"
  }
}
EOF

  # The build tool is pinned by desktop/package-lock.json; the other shells use the same lock.
  if [ "$plat" != desktop ] && [ -f "$ROOT/desktop/package-lock.json" ]; then
    sed "s/\"frameloft-digital-albums-desktop\"/\"frameloft-digital-albums-$plat\"/g" "$ROOT/desktop/package-lock.json" > "$dir/package-lock.json"
  fi

  printf '/target/\n/gen/schemas\n' > "$tauri/.gitignore"

  sips -z 32 32 "$icon" --out "$tauri/icons/32x32.png" >/dev/null
  sips -z 128 128 "$icon" --out "$tauri/icons/128x128.png" >/dev/null
  sips -z 256 256 "$icon" --out "$tauri/icons/128x128@2x.png" >/dev/null
  sips -z 512 512 "$icon" --out "$tauri/icons/icon.png" >/dev/null
  sips -s format icns "$icon" --out "$tauri/icons/icon.icns" >/dev/null 2>&1 || echo "Note: could not make icon.icns for $plat (run: npm run icons)"
}

# Desktop only: the native Open dialog (multi-select) and reading the files picked in it.
# The dialog plugin adds exactly those files to the fs scope; nothing else is readable.
# allow-open and allow-read let large album files be read in pieces (same scope).
OPEN_PERMS=$',\n    "dialog:allow-open",\n    "fs:allow-read-file",\n    "fs:allow-stat",\n    "fs:allow-open",\n    "fs:allow-read"'
IOS_SCRIPTS=$',\n    "ios:init": "tauri ios init",\n    "ios:dev": "tauri ios dev",\n    "ios:build": "tauri ios build"'
make_shell desktop '["app", "dmg", "nsis", "msi"]' "macOS and Windows" desktop-schema.json '"macOS", "windows"' "" "$OPEN_PERMS"
make_shell linux '["deb", "rpm"]' "Linux" desktop-schema.json '"linux"' "" "$OPEN_PERMS"
make_shell ios '"all"' "iPhone and iPad" mobile-schema.json '"iOS"' "$IOS_SCRIPTS"
echo "Shells written: desktop, linux, ios"
