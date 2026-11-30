#!/bin/sh
# Packages YomiDesktop.app for macOS (universal reader, Electron for this Mac's arch) into ../dist/
set -eu
cd "$(dirname "$0")/../.."
sh native/mac/build.sh
arch=$(uname -m); [ "$arch" = "x86_64" ] && arch=x64
npx @electron/packager . YomiDesktop \
  --platform=darwin --arch="$arch" --out=../dist --overwrite \
  --app-bundle-id=io.github.yomidesktop.mac --app-version="$(node -p "require('./package.json').version")" \
  --no-asar --prune=true \
  --ignore='^/tests($|/)' --ignore='^/installer($|/)' --ignore='^/vlc-plugin($|/)' --ignore='\.(cs|cpp|ps1|py|exe|ico)$' \
  --extend-info=native/mac/Info.extra.plist
app="../dist/YomiDesktop-darwin-$arch/YomiDesktop.app"
# Inside-out ad-hoc signature: the reader first, then the app.
codesign --force -s - "$app/Contents/Resources/app/native/TextProbe-mac"
codesign --force -s - "$app"
echo "packaged $app"
echo "After a rebuild macOS may keep a stale grant: tccutil reset Accessibility io.github.yomidesktop.mac"
