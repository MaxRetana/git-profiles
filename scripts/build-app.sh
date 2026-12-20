#!/bin/zsh
# Genera "Git Profiles.app" (dist/) y la instala en ~/Applications.
# Uso: ./scripts/build-app.sh [--no-install]
set -e
ROOT="${0:A:h:h}"
APP="$ROOT/dist/Git Profiles.app"
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$(/bin/zsh -lic 'command -v node' 2>/dev/null | tail -1)"
[ -x "$NODE" ] || { echo "No se encontró node"; exit 1; }

rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Git Profiles</string>
  <key>CFBundleDisplayName</key><string>Git Profiles</string>
  <key>CFBundleIdentifier</key><string>local.gitprofiles.app</string>
  <key>CFBundleExecutable</key><string>GitProfiles</string>
  <key>GPProject</key><string>$ROOT</string>
  <key>GPNode</key><string>$NODE</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
</dict></plist>
PLIST

swiftc -O -o "$APP/Contents/MacOS/GitProfiles" "$ROOT/scripts/GitProfilesApp.swift"

# Icono: se dibuja con Python (sin dependencias) y se convierte a .icns
TMP="$(mktemp -d)"; ICONSET="$TMP/icon.iconset"; mkdir "$ICONSET"
python3 - "$TMP/icon.png" <<'PY'
import sys, zlib, struct, math
N = 1024
rows = []
dots = [(340, 300, 90), (340, 724, 90), (700, 440, 90)]
def inside_line(x, y):
    if abs(x - 340) < 28 and 300 <= y <= 724: return True
    # curva simple de la rama: segmento de (340,560) a (700,440)
    t = (x - 340) / 360
    return 0 <= t <= 1 and abs(y - (560 - 120 * t)) < 28
for y in range(N):
    row = bytearray([0])
    for x in range(N):
        # esquinas redondeadas
        m = 100; r = 180
        cx = min(max(x, m + r), N - m - r); cy = min(max(y, m + r), N - m - r)
        if not (m <= x < N - m and m <= y < N - m) or (x - cx) ** 2 + (y - cy) ** 2 > r * r:
            row += bytes((0, 0, 0, 0)); continue
        white = inside_line(x, y) or any((x - a) ** 2 + (y - b) ** 2 < c * c for a, b, c in dots)
        row += bytes((255, 255, 255, 255)) if white else bytes((int(80 - 40 * y / N), int(150 - 70 * y / N), 255 - int(40 * y / N), 255))
    rows.append(bytes(row))
raw = b''.join(rows)
def chunk(t, d): c = struct.pack('>I', len(d)) + t + d; return c + struct.pack('>I', zlib.crc32(t + d))
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
open(sys.argv[1], 'wb').write(png)
PY
for s in 16 32 128 256 512; do
  sips -z $s $s "$TMP/icon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$TMP/icon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/icon.icns"
rm -rf "$TMP"

codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "Creada: $APP"
if [ "$1" != "--no-install" ]; then
  rm -rf "$HOME/Applications/Git Profiles.app" "/Applications/Git Profiles.app"
  cp -R "$APP" /Applications/
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "/Applications/Git Profiles.app"
  mdimport "/Applications/Git Profiles.app"
  echo "Instalada en: /Applications/Git Profiles.app"
fi
