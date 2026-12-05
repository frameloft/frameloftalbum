# Frameloft Digital Albums — iPhone and iPad

Two ways to run it on iPhone and iPad.

## Option A: home-screen web app (no App Store, no Xcode)

Host the `../app` folder on any HTTPS web server (for example your own website or GitHub Pages). On the iPhone/iPad, open the address in Safari → Share → **Add to Home Screen**. It opens full screen and works offline. Albums stay on the device.

## Option B: native app (Tauri 2 + Xcode)

Needs a Mac with Xcode, Rust and Node.js, and an Apple developer account to install on devices or publish to the App Store.

```bash
cd ios
npm install
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
npm run icons
npm run ios:init     # creates the Xcode project in src-tauri/gen/apple
npm run ios:dev      # runs in the iOS Simulator
npm run ios:build    # builds the .ipa
```

Open `src-tauri/gen/apple/*.xcodeproj` in Xcode to set your team and signing.

On iPhone/iPad, exported files open the Share sheet (Save to Files, AirDrop, Messages…). Album files (`.flalbum`) made on a computer can be opened here.
