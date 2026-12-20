#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/avds"
mkdir -p "$ANDROID_AVD_HOME" artifacts
image="system-images;android-35;google_apis;x86_64"
sudo chown "$(id -u)" /dev/kvm
sdkmanager --install "$image" "emulator" "platform-tools" > "$RUNNER_TEMP/sdk.log"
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
adb shell am start -W -n fr.domolia.story/.ReaderActivity
python3 tests/android.py
