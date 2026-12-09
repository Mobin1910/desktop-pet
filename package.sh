#!/bin/bash
# Builds a universal Desktop Pet.app and wraps it in a zip you can send to
# someone else, with setup instructions alongside it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$ROOT/dist"
APP="$ROOT/build/Desktop Pet.app"
VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$ROOT/Resources/Info.plist" 2>/dev/null || echo 1.0)"
STAGE="$OUT/stage"

"$ROOT/build.sh" --universal

echo "==> staging"
rm -rf "$OUT"; mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"

cat > "$STAGE/READ ME FIRST.txt" <<'TXT'
Desktop Pet
===========

Upload any PNG and it becomes a small companion that lives on your desktop,
above your other windows, and nudges you gently about water, moving, and
whatever you said you wanted to get done today.

Requires macOS 13 or later. Works on Apple Silicon and Intel.


SETTING IT UP  (one extra step, sorry — see WHY below)
------------------------------------------------------

1. Drag "Desktop Pet.app" into your Applications folder.

2. Open Terminal and paste this line, then press Return:

       xattr -cr "/Applications/Desktop Pet.app"

3. Open it from Applications as normal.

The pet appears in your menu bar (a small paw). First launch walks you through
picking a character in about a minute.


WHY STEP 2
----------

This app isn't signed with a paid Apple Developer certificate, so macOS marks
anything downloaded as quarantined and refuses to open it. That one command
removes the quarantine flag for this app only. It does not disable any security
setting on your Mac.

If you'd rather not use Terminal: right-click the app, choose Open, then go to
System Settings > Privacy & Security and click "Open Anyway". On recent macOS
versions the Terminal command is more reliable.


USING IT
--------

  Click           pet it — it reacts
  Double-click    today's checklist
  Right-click     offer it a treat
  Drag            it dangles and swings; it does not enjoy being dropped
  Menu bar        talk to it, check in, pause reminders, settings

  Cmd+Opt+P       talk to it now
  Cmd+Opt+N       add a task
  Cmd+Opt+T       today's tasks
  Cmd+Opt+M       pause / resume reminders

Everything is stored locally, on your Mac only:

  ~/Library/Application Support/DesktopPet/

No account, no server, nothing leaves the machine. To remove it completely,
delete the app and that folder.


TWO SETTINGS WORTH CHANGING FIRST
---------------------------------

Settings > My Pet > Personality
  Eight voices. "Normal" is the default. "Nirmala Tai" is a satirical Hinglish
  personality and is deliberately rude — try it and see.

Settings > Wellbeing
  Reminder windows default to 10:00-18:00. If you work outside those hours,
  widen them or you will never hear from it.
TXT

echo "==> zipping"
# ditto is Apple's own archiver: it preserves the bundle, its symlinks and the
# code signature. `zip -r` can quietly corrupt an .app.
( cd "$STAGE" && ditto -c -k --sequesterRsrc --keepParent \
    "Desktop Pet.app" "$OUT/DesktopPet-$VER-universal.zip" )
cp "$STAGE/READ ME FIRST.txt" "$OUT/"

rm -rf "$STAGE"
echo
echo "==> ready to send:"
ls -lh "$OUT" | tail -3 | sed 's/^/    /'
echo
echo "    architectures: $(lipo -archs "$APP/Contents/MacOS/DesktopPet")"
echo "    send the .zip — the instructions are inside it too"
