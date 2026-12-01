#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
bt=${DOMOLIA_BUILD_TOOLS:-$sdk/build-tools/35.0.0}
jar=${DOMOLIA_ANDROID_JAR:-$sdk/platforms/android-35/android.jar}
out=build/android
mkdir -p "$out"/{classes,dex,dist}
rm -rf "$out/classes" "$out/dex"
mkdir -p "$out/classes" "$out/dex"
"$bt/aapt2" compile --dir android/res -o "$out/resources.zip"
"$bt/aapt2" link -I "$jar" --manifest android/AndroidManifest.xml --min-sdk-version 28 --target-sdk-version 35 --version-code "${DOMOLIA_VERSION_CODE:-20001}" -A app -o "$out/unsigned.apk" "$out/resources.zip"
mapfile -t sources < <(find android/src -name '*.java' | sort)
if [[ -n "${DOMOLIA_ECJ:-}" ]]; then
  java -jar "$DOMOLIA_ECJ" -source 1.8 -target 1.8 -proc:none -classpath "$jar" -d "$out/classes" "${sources[@]}"
else
  javac -encoding UTF-8 -source 8 -target 8 -classpath "$jar" -d "$out/classes" "${sources[@]}"
fi
mapfile -t classes < <(find "$out/classes" -name '*.class' | sort)
"$bt/d8" --min-api 28 --lib "$jar" --output "$out/dex" "${classes[@]}"
(cd "$out/dex" && zip -q -0 ../unsigned.apk classes.dex)
"$bt/zipalign" -f -p 4 "$out/unsigned.apk" "$out/aligned.apk"
if [[ -z "${DOMOLIA_KEYSTORE:-}" ]]; then
  DOMOLIA_KEYSTORE="$out/preview.jks"
  export DOMOLIA_STORE_PASSWORD=android DOMOLIA_KEY_PASSWORD=android DOMOLIA_KEY_ALIAS=preview
  if [[ ! -f "$DOMOLIA_KEYSTORE" ]]; then
    keytool -genkeypair -keystore "$DOMOLIA_KEYSTORE" -storepass:env DOMOLIA_STORE_PASSWORD -keypass:env DOMOLIA_KEY_PASSWORD -alias preview -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Domolia Local Preview" >/dev/null
  fi
fi
"$bt/apksigner" sign --ks "$DOMOLIA_KEYSTORE" --ks-key-alias "$DOMOLIA_KEY_ALIAS" --ks-pass env:DOMOLIA_STORE_PASSWORD --key-pass env:DOMOLIA_KEY_PASSWORD --out "$out/dist/Domolia-V2-preview.apk" "$out/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs "$out/dist/Domolia-V2-preview.apk"

