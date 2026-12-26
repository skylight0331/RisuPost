#!/usr/bin/env python3
"""Stage everything the APK embeds (0.4.0: native Rust server, no Node).

Writes (all gitignored):
    app/src/main/jniLibs/<abi>/librisupost_android.so   the server (server/rust/crates/android),
                                                        built with `cargo ndk --platform 24`
    app/src/main/assets/payload.zip                     dist/ (the screen) under dist/, without source maps,
                                                        deflated; stored as-is in the APK (noCompress "zip")
                                                        and served by the server straight from the APK
                                                        (Config.app_zip; AppFiles.kt unpacks only as a fallback)
    app/src/main/assets/payload.json                    {"id": content hash, "files": entry count}

Needs: Rust with the Android targets (`rustup target add aarch64-linux-android
x86_64-linux-android`), cargo-ndk, the Android NDK, and `pnpm build` in the
repo root (dist/). fetch_termux.py and build_addon.py are not used any more.

Usage: python stage.py [--no-cargo] [x86_64] [arm64-v8a]     (default: both)
    --no-cargo   reuse the .so files already built in server/rust/target-android
"""
import glob
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID_DIR = os.path.dirname(HERE)
REPO = os.path.dirname(ANDROID_DIR)
MAIN = os.path.join(ANDROID_DIR, "app", "src", "main")
RUST = os.path.join(REPO, "server", "rust")
CARGO_TARGET = os.path.join(RUST, "target-android")
MIN_API = 24
TRIPLE = {"x86_64": "x86_64-linux-android", "arm64-v8a": "aarch64-linux-android"}
LIB = "librisupost_android.so"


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


def build_native(abis):
    cmd = ["cargo", "ndk"]
    for abi in abis:
        cmd += ["-t", abi]
    cmd += ["--platform", str(MIN_API), "build", "--profile", "release-small", "-p", "risupost-android"]
    # libsqlite3-sys hardcodes -DSQLITE_TEMP_STORE=3 on Android, which silently
    # ignores PRAGMA temp_store = FILE and forces VACUUM + sorters into RAM (OOM).
    # Override to TEMP_STORE=1 (file by default, runtime-configurable) so temp DBs
    # spill to SQLITE_TMPDIR on flash instead of killing the process.
    extra_sqlite = "-USQLITE_TEMP_STORE -DSQLITE_TEMP_STORE=1"
    existing_sqlite = os.environ.get("LIBSQLITE3_FLAGS", "").strip()
    sqlite_flags = f"{existing_sqlite} {extra_sqlite}".strip() if existing_sqlite else extra_sqlite
    env = {
        **os.environ,
        "CARGO_TARGET_DIR": CARGO_TARGET,
        "ANDROID_NDK_HOME": find_ndk(),
        "LIBSQLITE3_FLAGS": sqlite_flags,
    }
    print("$ " + " ".join(cmd))
    started = time.time()
    subprocess.run(cmd, cwd=RUST, env=env, check=True)
    print(f"cargo ndk: {time.time() - started:.0f} s")


def max_load_align(path):
    """Largest PT_LOAD alignment of a 64-bit little-endian ELF (16 KiB pages need >= 0x4000)."""
    with open(path, "rb") as fh:
        head = fh.read(64)
        if head[:4] != b"\x7fELF" or head[4] != 2:
            raise SystemExit(f"{path} is not a 64-bit ELF")
        phoff, = struct.unpack_from("<Q", head, 0x20)
        phentsize, phnum = struct.unpack_from("<HH", head, 0x36)
        best = 0
        for i in range(phnum):
            fh.seek(phoff + i * phentsize)
            ph = fh.read(phentsize)
            p_type, = struct.unpack_from("<I", ph, 0)
            if p_type == 1:
                best = max(best, struct.unpack_from("<Q", ph, 0x30)[0])
        return best


def stage_native(abi):
    src = os.path.join(CARGO_TARGET, TRIPLE[abi], "release-small", LIB)
    if not os.path.isfile(src):
        # Fallback if built manually with --release
        alt = os.path.join(CARGO_TARGET, TRIPLE[abi], "release", LIB)
        if os.path.isfile(alt):
            src = alt
    if not os.path.isfile(src):
        raise SystemExit(f"{src} missing; run without --no-cargo")
    out = os.path.join(MAIN, "jniLibs", abi)
    # Also removes 0.3.1's libnode.so and libpr_*.so.
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    shutil.copyfile(src, os.path.join(out, LIB))
    align = max_load_align(src)
    note = "" if align >= 0x4000 else "  WARNING: not 16 KiB aligned"
    print(f"[{abi}] jniLibs/{LIB}: {os.path.getsize(src) / 1e6:.1f} MB, LOAD align 0x{align:x}{note}")


def payload_files():
    """Yield (archive name, source path) for the screen the server serves."""
    dist = os.path.join(REPO, "dist")
    index = os.path.join(dist, "index.html")
    if not os.path.isfile(index):
        raise SystemExit("dist/index.html missing; run `pnpm build` in the repo root")
    print("dist built " + time.strftime("%Y-%m-%d %H:%M", time.localtime(os.path.getmtime(index))))
    for base, dirs, files in os.walk(dist):
        dirs.sort()
        for name in sorted(files):
            if name.endswith(".map"):
                continue
            full = os.path.join(base, name)
            yield "dist/" + os.path.relpath(full, dist).replace("\\", "/"), full


def stage_payload():
    assets = os.path.join(MAIN, "assets")
    # 0.3.1 leftovers (Node payload id and runtime map).
    for old in ("payload.id", "runtime.json"):
        try:
            os.remove(os.path.join(assets, old))
        except FileNotFoundError:
            pass
    os.makedirs(assets, exist_ok=True)
    target = os.path.join(assets, "payload.zip")
    count, raw = 0, 0
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for name, source in payload_files():
            # The server serves the zip in place and builds ETag/Last-Modified
            # from the entry time (DOS time, read as UTC), so it must change when
            # a file changes: use the file's mtime, not a fixed date (a same-size
            # edit would otherwise keep its ETag across an update). Identical
            # dist (same mtimes) still gives the same payload id.
            stamp = time.gmtime(max(os.path.getmtime(source), 315532800))[:6]
            info = zipfile.ZipInfo(name, date_time=stamp)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(source, "rb") as fh:
                data = fh.read()
            archive.writestr(info, data)
            count += 1
            raw += len(data)
    digest = hashlib.sha256(open(target, "rb").read()).hexdigest()[:16]
    with open(os.path.join(assets, "payload.json"), "w") as fh:
        json.dump({"id": digest, "files": count}, fh)
    print(f"payload: {count} files, {raw / 1e6:.1f} MB raw, "
          f"{os.path.getsize(target) / 1e6:.1f} MB zipped, id {digest}")


def main():
    args = sys.argv[1:]
    cargo = "--no-cargo" not in args
    abis = [a for a in args if not a.startswith("--")] or ["x86_64", "arm64-v8a"]
    for abi in abis:
        if abi not in TRIPLE:
            raise SystemExit(f"unknown ABI {abi}; one of {', '.join(TRIPLE)}")
    if cargo:
        build_native(abis)
    for abi in abis:
        stage_native(abi)
    stage_payload()


if __name__ == "__main__":
    main()
