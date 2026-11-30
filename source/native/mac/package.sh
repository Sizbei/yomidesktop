#!/bin/sh
# Packages YomiDesktop.app for macOS (universal reader, Electron for this Mac's arch) into ../dist/
set -eu
# Signing identity: a stable one keeps macOS permission grants across rebuilds (see docs/macos/BUILD-mac.md).
id=${YOMI_SIGN_ID:-YomiDesktop Local}
security find-identity -p codesigning | grep -q "\"$id\"" || id=-
cd "$(dirname "$0")/../.."
sh native/mac/build.sh
arch=$(uname -m); [ "$arch" = "x86_64" ] && arch=x64
npx @electron/packager . YomiDesktop \
  --platform=darwin --arch="$arch" --out=../dist --overwrite \
  --app-bundle-id=io.github.yomidesktop.mac --app-version="$(node -p "require('./package.json').version")" \
  --no-asar --prune=true \
  --ignore='^/tests($|/)' --ignore='^/installer($|/)' --ignore='^/vlc-plugin($|/)' --ignore='^/native/mac($|/)' --ignore='^/native/app\.manifest$' --ignore='\.(cs|cpp|ps1|py|exe|ico)$' \
  --icon=native/mac/icon/YomiDesktop.icns --extend-info=native/mac/Info.extra.plist
app="../dist/YomiDesktop-darwin-$arch/YomiDesktop.app"
# Inside-out signature: nested code first, then the helper, then the app. Same identity everywhere, no --deep.
fw="$app/Contents/Frameworks"
sign() { codesign --force -s "$id" "$1"; }
# 1. Mach-O files (dylibs, helpers, ShipIt, ...) inside the frameworks directory.
find "$fw" -type f ! -type l | while IFS= read -r f; do
  if file -b "$f" | grep -q "Mach-O"; then sign "$f"; fi
done
# 2. helper app bundles, 3. framework bundles (deepest first so nested bundles are sealed before their parents).
find "$fw" -type d -name "*.app" -prune -print | awk '{print length, $0}' | sort -rn | cut -d' ' -f2- | while IFS= read -r b; do sign "$b"; done
find "$fw" -type d -name "*.framework" -prune -print | while IFS= read -r b; do sign "$b"; done
# 4. the reader, then 5. the app.
sign "$app/Contents/Resources/app/native/TextProbe-mac"
sign "$app"
codesign --verify --deep --strict "$app" || { echo "codesign verification FAILED for $app" >&2; exit 1; }
echo "packaged $app"
echo "signed with: $id"
[ "$id" = "-" ] && echo "Ad-hoc signature: macOS forgets the permissions after each rebuild (see docs/macos/BUILD-mac.md)."
exit 0
