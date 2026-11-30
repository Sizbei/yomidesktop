#!/bin/sh
# Builds the macOS reader as a universal binary: native/TextProbe-mac
set -eu
# Signing identity: a stable one keeps macOS permission grants across rebuilds (see docs/macos/BUILD-mac.md).
id=${YOMI_SIGN_ID:-YomiDesktop Local}
security find-identity -p codesigning | grep -q "\"$id\"" || id=-
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for arch in arm64 x86_64; do
  xcrun swiftc -O -target "$arch-apple-macos14.0" TextProbe.swift -o "$tmp/TextProbe-$arch"
done
lipo -create "$tmp/TextProbe-arm64" "$tmp/TextProbe-x86_64" -output ../TextProbe-mac
codesign --force -s "$id" ../TextProbe-mac
echo "built native/TextProbe-mac"
