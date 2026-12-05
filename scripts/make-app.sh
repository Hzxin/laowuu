#!/bin/bash
# Build Laowuu.app for this machine.
#
# The bundle is a thin launcher around the project folder, so it has to know
# where the project lives — that is why it is generated instead of committed.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/Laowuu.app"
ELECTRON="$ROOT/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
SRC_ICON="$ROOT/src/assets/pet-icon.png"

if [ ! -x "$ELECTRON" ]; then
  echo "Electron is not installed. Run 'npm install' first." >&2
  exit 1
fi

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# Build a real .icns from the cat PNG (macOS ships sips + iconutil).
if [ -f "$SRC_ICON" ]; then
  ICONSET="$(mktemp -d)/laowuu.iconset"
  mkdir -p "$ICONSET"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$SRC_ICON" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null 2>&1 || true
    sips -z "$((size * 2))" "$((size * 2))" "$SRC_ICON" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || true
  done
  iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/laowuu.icns" >/dev/null 2>&1 \
    || cp "$SRC_ICON" "$APP/Contents/Resources/laowuu.icns"
fi

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>Laowuu</string>
  <key>CFBundleIdentifier</key>
  <string>local.laowuu.desktoppet</string>
  <key>CFBundleName</key>
  <string>Laowuu</string>
  <key>CFBundleDisplayName</key>
  <string>Laowuu</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleVersion</key>
  <string>0.1.0</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1.0</string>
  <key>CFBundleIconFile</key>
  <string>laowuu</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSSupportsAutomaticGraphicsSwitching</key>
  <true/>
</dict>
</plist>
PLIST

cat > "$APP/Contents/MacOS/Laowuu" <<LAUNCHER
#!/bin/bash
# Laowuu.app launcher — runs Electron from the project folder.
PROJECT="$ROOT"
ELECTRON="\$PROJECT/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
LOG="\$HOME/.laowuu/laowuu.log"

unset NODE_OPTIONS
unset ELECTRON_RUN_AS_NODE

mkdir -p "\$HOME/.laowuu"
cd "\$PROJECT" || exit 1
exec "\$ELECTRON" "\$PROJECT" "\$@" >>"\$LOG" 2>&1
LAUNCHER

chmod +x "$APP/Contents/MacOS/Laowuu"
echo "Created $APP"
echo "Open it with: open \"$APP\""
