#!/usr/bin/env bash
set -euo pipefail
apk=${1:-build/android/dist/Domolia-V2-preview.apk}
adb install -r "$apk"
adb shell am start -W -n fr.domolia.editions/.ReaderActivity
for attempt in $(seq 1 40); do
  adb shell uiautomator dump /sdcard/domolia-window.xml >/dev/null 2>&1 || true
  if adb shell cat /sdcard/domolia-window.xml | grep -q 'Créer un livre'; then
    echo "La bibliothèque V2 est lisible via l’accessibilité Android."
    exit 0
  fi
  sleep 2
done
adb logcat -d -s AndroidRuntime chromium | tail -120
exit 1

