# Native apps

`ios/` (SwiftUI, iOS 17+) and `android/` (Kotlin + Jetpack Compose, Android 8+) are
thin clients of the deployed v1 API (`https://d2lob939zv3hnx.cloudfront.net/v1/...`).
They have the same three screens as the web app:

- **Forecast**: verdict, the three factors, hour by hour, the next three nights,
  live solar wind and the Kp chart. Times are in the place's own time zone.
- **Sky**: the globe, ported from the web renderer (land, day and night, GFS clouds,
  the OVATION oval). Drag to rotate.
- **Places**: device location (rounded to ~1 km) and worldwide city search through
  Open-Meteo's geocoder. On first launch the app asks for location once and waits
  up to 4 s for it before showing a default place.

## Builds

The **Apps** workflow (`.github/workflows/apps.yml`) runs on every push that touches
`ios/`, `android/` or the workflow, and can be started by hand (Actions → Apps → Run
workflow).

| Job | Always | With secrets |
|---|---|---|
| `android` | Unit tests, `app-debug.apk` artifact (`aurora-android-debug`) | Signed release `.aab` and `.apk` |
| `ios` | Unit tests on a simulator, simulator app artifact (`aurora-ios-simulator`); screenshots of each tab on manual runs with "screenshots" ticked | TestFlight upload on every push to `main` (or a manual run with "testflight" ticked) |

**Install the Android build:** open the run, download `aurora-android-debug`, unzip,
and open `app-debug.apk` on the phone (allow installing from this source).

**Run the iOS build:** it is for the iOS Simulator only. On a Mac with Xcode, unzip
`aurora-ios-simulator` and drag `Aurora.app` onto a running simulator. A build for real
iPhones needs an Apple Developer account (below).

## Turning on signing

### iOS → TestFlight

1. Join the Apple Developer Program.
2. In App Store Connect, create the app with bundle ID `com.zhangligao.aurora`
   (or change `PRODUCT_BUNDLE_IDENTIFIER` in `ios/project.yml`).
3. In App Store Connect → Users and Access → Integrations, create an API key with
   the **Admin** role (cloud-managed signing needs it) and download the `.p8` file.
4. Add the repository secrets (Settings → Secrets and variables → Actions):

   | Secret | Value |
   |---|---|
   | `APPLE_TEAM_ID` | Your 10-character team ID |
   | `ASC_KEY_ID` | The API key's ID |
   | `ASC_ISSUER_ID` | The issuer ID shown above the keys |
   | `ASC_KEY_P8` | The whole contents of the `.p8` file |

5. Push to `main` (or run the Apps workflow by hand with **testflight** ticked). Xcode signs the build with
   automatic signing through the API key and uploads it; it shows up in TestFlight
   after Apple's processing (usually 10–30 minutes).

### Android → signed release

```sh
keytool -genkeypair -v -keystore release.jks -alias aurora -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.jks   # macOS: base64 -i release.jks
```

Add `ANDROID_KEYSTORE_BASE64` (the base64 output), `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` (`aurora`) and `ANDROID_KEY_PASSWORD`. Keep `release.jks` safe:
Play Store updates must be signed with the same key.

## Local development

- iOS: `brew install xcodegen && cd ios && xcodegen generate && open Aurora.xcodeproj`.
- Android: open `android/` in Android Studio, or `cd android && ./gradlew assembleDebug`.

## Not yet

A GPU globe, home-screen widgets and push alerts ("aurora likely in the next hour")
are planned next. Push needs a small addition to the backend (device registration and
a sender in the ingest job).
