#!/usr/bin/env python3
"""Pack the screen (dist/, from `pnpm build` in the repo root) into
ios/build/payload.zip for the app bundle, the same rule as the Android
shell's android/scripts/stage.py: entries under `dist/`, source maps left
out, deflated. The server serves it straight from the zip (Config.app_zip).

Also writes ios/build/payload.json {"files": n, "bytes": size, "sha256": ...}
for the CI log.

Usage: python3 ios/scripts/stage-payload.py
"""
import hashlib
import json
import os
import sys
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
IOS = os.path.dirname(HERE)
REPO = os.path.dirname(IOS)
DIST = os.path.join(REPO, "dist")
OUT = os.path.join(IOS, "build")


def main():
    index = os.path.join(DIST, "index.html")
    if not os.path.isfile(index):
        sys.exit("dist/index.html missing; run `pnpm build` in the repo root")
    os.makedirs(OUT, exist_ok=True)
    target = os.path.join(OUT, "payload.zip")
    tmp = target + ".tmp"
    count = 0
    # Fixed timestamps: the same dist gives the same zip.
    stamp = (2020, 1, 1, 0, 0, 0)
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for base, dirs, files in os.walk(DIST):
            dirs.sort()
            for name in sorted(files):
                if name.endswith(".map"):
                    continue
                full = os.path.join(base, name)
                arc = "dist/" + os.path.relpath(full, DIST).replace(os.sep, "/")
                info = zipfile.ZipInfo(arc, date_time=stamp)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                with open(full, "rb") as fh:
                    z.writestr(info, fh.read(), compresslevel=9)
                count += 1
    os.replace(tmp, target)
    digest = hashlib.sha256()
    with open(target, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    meta = {"files": count, "bytes": os.path.getsize(target), "sha256": digest.hexdigest(),
            "dist_built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(os.path.getmtime(index)))}
    with open(os.path.join(OUT, "payload.json"), "w") as fh:
        json.dump(meta, fh, indent=2)
    print(f"payload.zip: {count} files, {meta['bytes'] / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
