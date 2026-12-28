#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/avds"
mkdir -p "$ANDROID_AVD_HOME" artifacts
image="system-images;android-35;google_apis;x86_64"
sudo chown "$(id -u)" /dev/kvm
sdkmanager --install "$image" "emulator" "platform-tools" "platforms;android-35" "build-tools;35.0.0" > "$RUNNER_TEMP/sdk.log"
echo no | avdmanager create avd --name smoke --package "$image" --device pixel_6 --force
emulator -avd smoke -no-window -no-boot-anim -no-snapshot -no-audio -no-metrics \
  -gpu swiftshader_indirect -cores 2 -memory 3072 -camera-back none -camera-front none \
  > "$RUNNER_TEMP/emulator.log" 2>&1 &
emu=$!
cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then
    tail -50 "$RUNNER_TEMP/emulator.log"
    timeout 6 adb logcat -d -s AndroidRuntime:E chromium:E || true
    timeout 6 adb exec-out screencap -p > artifacts/failure.png || true
  fi
  kill "$emu" || true
}
trap cleanup EXIT
timeout 130 adb wait-for-device
timeout 180 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
adb shell wm size 720x1560
adb shell wm density 280
adb shell input keyevent 82
adb shell wm dismiss-keyguard
sleep 7
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put secure show_ime_with_hard_keyboard 0
adb install -r build/Domolia.apk
# Run the platform's real JSON and UTF-8 parsers against offline transport fixtures.
# The fixture lives in its own DEX and is never bundled in the preview.
platform="$ANDROID_HOME/platforms/android-35/android.jar"
work="$RUNNER_TEMP/exchange-fixture"
mkdir -p "$work/classes"
javac --release 8 -encoding UTF-8 -classpath "$platform" -d "$work/classes" \
  android/src/fr/domolia/story/{Provider,Exchange,NovelAi}.java tests/ExchangeTest.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$ANDROID_HOME/build-tools/35.0.0/d8" --min-api 26 --lib "$platform" --output "$work/exchange.jar" "$work/classes.jar"
adb push "$work/exchange.jar" /data/local/tmp/domolia-exchange.jar
adb shell chmod 444 /data/local/tmp/domolia-exchange.jar
adb shell 'CLASSPATH=/data/local/tmp/domolia-exchange.jar app_process /system/bin fr.domolia.story.ExchangeTest' | tee "$work/output"
grep -q ANDROID_EXCHANGE_TESTS_PASSED "$work/output"
adb shell am start -W -n fr.domolia.story/.ReaderActivity
python3 tests/android.py
