#!/usr/bin/env bash
# Build the self-contained WebView client with Android SDK tools and JDK 17+.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set ANDROID_HOME to the Android SDK}}"
platform="$sdk/platforms/android-35/android.jar"
tools="$sdk/build-tools/35.0.0"
out="$PWD/build"
apk="$out/Domolia.apk"
mkdir -p "$out"
tmp="$(mktemp -d "$out/work.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/classes" "$tmp/dex"
test -f "$platform"
test -s app/index.html
"$tools/aapt2" compile --dir android/res -o "$tmp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml \
  --version-code "${VERSION_CODE:-1}" --version-name "0.1.${VERSION_CODE:-1}" \
  -A app -o "$tmp/base.apk" "$tmp/res.zip"
mapfile -t sources < <(find android/src -name '*.java' -print | sort)
javac -encoding UTF-8 --release 8 -classpath "$platform" -d "$tmp/classes" "${sources[@]}"
jar cf "$tmp/app.jar" -C "$tmp/classes" .
"$tools/d8" --min-api 26 --lib "$platform" --output "$tmp/dex" "$tmp/app.jar"
(cd "$tmp/dex" && zip -q -0 "$tmp/base.apk" classes.dex)
"$tools/zipalign" -f -P 16 4 "$tmp/base.apk" "$tmp/aligned.apk"
signed=false
if [[ -n "${DOMOLIA_KEYSTORE_B64:-}" ]]; then
  printf '%s' "$DOMOLIA_KEYSTORE_B64" | base64 --decode > "$tmp/key.p12"
  : "${DOMOLIA_KEY_PASSWORD:?Signing password is required}"
  export DOMOLIA_KEY_PASSWORD
  sign_args=(--ks "$tmp/key.p12" --ks-pass env:DOMOLIA_KEY_PASSWORD)
  signed=true
elif [[ -n "${ANDROID_KEYSTORE_BASE64:-}" ]]; then
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$tmp/key.jks"
  : "${ANDROID_KEYSTORE_PASSWORD:?Android keystore password is required}"
  : "${ANDROID_KEY_ALIAS:?Android key alias is required}"
  export ANDROID_KEYSTORE_PASSWORD
  export ANDROID_KEY_PASSWORD="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  keytool -list -keystore "$tmp/key.jks" -storepass:env ANDROID_KEYSTORE_PASSWORD \
    -alias "$ANDROID_KEY_ALIAS" > /dev/null
  sign_args=(--ks "$tmp/key.jks" --ks-key-alias "$ANDROID_KEY_ALIAS"
    --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD)
  signed=true
else
  export DOMOLIA_KEY_PASSWORD="$(openssl rand -hex 24)"
  keytool -genkeypair -noprompt -keystore "$tmp/key.p12" -storetype PKCS12 \
    -storepass:env DOMOLIA_KEY_PASSWORD -alias preview -keyalg RSA -keysize 3072 -validity 3650 \
    -dname "CN=Domolia Preview"
  sign_args=(--ks "$tmp/key.p12" --ks-pass env:DOMOLIA_KEY_PASSWORD)
fi
"$tools/apksigner" sign "${sign_args[@]}" --out "$apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$apk"
"$tools/zipalign" -c -P 16 4 "$apk"
"$tools/aapt2" dump badging "$apk" > "$tmp/info"
grep -F "package: name='fr.domolia.story'" "$tmp/info"
grep -F "launchable-activity: name='fr.domolia.story.ReaderActivity'" "$tmp/info"
grep -F "uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'" "$tmp/info"
for part in classes.dex assets/index.html assets/ui.js assets/story.js assets/requests.js assets/traces.js assets/logview.js assets/i18n.js assets/updates.js; do
  unzip -p "$apk" "$part" > "$tmp/part"
  test -s "$tmp/part"
done
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "signed=$signed" >> "$GITHUB_OUTPUT"
fi
sha256sum "$apk"
