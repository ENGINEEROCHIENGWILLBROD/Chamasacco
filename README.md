# Sunrise 360 Group — Version 1
**Sunrise 360 Development Group — Together We Grow**

This repository builds two apps automatically on GitHub:
- **Android app (APK)** — for phones
- **Windows app (installer .exe)** — for computers

The `www` folder is the app itself (screens, styling, logic). Both the Android and Windows apps have a copy of it built inside, so no website is needed and the demo preview works without internet.

## How the apps update themselves
The Android and Windows apps open your published web app (GitHub Pages). Install each app once. After that:
1. Upload changed files to GitHub (usually only files in `www/`).
2. The **Publish App Updates** workflow publishes them (about 1 minute).
3. Open the app: an **Update available** banner appears at the bottom. Tap **Update now**; the app updates, restarts and signs you back in.

You only reinstall when native files change (`capacitor.config.json`, `electron/`, `package.json`, `resources/`). Those rebuild the APK/installer automatically, or run them from the **Actions** tab.

## First-time setup
1. Repository **Settings → Pages → Source: GitHub Actions** (the repository must be public).
2. **Actions → Publish App Updates → Run workflow**, wait for the green tick.
3. **Actions → Build Android APK** and **Build Windows Installer → Run workflow**. Download each from **Artifacts** and install once.
The first launch needs internet. After that the app keeps a saved copy and also works offline.

## Supabase (needed for real accounts and shared data)
1. Create a project at supabase.com.
2. In `supabase/schema.sql`, replace `you@example.com` with your email, then run the file in the SQL Editor.
3. Authentication > Users > Add user: use the same email, set a password, tick auto-confirm.
4. Turn off new sign-ups in the Authentication settings.
5. Paste the Project URL and anon key into `www/supabase-config.js`.

Until then, only **Open demo preview** works and data stays on that one device.

## Important before real financial use
This is a Version 1 starter. Role-based security, audit history, backups, validation and approval workflows must be added and tested before entering real member or financial data. The Android build is a debug APK for testing; a Play Store release needs a signed build.
