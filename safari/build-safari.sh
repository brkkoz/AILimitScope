#!/usr/bin/env bash
# Converts extension/ into a Safari Web Extension app with Apple's converter and builds it.
# The result is unsigned (testing: Safari > Develop > Allow Unsigned Extensions).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/build/safari"
rm -rf "$OUT"; mkdir -p "$OUT"
SRC="$OUT/extension"
cp -R "$ROOT/extension" "$SRC"
rm -rf "$SRC/tests" "$SRC/helper" "$SRC/offline-worker"
python3 "$ROOT/safari/safari_manifest.py" "$SRC/manifest.json"
xcrun safari-web-extension-converter "$SRC" --project-location "$OUT/project" \
  --app-name "AI LimitScope" --bundle-identifier com.ailimitscope.safari \
  --macos-only --copy-resources --no-open --no-prompt --force
python3 "$ROOT/safari/fix_bundle_ids.py" "$OUT/project" com.ailimitscope.safari
PROJ="$(find "$OUT/project" -maxdepth 3 -name '*.xcodeproj' | head -1)"
SCHEME="$(xcodebuild -list -json -project "$PROJ" | python3 -c 'import json,sys;print(json.load(sys.stdin)["project"]["schemes"][0])')"
xcodebuild -project "$PROJ" -scheme "$SCHEME" -configuration Release -derivedDataPath "$OUT/dd" \
  CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO build
APP="$(find "$OUT/dd/Build/Products/Release" -maxdepth 1 -name '*.app' | head -1)"
codesign --force --deep --sign - "$APP"
rm -f "$ROOT/build/AI-LimitScope-Safari.zip"
ditto -c -k --keepParent "$APP" "$ROOT/build/AI-LimitScope-Safari.zip"
echo "Built $ROOT/build/AI-LimitScope-Safari.zip"
