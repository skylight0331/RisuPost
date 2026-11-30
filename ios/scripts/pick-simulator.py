#!/usr/bin/env python3
"""Prints the UDID of an available iPhone simulator on an iOS 18.x runtime
(the app's minimum), preferring "iPhone 16". Exits 1 when there is none.

    python3 ios/scripts/pick-simulator.py [major]     (default 18)
"""
import json
import re
import subprocess
import sys

major = sys.argv[1] if len(sys.argv) > 1 else "18"
data = json.loads(subprocess.run(["xcrun", "simctl", "list", "devices", "available", "-j"],
                                 check=True, capture_output=True, text=True).stdout)
candidates = []
for runtime, devices in data.get("devices", {}).items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m or m.group(1) != major:
        continue
    for d in devices:
        if not d.get("isAvailable", True) or not d.get("name", "").startswith("iPhone"):
            continue
        rank = 0 if d["name"] == "iPhone 16" else 1 if d["name"].startswith("iPhone 16") else 2
        candidates.append((rank, -int(m.group(2)), d["name"], d["udid"], runtime))
if not candidates:
    print(f"no available iPhone simulator with iOS {major}.x", file=sys.stderr)
    print("runtimes: " + ", ".join(sorted(data.get("devices", {}))), file=sys.stderr)
    sys.exit(1)
candidates.sort()
rank, _, name, udid, runtime = candidates[0]
print(f"simulator: {name} ({runtime}) {udid}", file=sys.stderr)
print(udid)
