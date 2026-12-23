#!/usr/bin/env bash
# Сборка VCO.apk — Android-оболочка (WebView) вокруг index.html.
# Зависимости (все ставятся без Android SDK):
#   1) pip install jdk4py                       → Java + keytool
#   2) npm-пакет @postar/apktool-node           → apktool.jar + apksigner.jar (в lib/)
# ВНИМАНИЕ: index.html в assets должен быть APK-версией:
#   - CDN three.js → libs/*.js (локальные копии)
#   - firebase-скрипты удалены (игра работает офлайн)
#   - loading.jpg — локальный фон загрузки
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
JAVA_BIN="${JAVA_HOME:-$(python3 -c 'import jdk4py;print(jdk4py.JAVA_HOME)')}/bin/java"
TOOLS="${APK_TOOLS:-/tmp/apkbuild}"
PROJ="$TOOLS/vco-proj"
# Ключ подписи в Git не попадает (.gitignore). Не теряй его: без него новый APK не встанет поверх старого.
KEYSTORE="${VCO_KEYSTORE:-$HERE/vco.keystore}"
rm -rf "$PROJ"; mkdir -p "$PROJ"
cp -r "$HERE/smali" "$HERE/res" "$PROJ/"
cp "$HERE/AndroidManifest.xml" "$HERE/apktool.yml" "$PROJ/"
cp -r "$TOOLS/assets-src/." "$PROJ/assets/" 2>/dev/null || { echo "положи подготовленные assets в $TOOLS/assets-src (index.html + loading.jpg + libs/)"; exit 1; }
"$JAVA_BIN" -jar "$TOOLS/postar/lib/apktool.jar" b "$PROJ" -o "$TOOLS/VCO.unsigned.apk"
python3 "$HERE/zipalign.py" "$TOOLS/VCO.unsigned.apk" "$TOOLS/VCO.aligned.apk"
[ -f "$KEYSTORE" ] || "$(dirname "$JAVA_BIN")/keytool" -genkeypair -keystore "$KEYSTORE" -storepass vco12345 -keypass vco12345 -alias vco -dname "CN=VCO Games, O=VCO, C=RU" -keyalg RSA -keysize 2048 -validity 10000
"$JAVA_BIN" -jar "$TOOLS/postar/lib/apksigner.jar" sign --ks "$KEYSTORE" --ks-key-alias vco --ks-pass pass:vco12345 --key-pass pass:vco12345 --out "$TOOLS/VCO.apk" "$TOOLS/VCO.aligned.apk"
python3 "$HERE/zipalign.py" --check "$TOOLS/VCO.apk"
"$JAVA_BIN" -jar "$TOOLS/postar/lib/apksigner.jar" verify --verbose "$TOOLS/VCO.apk" | head -4
echo "Готово: $TOOLS/VCO.apk"
