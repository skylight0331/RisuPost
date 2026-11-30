#!/usr/bin/env bash
# Packs an unsigned device build into an .ipa (Payload/RisuPost.app, zipped).
# It cannot be installed as is: the user re-signs it with their own Apple ID
# (AltStore, SideStore, Sideloadly). See ios/README.md.
#
#   ios/scripts/make-ipa.sh <path to RisuPost.app> <output .ipa>
set -euo pipefail

app="${1:?RisuPost.app}"
ipa="${2:?output .ipa}"
test -d "$app" || { echo "missing $app" >&2; exit 1; }
test -f "$app/payload.zip" || { echo "$app has no payload.zip (the screen)" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/Payload"
# ditto keeps the bundle exactly (symlinks, permissions).
ditto "$app" "$work/Payload/RisuPost.app"
# Nothing of a signature may be left half-done.
rm -rf "$work/Payload/RisuPost.app/_CodeSignature"
mkdir -p "$(dirname "$ipa")"
rm -f "$ipa"
(cd "$work" && ditto -c -k --sequesterRsrc --keepParent Payload "payload.ipa")
mv "$work/payload.ipa" "$ipa"
ls -l "$ipa"
shasum -a 256 "$ipa" | tee "$ipa.sha256"
# What went in (CI log).
/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' -c 'Print :CFBundleShortVersionString' -c 'Print :RisuPostVersion' -c 'Print :MinimumOSVersion' "$app/Info.plist" || true
lipo -info "$app/RisuPost" || true
