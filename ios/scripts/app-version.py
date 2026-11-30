#!/usr/bin/env python3
"""Prints the app version (src-tauri/tauri.conf.json "version", the same
number the Windows and Android builds carry) and a CFBundleVersion for it.

    python3 ios/scripts/app-version.py          -> 0.8.0
    python3 ios/scripts/app-version.py --build  -> 0.8.0   (CFBundleVersion: digits and dots only)
"""
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

with open(os.path.join(REPO, "src-tauri", "tauri.conf.json"), encoding="utf-8") as fh:
    version = json.load(fh)["version"]
m = re.match(r"^(\d+)\.(\d+)\.(\d+)", version)
if not m:
    sys.exit(f"unexpected version {version!r}")
if "--build" in sys.argv:
    # CFBundleVersion allows at most three dot-separated integers.
    print(".".join(m.groups()))
else:
    print(version)
