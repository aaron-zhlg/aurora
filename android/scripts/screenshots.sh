#!/usr/bin/env bash
# Installs the debug APK on a running emulator and screenshots each tab.
set -u
APK=app/build/outputs/apk/debug/app-debug.apk
OUT=${1:-shots}
mkdir -p "$OUT"
adb install -r "$APK"
adb shell pm grant app.aurora.forecast android.permission.ACCESS_COARSE_LOCATION
adb emu geo fix 18.96 69.65
sleep 3
for tab in forecast sky places; do
  adb shell am force-stop app.aurora.forecast
  adb shell am start -W -n app.aurora.forecast/.MainActivity --es tab "$tab"
  sleep 20
  adb exec-out screencap -p > "$OUT/android-$tab.png"
done
adb logcat -d -s AndroidRuntime:E > "$OUT/android-crashes.txt" || true
