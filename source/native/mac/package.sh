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
# Inside-out signature: the reader first, then the app.
codesign --force -s "$id" "$app/Contents/Resources/app/native/TextProbe-mac"
codesign --force -s "$id" "$app"
echo "packaged $app"
echo "signed with: $id"
[ "$id" = "-" ] && echo "Ad-hoc signature: macOS forgets the permissions after each rebuild (see docs/macos/BUILD-mac.md)."
exit 0
