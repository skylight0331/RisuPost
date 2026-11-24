#!/usr/bin/env python3
"""Cross-compile the better-sqlite3 native addon for Android with the NDK.

NOT USED SINCE 0.4.0 (0.4.0부터 쓰지 않음): the APK runs the Rust server
(server/rust/crates/android) instead of Node; see stage.py. Kept for reference.

better-sqlite3 publishes no Android prebuilds, and node-gyp cannot target
Android from a Windows host without a Unix make toolchain. The addon is small
(one C++ unity source plus the SQLite amalgamation), so this script compiles it
directly with the NDK's clang, using the same defines and flags its gyp files
would, against the headers of the exact Node build that fetch_termux.py
downloaded. Output: android/.runtime/<abi>/better_sqlite3.node

Usage: python build_addon.py [x86_64] [arm64-v8a]     (default: both)
Requires: ANDROID_NDK_HOME, or an NDK under %LOCALAPPDATA%/Android/Sdk/ndk.
"""
import glob
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID_DIR = os.path.dirname(HERE)
REPO = os.path.dirname(ANDROID_DIR)
RUNTIME = os.path.join(ANDROID_DIR, ".runtime")
MIN_API = 24
TRIPLE = {"x86_64": "x86_64-linux-android", "arm64-v8a": "aarch64-linux-android"}


def find_ndk():
    env = os.environ.get("ANDROID_NDK_HOME") or os.environ.get("ANDROID_NDK_ROOT")
    if env and os.path.isdir(env):
        return env
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or os.path.join(
        os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk")
    candidates = sorted(glob.glob(os.path.join(sdk, "ndk", "*")),
                        key=lambda p: [int(x) for x in re.findall(r"\d+", os.path.basename(p))])
    if not candidates:
        raise SystemExit("Android NDK not found; set ANDROID_NDK_HOME")
    return candidates[-1]


def find_better_sqlite3():
    """The package directory pnpm resolved for the server (follows the symlink)."""
    link = os.path.join(REPO, "node_modules", "better-sqlite3")
    real = os.path.realpath(link)
    if not os.path.isfile(os.path.join(real, "src", "better_sqlite3.cpp")):
        raise SystemExit("node_modules/better-sqlite3 not found; run pnpm install first")
    return real


def sqlite_defines(pkg):
    text = open(os.path.join(pkg, "deps", "defines.gypi"), encoding="utf-8").read()
    return ["-D" + d for d in re.findall(r"'([A-Z0-9_]+(?:=[^']*)?)'", text)]


def run(cmd):
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        sys.stderr.write(" ".join(cmd[:4]) + " ...\n" + result.stdout + result.stderr)
        raise SystemExit(result.returncode)
    return result


def build(abi, ndk, pkg):
    host = "windows-x86_64" if os.name == "nt" else ("darwin-x86_64" if sys.platform == "darwin" else "linux-x86_64")
    bin_dir = os.path.join(ndk, "toolchains", "llvm", "prebuilt", host, "bin")
    exe = ".exe" if os.name == "nt" else ""
    clang, clangxx = os.path.join(bin_dir, "clang" + exe), os.path.join(bin_dir, "clang++" + exe)
    target = f"--target={TRIPLE[abi]}{MIN_API}"
    headers = os.path.join(RUNTIME, abi, "include", "node")
    if not os.path.isfile(os.path.join(headers, "node.h")):
        raise SystemExit(f"{headers} missing; run fetch_termux.py first")
    work = os.path.join(ANDROID_DIR, ".cache", "addon", abi)
    os.makedirs(work, exist_ok=True)
    sqlite_dir = os.path.join(pkg, "deps", "sqlite3")
    common = [target, "-fPIC", "-O3", "-DNDEBUG", "-pthread", "-fno-strict-aliasing"]

    sqlite_obj = os.path.join(work, "sqlite3.o")
    run([clang, *common, "-std=c99", "-w", *sqlite_defines(pkg),
         "-c", os.path.join(sqlite_dir, "sqlite3.c"), "-o", sqlite_obj])

    addon_obj = os.path.join(work, "better_sqlite3.o")
    run([clangxx, *common, "-std=gnu++20", "-fno-rtti", "-fno-exceptions", "-w",
         "-DNODE_GYP_MODULE_NAME=better_sqlite3", "-DUSING_UV_SHARED=1", "-DUSING_V8_SHARED=1",
         "-DV8_DEPRECATION_WARNINGS=1", "-D_LARGEFILE_SOURCE", "-D_FILE_OFFSET_BITS=64",
         "-D__STDC_FORMAT_MACROS", "-DBUILDING_NODE_EXTENSION",
         "-I", headers, "-I", sqlite_dir,
         "-c", os.path.join(pkg, "src", "better_sqlite3.cpp"), "-o", addon_obj])

    out = os.path.join(RUNTIME, abi, "better_sqlite3.node")
    # Node/V8 symbols stay undefined here; the node executable exports them and
    # bionic resolves them when the addon is loaded.
    run([clangxx, target, "-shared", "-o", out, addon_obj, sqlite_obj,
         "-Wl,-Bsymbolic", "-Wl,--exclude-libs,ALL", "-Wl,-z,max-page-size=16384",
         "-Wl,-soname,better_sqlite3.node", "-lm", "-ldl"])
    run([os.path.join(bin_dir, "llvm-strip" + exe), "--strip-unneeded", out])
    print(f"[{abi}] {out} ({os.path.getsize(out)} bytes)")


def main():
    abis = sys.argv[1:] or ["x86_64", "arm64-v8a"]
    ndk, pkg = find_ndk(), find_better_sqlite3()
    print("NDK:", ndk)
    print("better-sqlite3:", pkg)
    for abi in abis:
        build(abi, ndk, pkg)


if __name__ == "__main__":
    main()
