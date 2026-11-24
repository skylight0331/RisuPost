#!/usr/bin/env python3
"""Fetch the Termux build of Node.js (and its shared-library closure) for Android.

NOT USED SINCE 0.4.0 (0.4.0부터 쓰지 않음): the APK runs the Rust server
(server/rust/crates/android) instead of Node; see stage.py. Kept for reference.

Android has no official Node.js binary. Termux ships a maintained one
(`nodejs-lts`) for bionic on aarch64 and x86_64, which is what PocketRisu's own
Termux install path already runs on. This script downloads that package and
its dependency closure from the official Termux apt repository, verifies each
.deb against the SHA256 in the repository index, and unpacks only what the app
needs into android/.runtime/<abi>/:

    node               the executable (packaged as jniLibs/<abi>/libnode.so)
    lib/               shared libraries it links against (real files, no symlinks)
    include/node/      headers, used to compile the better-sqlite3 addon
    etc/tls/cert.pem   CA bundle

Usage: python fetch_termux.py [x86_64] [aarch64]     (default: both)
"""
import hashlib
import io
import json
import lzma
import os
import shutil
import sys
import tarfile
import urllib.request

REPO = "https://packages.termux.dev/apt/termux-main"
ROOT_PACKAGE = "nodejs-lts"
PREFIX = "data/data/com.termux/files/usr/"
ABI = {"x86_64": "x86_64", "aarch64": "arm64-v8a"}

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID_DIR = os.path.dirname(HERE)
CACHE = os.path.join(ANDROID_DIR, ".cache", "termux")
RUNTIME = os.path.join(ANDROID_DIR, ".runtime")


def http_get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read()


def parse_index(text):
    packages = {}
    for block in text.split("\n\n"):
        entry, key = {}, None
        for line in block.splitlines():
            if line.startswith(" ") and key:
                entry[key] += "\n" + line
            elif ": " in line:
                key, value = line.split(": ", 1)
                entry[key] = value
        if "Package" in entry:
            packages[entry["Package"]] = entry
    return packages


def closure(packages, root):
    seen, todo = [], [root]
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.append(name)
        for dep in (packages[name].get("Depends") or "").split(","):
            dep = dep.strip().split(" ")[0].split("|")[0].strip()
            if dep and dep in packages:
                todo.append(dep)
    return seen


def ar_members(blob):
    """Yield (name, bytes) for each member of a .deb (ar archive)."""
    assert blob[:8] == b"!<arch>\n", "not an ar archive"
    pos = 8
    while pos + 60 <= len(blob):
        header = blob[pos:pos + 60]
        name = header[:16].decode().strip().rstrip("/")
        size = int(header[48:58].decode().strip())
        pos += 60
        yield name, blob[pos:pos + size]
        pos += size + (size & 1)


def open_data_tar(deb):
    for name, data in ar_members(deb):
        if name.startswith("data.tar"):
            if name.endswith(".xz"):
                data = lzma.decompress(data)
                return tarfile.open(fileobj=io.BytesIO(data), mode="r:")
            return tarfile.open(fileobj=io.BytesIO(data), mode="r:*")
    raise RuntimeError("no data.tar in .deb")


def wanted(rel):
    if rel == "bin/node":
        return "node"
    if rel.startswith("lib/") and "/" not in rel[4:] and ".so" in rel:
        return rel
    if rel.startswith("include/node/"):
        return rel
    if rel == "etc/tls/cert.pem":
        return rel
    return None


def unpack(arch, debs):
    out = os.path.join(RUNTIME, ABI[arch])
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    files, links = {}, {}
    for deb in debs:
        tar = open_data_tar(deb)
        for member in tar:
            path = member.name.lstrip("./")
            if not path.startswith(PREFIX):
                continue
            rel = path[len(PREFIX):]
            dest = wanted(rel)
            if not dest:
                continue
            if member.issym():
                links[dest] = member.linkname
            elif member.isfile():
                files[dest] = tar.extractfile(member).read()
    # Windows cannot create symlinks without privilege and the APK cannot hold
    # them either, so a versioned-soname symlink becomes a copy of its target.
    for dest, target in links.items():
        resolved = os.path.normpath(os.path.join(os.path.dirname(dest), target)).replace("\\", "/")
        hops = 0
        while resolved in links and hops < 8:
            resolved = os.path.normpath(
                os.path.join(os.path.dirname(resolved), links[resolved])).replace("\\", "/")
            hops += 1
        if resolved in files:
            files[dest] = files[resolved]
    for dest, data in files.items():
        full = os.path.join(out, dest)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as fh:
            fh.write(data)
    return out, files


def main():
    arches = sys.argv[1:] or ["x86_64", "aarch64"]
    manifest = {}
    for arch in arches:
        index = parse_index(http_get(
            f"{REPO}/dists/stable/main/binary-{arch}/Packages").decode("utf-8", "replace"))
        names = closure(index, ROOT_PACKAGE)
        os.makedirs(os.path.join(CACHE, arch), exist_ok=True)
        debs, pkgs = [], []
        for name in names:
            entry = index[name]
            local = os.path.join(CACHE, arch, os.path.basename(entry["Filename"]))
            blob = open(local, "rb").read() if os.path.exists(local) else None
            if blob is None or hashlib.sha256(blob).hexdigest() != entry["SHA256"]:
                blob = http_get(f"{REPO}/{entry['Filename']}")
                digest = hashlib.sha256(blob).hexdigest()
                if digest != entry["SHA256"]:
                    raise SystemExit(f"SHA256 mismatch for {entry['Filename']}: {digest}")
                with open(local, "wb") as fh:
                    fh.write(blob)
            debs.append(blob)
            pkgs.append({"name": name, "version": entry["Version"], "sha256": entry["SHA256"]})
            print(f"[{arch}] {name} {entry['Version']} ok ({len(blob)} bytes)")
        out, files = unpack(arch, debs)
        libs = sorted(f for f in files if f.startswith("lib/"))
        manifest[ABI[arch]] = {"packages": pkgs, "libs": libs}
        print(f"[{arch}] unpacked to {out}: node {len(files['node'])} bytes, {len(libs)} libs, "
              f"{sum(1 for f in files if f.startswith('include/'))} headers")
    with open(os.path.join(RUNTIME, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)


if __name__ == "__main__":
    main()
