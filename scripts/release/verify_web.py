"""Verify that packaged RisuPost screens include the requested production build."""
import argparse
import hashlib
import io
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from zipfile import ZipFile


def require(ok, why):
    if not ok:
        raise ValueError(why)


class VersionMarker(HTMLParser):
    def __init__(self):
        super().__init__()
        self.versions = []

    def handle_starttag(self, tag, attrs):
        if tag == "meta" and dict(attrs).get("name") == "risupost-version":
            self.versions.append(dict(attrs).get("content"))


def check_web(content, version, prefix="dist/"):
    files = {}
    markers = VersionMarker()
    legacy = version.startswith("0.")
    has_version = False
    for info in content.infolist():
        name = info.filename
        if info.is_dir():
            continue
        require(name.startswith(prefix), "unexpected web path " + name)
        key = name[len(prefix):]
        require(key and not key.startswith("/") and "\\" not in key and ".." not in key.split("/"),
                "invalid web path " + name)
        require(key not in files, "duplicate web entry " + name)
        require(not key.endswith(".map"), "source map in " + name)
        data = content.read(info)
        files[key] = hashlib.sha256(data).digest()
        if key.endswith(".js.frames.json"):
            # Release diagnostics contain only project paths and integer runs.
            # Never ship raw source bodies, machine paths or symbol tables.
            index = json.loads(data)
            require(isinstance(index, dict) and set(index) == {"files", "lines"}, "invalid line index " + name)
            paths = index["files"]
            require(isinstance(paths, list) and paths and all(
                isinstance(p, str) and re.fullmatch(r"src/[\w./-]+\.(?:ts|js|svelte)", p) and ".." not in p
                for p in paths), "invalid line index paths in " + name)
            require(isinstance(index["lines"], dict) and all(
                line.isdecimal() and isinstance(row, list) and len(row) % 3 == 0 and
                all(type(n) is int for n in row) for line, row in index["lines"].items()
            ), "invalid line index entries in " + name)
        if key.endswith((".js", ".mjs", ".html")):
            require(b"__risupostTest" not in data, "test hooks in " + name)
            if key == "index.html":
                markers.feed(data.decode("utf-8"))
                markers.close()
            if legacy and re.search(rb"""["'`]""" + re.escape(version.encode()) + rb"""["'`]""", data):
                has_version = True
    for key in files:
        if key.endswith(".js.frames.json"):
            require(key.removesuffix(".frames.json") in files, "orphan line index " + key)
    # Previous releases predate the marker. For 1.x the JS bundle can also
    # contain dependency version literals, so require the dedicated marker.
    if not legacy:
        has_version = markers.versions == [version]
    require(content.getinfo(prefix + "index.html").file_size > 0 and has_version,
            "missing index or incorrect web version " + version)
    return files


def check_apk(path, version):
    with ZipFile(path) as apk:
        raw = apk.read("assets/payload.zip")
        metadata = json.loads(apk.read("assets/payload.json"))
        require(hashlib.sha256(raw).hexdigest()[:16] == metadata["id"], "incorrect APK payload id")
        with ZipFile(io.BytesIO(raw)) as web:
            files = check_web(web, version)
            require(len(files) == metadata["files"], "incorrect APK web file count")
            return files


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("arm", type=Path)
    parser.add_argument("x86", type=Path)
    parser.add_argument("--desktop-zip", type=Path)
    args = parser.parse_args()
    screen = check_apk(args.arm, args.version)
    require(screen == check_apk(args.x86, args.version), "Android screens differ")
    if args.desktop_zip:
        with ZipFile(args.desktop_zip) as ui:
            require(screen == check_web(ui, args.version, ""), "Windows and Android screens differ")
    print(f"Verified {len(screen)} web files per app, version {args.version}")
