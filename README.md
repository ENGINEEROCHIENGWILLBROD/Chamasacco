# Sunrise 360 Chama — Version 1
**Sunrise 360 Development Group — Together We Grow**

This repository builds two apps automatically on GitHub:
- **Android app (APK)** — for phones
- **Windows app (installer .exe)** — for computers

The `www` folder is the app itself (screens, styling, logic). Both the Android and Windows apps have a copy of it built inside, so no website is needed and the demo preview works without internet.

## How to get the apps
1. Upload everything in this folder to your GitHub repository (branch `main`).
2. Open the **Actions** tab. The two builds start by themselves (or run them with **Run workflow**).
3. Wait until each shows a green tick (about 5–10 minutes).
4. Open the finished run and download from **Artifacts**:
   - `Sunrise-360-Chama-Android-APK` → unzip → install the `.apk` on the phone (allow "install unknown apps").
   - `Sunrise-360-Chama-Windows-Installer` → unzip → run the `.exe`.

Windows may show "Windows protected your PC" because the installer is not code-signed: click **More info → Run anyway**.

## Updating the apps
Change files in `www/`, commit to `main`, wait for the builds, and download/install the new versions.

## Firebase (needed for real accounts and shared data)
1. Create a Firebase project and add a Web App.
2. Paste its configuration into `www/firebase-config.js`.
3. Enable Authentication → Email/Password, and create a Firestore Database.
4. Tighten `firebase/firestore.rules` before real use (the included rule is a temporary baseline).
Until Firebase is configured, only **Open demo preview** works and data stays on that one device.

## Important before real financial use
This is a Version 1 starter. Role-based security, audit history, backups, validation and approval workflows must be added and tested before entering real member or financial data. The Android build is a debug APK for testing; a Play Store release needs a signed build.
