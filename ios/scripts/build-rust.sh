#!/usr/bin/env bash
# Builds librisupost_ios.a (server/rust/crates/ios) for one Apple target and
# copies it to ios/build/rust/<target>/, where project.yml links it from.
#
#   ios/scripts/build-rust.sh aarch64-apple-ios        # device
#   ios/scripts/build-rust.sh aarch64-apple-ios-sim    # simulator (Apple Silicon)
#   ios/scripts/build-rust.sh x86_64-apple-ios         # simulator (Intel)
#
# Needs macOS with Xcode (the C parts: sqlite, ring, zstd, libwebp are built
# with the iOS SDK's clang through the cc crate) and `rustup target add <target>`.
# FAST=1: no fat LTO, more codegen units (CI simulator build, quicker).
# NO_IMAGES=1: without thumbnails/inlay compression (no libwebp), a fallback
# if that C library ever fails to build for iOS.
set -euo pipefail

target="${1:?target triple}"
here="$(cd "$(dirname "$0")" && pwd)"
ios="$(dirname "$here")"
repo="$(dirname "$ios")"

export IPHONEOS_DEPLOYMENT_TARGET="${IPHONEOS_DEPLOYMENT_TARGET:-18.0}"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$repo/server/rust/target-ios}"
# A static library is stripped when the app is linked, not here.
export CARGO_PROFILE_RELEASE_STRIP=false
if [ "${FAST:-0}" = "1" ]; then
  export CARGO_PROFILE_RELEASE_LTO=false
  export CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16
fi

cd "$repo/server/rust"
started=$(date +%s)
# --print native-static-libs: the system libraries the app must link (CI log).
RUSTFLAGS="${RUSTFLAGS:-} --print native-static-libs" \
  cargo build --locked --release -p risupost-ios --target "$target" ${NO_IMAGES:+--no-default-features}
echo "cargo build ($target): $(( $(date +%s) - started )) s"

lib="$CARGO_TARGET_DIR/$target/release/librisupost_ios.a"
test -f "$lib" || { echo "missing $lib" >&2; exit 1; }
out="$ios/build/rust/$target"
mkdir -p "$out"
cp "$lib" "$out/"
ls -l "$out/librisupost_ios.a"
# The entry points must be there (a stripped or empty archive links "fine" until it does not).
# nm exits non-zero on archive members without symbols, so its status is ignored
# and the four names are counted instead.
# --no-llvm-bc: an LTO staticlib also carries rustc's LLVM bitcode members, which
# Xcode's (older) LLVM cannot read; the linked code is in the machine-code member.
syms="$(nm -gU --no-llvm-bc "$out/librisupost_ios.a" 2>/dev/null || true)"
[ -n "$syms" ] || syms="$(nm -gU "$out/librisupost_ios.a" 2>/dev/null || true)"
found=0
for name in start stop flush open_file; do
  if grep -qE " _risupost_ios_${name}\$" <<<"$syms"; then
    echo "found _risupost_ios_${name}"
    found=$((found + 1))
  else
    echo "missing _risupost_ios_${name}" >&2
  fi
done
if [ "$found" -ne 4 ]; then
  # Diagnostics only: the app's link step is the real test (it fails on undefined symbols).
  echo "::warning::nm does not list all entry points ($found/4); diagnostics follow" >&2
  file "$out/librisupost_ios.a" || true
  lipo -info "$out/librisupost_ios.a" || true
  ar t "$out/librisupost_ios.a" | head -20 || true
  nm -g "$out/librisupost_ios.a" 2>&1 | grep -iE 'risupost_ios|error|invalid|not' | head -20 || true
  xcrun nm -gU "$out/librisupost_ios.a" 2>&1 | grep risupost_ios | head -20 || true
fi
