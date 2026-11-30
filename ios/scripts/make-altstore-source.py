#!/usr/bin/env python3
"""Fills ios/altstore/source.json (the template) for one release and writes
an AltStore / SideStore source. Standard library only.

    python3 ios/scripts/make-altstore-source.py --ipa <file.ipa> --out <source.json>
        [--version 0.8.0] [--date 2026-12-01] [--previous <published source.json>]

- version: src-tauri/tauri.conf.json (as the app), unless given.
- downloadURL: https://github.com/<release-repo.txt>/releases/download/v<version>/<ipa file name>
  (the IPA must be attached to that release under the same name).
- size: the IPA's size in bytes; date: today (UTC) unless given.
- appPermissions.privacy: the *UsageDescription keys of ios/RisuPost/Info.plist,
  so they match the IPA (AltStore refuses an app whose permissions differ).
  entitlements: none (the IPA is unsigned; the re-signing tool adds the
  team / application identifier, which need not be listed).
- --previous: keeps the versions already published there after the new one
  (AltStore takes the first entry as the latest).

Format: https://faq.altstore.io/developers/make-a-source
"""
import argparse
import datetime
import json
import os
import plistlib
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
IOS = os.path.dirname(HERE)
REPO = os.path.dirname(IOS)
TEMPLATE = os.path.join(IOS, "altstore", "source.json")
INFO_PLIST = os.path.join(IOS, "RisuPost", "Info.plist")
MIN_OS = "18.0"
BUNDLE_ID = "dev.risupost.ios"


def app_version():
    with open(os.path.join(REPO, "src-tauri", "tauri.conf.json"), encoding="utf-8") as fh:
        return json.load(fh)["version"]


def release_repo():
    with open(os.path.join(REPO, "release-repo.txt"), encoding="utf-8") as fh:
        repo = fh.read().strip()
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
        sys.exit(f"release-repo.txt does not hold owner/name: {repo!r}")
    return repo


def privacy_strings():
    with open(INFO_PLIST, "rb") as fh:
        info = plistlib.load(fh)
    return {k: v for k, v in sorted(info.items()) if k.endswith("UsageDescription") and isinstance(v, str)}


def fill(value, repo):
    if isinstance(value, str):
        return value.replace("{repo}", repo)
    if isinstance(value, list):
        return [fill(v, repo) for v in value]
    if isinstance(value, dict):
        return {k: fill(v, repo) for k, v in value.items()}
    return value


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ipa", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--version")
    ap.add_argument("--date")
    ap.add_argument("--previous")
    args = ap.parse_args()

    version = (args.version or app_version()).lstrip("v")
    m = re.match(r"^(\d+)\.(\d+)\.(\d+)", version)
    if not m:
        sys.exit(f"not a version: {version!r}")
    build = ".".join(m.groups())  # CFBundleVersion of the IPA (ios/scripts/app-version.py --build)
    date = args.date or datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}(T.*)?", date):
        sys.exit(f"date must be ISO 8601: {date!r}")
    ipa_name = os.path.basename(args.ipa)
    size = os.path.getsize(args.ipa)
    repo = release_repo()

    with open(TEMPLATE, encoding="utf-8") as fh:
        source = fill(json.load(fh), repo)
    app = next(a for a in source["apps"] if a["bundleIdentifier"] == BUNDLE_ID)
    entry = {
        "version": build,
        "marketingVersion": version,
        "buildVersion": build,
        "date": date,
        "localizedDescription": f"RisuPost {version} iOS 실험판 (실기기 미검증). / Experimental, not tested on a real device.",
        "downloadURL": f"https://github.com/{repo}/releases/download/v{version}/{ipa_name}",
        "size": size,
        "minOSVersion": MIN_OS,
    }
    versions = [entry]
    if args.previous:
        with open(args.previous, encoding="utf-8") as fh:
            old = json.load(fh)
        old_app = next((a for a in old.get("apps", []) if a.get("bundleIdentifier") == BUNDLE_ID), {})
        versions += [v for v in old_app.get("versions", []) if v.get("marketingVersion", v.get("version")) != version]
    app["versions"] = versions
    app["appPermissions"] = {"entitlements": [], "privacy": privacy_strings()}

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(source, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    print(f"{args.out}: {version} ({size} bytes) -> {entry['downloadURL']}")


if __name__ == "__main__":
    main()
