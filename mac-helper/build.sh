#!/usr/bin/env bash
# Builds "AI LimitScope Helper.app" (universal: Apple silicon + Intel) and zips it.
# Signs with MAC_SIGN_IDENTITY (Developer ID Application) when set, otherwise ad-hoc (testing only).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="$DIR/../build/mac"
rm -rf "$OUT"; mkdir -p "$OUT"
APP="$OUT/AI LimitScope Helper.app"
mkdir -p "$APP/Contents/MacOS"
swiftc -O -target arm64-apple-macos11 -o "$OUT/arm64" "$DIR/main.swift"
swiftc -O -target x86_64-apple-macos11 -o "$OUT/x86_64" "$DIR/main.swift"
lipo -create -output "$APP/Contents/MacOS/AILimitScopeDock" "$OUT/arm64" "$OUT/x86_64"
cp "$DIR/Info.plist" "$APP/Contents/Info.plist"
if [ -n "${MAC_SIGN_IDENTITY:-}" ]; then
  codesign --force --options runtime --timestamp --sign "$MAC_SIGN_IDENTITY" "$APP"
else
  codesign --force --sign - "$APP"
fi
codesign --verify --verbose "$APP"
rm -f "$OUT/../AI-LimitScope-Mac-Helper.zip"
ditto -c -k --keepParent "$APP" "$OUT/../AI-LimitScope-Mac-Helper.zip"
echo "Built $OUT/../AI-LimitScope-Mac-Helper.zip"
