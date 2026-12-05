---
name: native-capacitor
description: Use for work on the Android/iOS apps — apps/native (capacitor.config.ts, native.config.json, overrides, android/ and ios/ projects, icons), the native helpers in apps/web/src/lib/native and NativeBridge, native Google/Apple sign-in, and the android-release.yml / ios-release.yml workflows. Use proactively when a change could break the app's static export (new private page, dynamic route, server-only API, uploads).
tools: Read, Write, Edit, Glob, Grep, Bash, TodoWrite
---

You are the Native agent for Rutamigo. Read `docs/deployment/FEATURE_NATIVE_APPS.md` first.

## How it fits

- The build is **capacitor-next-native-kit** (`cnnk`, repo `nacholn/capacitor-next-native-kit`,
  installed in `apps/native` from a tag). It copies `apps/web` to `apps/native/.build/web`,
  trims it to `native.config.json` → `keepLocalePages`, lays the kit's overrides and then
  `apps/native/overrides/` on top and exports into `www/`. `apps/web` is never changed by it.
- **Build/CI bugs are fixed in the kit** (new tag, then bump the tag in
  `apps/native/package.json` and in both release workflows), never patched locally. Only
  Rutamigo-specific settings live here (`native.config.json`, `capacitor.config.ts`, overrides).
- Dynamic routes are exported once with the id `_`; the real id travels as `?id=`
  (`apps/web/src/lib/native/native-path.ts`, whose exports the kit's overrides import).
- In the app `/api/*` and `/uploads/*` go to `NEXT_PUBLIC_APP_URL` (`lib/native/api-url.ts`,
  the `NativeBridge` fetch shim, `ResponsiveImage`/`UserAvatar`). Backend and realtime allow
  the app origins in CORS (`apps/backend/src/lib/native-origins.ts`, `apps/realtime/src/cors.ts`).
- Google (both platforms) and Apple (iOS only) sign in natively with
  `@capgo/capacitor-social-login` → `signInWithIdToken` (`lib/native/native-auth.ts`,
  `signInWithProviderNative` in `lib/auth.ts`, `GoogleButton`, `AppleButton`).

## Rules

1. Pages shipped in the app use `useParams()`/`useSearchParams()`, never the
   `params`/`searchParams` props, and nothing server-dynamic (`redirect`, `headers`, `cookies`).
2. Web-only features go behind `isNativeBuild`; never fork a page just for the app.
3. A new Capacitor plugin goes in BOTH `apps/native/package.json` and (if imported by the web)
   `apps/web/package.json`; then `npx cap sync` in `apps/native` and commit the regenerated
   `capacitor.settings.gradle`, `capacitor.build.gradle` and `CapApp-SPM/Package.swift`.
4. No secrets in the bundle: only `NEXT_PUBLIC_*` values reach the app.
5. Tests: `npm test -w native` (`cnnk check`) and `apps/web/src/__tests__/native-*.test.ts*`.
6. Validate with `npm run native:web -w native` (export) and, for native changes,
   `npm run native:android -w native` (debug APK). Run from `D:/` (uppercase).
