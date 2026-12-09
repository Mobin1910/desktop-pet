#!/bin/bash
# Builds Desktop Pet.app — no Xcode project, just swiftc + a bundle layout.
#
#   ./build.sh              native architecture only (fast, for development)
#   ./build.sh --universal  arm64 + x86_64, for sharing with anyone
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP="$ROOT/build/Desktop Pet.app"
MACOS="$APP/Contents/MacOS"
RES="$APP/Contents/Resources"
OBJ="$ROOT/build/obj"

UNIVERSAL=0
[ "${1:-}" = "--universal" ] && UNIVERSAL=1

echo "==> cleaning"
rm -rf "$ROOT/build"
mkdir -p "$MACOS" "$RES" "$OBJ"

compile_arch () {
  local arch="$1"
  echo "    compiling $arch"
  swiftc \
    -O -wmo \
    -target "${arch}-apple-macosx13.0" \
    -framework AppKit -framework WebKit -framework Carbon \
    -framework ServiceManagement -framework UserNotifications \
    -o "$OBJ/DesktopPet-$arch" \
    "$ROOT"/Sources/*.swift
}

echo "==> compiling Swift shell"
if [ "$UNIVERSAL" = "1" ]; then
  compile_arch arm64
  compile_arch x86_64
  # A single fat binary runs natively on Apple Silicon and on Intel Macs.
  lipo -create -output "$MACOS/DesktopPet" \
    "$OBJ/DesktopPet-arm64" "$OBJ/DesktopPet-x86_64"
else
  compile_arch "$(uname -m)"
  cp "$OBJ/DesktopPet-$(uname -m)" "$MACOS/DesktopPet"
fi
rm -rf "$OBJ"

echo "==> assembling bundle"
cp "$ROOT/Resources/Info.plist" "$APP/Contents/Info.plist"
cp -R "$ROOT/Web" "$RES/Web"
# Characters shipped with the app — a personality can bring its own face.
[ -d "$ROOT/Resources/characters" ] && cp -R "$ROOT/Resources/characters" "$RES/characters"

echo "==> ad-hoc signing"
# There is no Developer ID on this machine, so the signature is ad-hoc. That is
# fine locally; anyone else will have to clear the quarantine flag once. See
# package.sh, which ships those instructions alongside the app.
codesign --force --deep --sign - "$APP" 2>/dev/null || echo "   (codesign skipped)"

echo "==> done: $APP"
echo "    architectures: $(lipo -archs "$MACOS/DesktopPet")"
du -sh "$APP"
