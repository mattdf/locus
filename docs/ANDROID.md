# Locus for Android

Locus has a standalone Android application at `android/`. It ships the web renderer, styles, and math fonts inside the APK. Android's WebView loads the bundled shell even in airplane mode; the hosted Locus API is used only for online features. The site and its PWA are unchanged.

## Build and install

Install Node.js 22.13+ (or Node.js 24), JDK 17 or newer, and Android SDK Platform 36 with Build-Tools 36.0.0. Set `ANDROID_HOME` to your SDK or set `sdk.dir` in `android/local.properties`. From the repository root:

```sh
npm ci
cd android
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

You can also transfer `app/build/outputs/apk/debug/app-debug.apk` to a phone and open it there to sideload. The minimum OS is Android 8; use an updated Android System WebView. That APK is debug-signed for development. For distribution, use `:app:bundleRelease` and configure your own signing key outside source control. Online mode connects to `https://locuschat.io`; no API keys or signing credentials are packaged.

## Offline reading

1. Sign in while connected. Open a study and choose **… → Save to device**, or open **Device library → Add studies** from the sidebar.
2. Save only the studies you want on the device. Book downloads include the rendered study, figures, and table of contents. Check **Also save the original PDF** to store and view the original too.
3. Open **Device library** in airplane mode. Choose a previously downloaded account, then a study. Branches, saved annotations, math, study search, and book navigation are available without a connection. The reader remembers the last page of each book on this device.

The library and reader use the last light or dark setting seen in that account's workspace. Open the workspace online once after updating to store its existing preference for offline use.

The app checks for newer versions of downloaded studies online. It doesn't download studies you didn't select. If a refresh fails or is cancelled, the previous complete copy remains usable. A study deleted from the online workspace is not automatically deleted from the device; use **Remove download** when you no longer want the local copy. Imported-book figures are saved from Locus-owned assets only; external image links are not downloaded.

There are no offline edits, queued writes, or generations. Switch to the online workspace to make changes. **Switch online account** preserves your downloads for later offline selection. Normal **Sign out** removes that account's downloaded copies; **Forget offline account** removes them without needing a connection. Offline profiles are separate libraries within the unlocked Android user profile, not offline logins or separate phone passwords. Someone who can use that Android profile can select its saved libraries. A device without network access cannot learn of server-side access changes until it reconnects.

## How it fits together

- `android/app` is a native launcher and WebView container with no JavaScript bridge. [Android's WebViewAssetLoader](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content) serves the bundled files at a reserved path on the hosted HTTPS origin, so the app can use the same session-cookie and origin protections as the web app.
- `src/android` contains the read-only reader, downloader, and IndexedDB catalog. Pack manifests become visible only after all required assets are stored; downloaded data is scoped by account and chat.
- `src/components/ThreadView.tsx` renders both the web and offline study views, including virtualized book pages. The offline view gets local page metadata and image blobs instead of fetching them over the network.

Enable `adb` only on a development device. To check cold startup, save a test book, enable airplane mode, force-stop Locus, and launch it from the Android launcher. Open the book, then try searching for a page that is outside the initial render window, opening a saved branch, and (if downloaded) viewing the original PDF.

`npm run test:android-offline` checks storage and interrupted downloads. For the packaged-app smoke test, use a **disposable Android emulator** (the script clears this app's emulator data and toggles its network):

```sh
npx tsx scripts/test/android-emulator.mjs emulator-5554 android/app/build/outputs/apk/debug/app-debug.apk
```
