#!/usr/bin/env bash
# Checks that a built macOS app carries a valid signature of the whole app, the way a
# downloaded copy is checked: it is taken out of the .dmg, marked as downloaded from the
# internet, and verified.
#
# Without such a signature macOS calls a downloaded app "damaged". With an ad-hoc one (no
# Apple Developer account) it shows the usual "can't be verified" message instead, which
# people can get past with System Settings > Privacy & Security > Open Anyway.
#
# Usage: tools/check-macos-app.sh [--launch] <file.dmg>...
#   --launch  also starts the app for a few seconds to check it runs with its signature.
set -euo pipefail

launch=0
if [ "${1:-}" = "--launch" ]; then launch=1; shift; fi
if [ $# -eq 0 ]; then echo "usage: $0 [--launch] <file.dmg>..." >&2; exit 2; fi

work=$(mktemp -d)
mounted=""
cleanup() {
  if [ -n "$mounted" ]; then hdiutil detach "$mounted" -quiet || hdiutil detach "$mounted" -force -quiet; fi
  rm -rf "$work"
}
trap cleanup EXIT

n=0
for file in "$@"; do
  n=$((n + 1))
  mkdir "$work/$n"
  mounted="$work/mnt$n"
  hdiutil attach "$file" -nobrowse -readonly -noautoopen -mountpoint "$mounted" -quiet
  inside=$(find "$mounted" -maxdepth 1 -name '*.app' -print -quit)
  if [ -z "$inside" ]; then echo "::error::no .app found in $file" >&2; exit 1; fi
  app="$work/$n/$(basename "$inside")"
  ditto "$inside" "$app" # as dragging it to Applications does
  hdiutil detach "$mounted" -quiet
  mounted=""

  xattr -w -r com.apple.quarantine "0083;$(printf '%x' "$(date +%s)");Safari;" "$app"
  codesign --verify --deep --strict --verbose=2 "$app"
  info=$(codesign --display --verbose=4 "$app" 2>&1)
  echo "$info" | sed -n -E '/^(Identifier|Format|CodeDirectory|Signature|Authority|TeamIdentifier|Sealed Resources)/p'
  if ! echo "$info" | grep -q '^Sealed Resources' || echo "$info" | grep -q 'linker-signed'; then
    echo "::error::$file: the whole app is not signed; macOS would call a download of it damaged." >&2
    exit 1
  fi

  if [ "$launch" = 1 ]; then
    "$app/Contents/MacOS/$(defaults read "$app/Contents/Info" CFBundleExecutable)" > "$work/launch.log" 2>&1 &
    pid=$!
    sleep 15
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "::error::$file: the app quit straight away:" >&2
      cat "$work/launch.log" >&2
      exit 1
    fi
    echo "Started and still running after 15 seconds."
    kill "$pid"
    wait "$pid" 2>/dev/null || true
  fi
done
echo "All signatures are valid."
