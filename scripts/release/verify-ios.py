"""Check the unsigned device IPA and its AltStore entry before staging."""
import argparse
import io
import json
import plistlib
from pathlib import Path
from zipfile import ZipFile

from verify_web import check_web, require

BUNDLE = "dev.risupost.ios"
APP = "Payload/RisuPost.app/"


def check(ipa, manifest, version, url):
    apps = json.loads(manifest.read_text(encoding="utf-8"))["apps"]
    require(len(apps) == 1 and apps[0]["bundleIdentifier"] == BUNDLE, "unexpected AltStore app")
    app = apps[0]
    latest = app["versions"][0]
    build = version.split("-")[0]
    require(latest.get("marketingVersion", latest["version"]) == version and
            latest["version"] == latest["buildVersion"] == build, "AltStore version mismatch")
    require(latest["downloadURL"] == url and latest["size"] == ipa.stat().st_size, "IPA URL or size mismatch")
    with ZipFile(ipa) as z:
        require(z.testzip() is None, "corrupted IPA")
        info = plistlib.loads(z.read(APP + "Info.plist"))
        require(info["CFBundleIdentifier"] == BUNDLE, "IPA bundle id mismatch")
        require(info["CFBundleShortVersionString"] == version and info["CFBundleVersion"] == build, "IPA version mismatch")
        require(info["MinimumOSVersion"] == latest["minOSVersion"], "minimum iOS version mismatch")
        require(info["CFBundleSupportedPlatforms"] == ["iPhoneOS"], "expected a device build")
        require(info["CFBundleExecutable"] == "RisuPost" and z.getinfo(APP + "RisuPost").file_size > 0, "missing executable")
        privacy = {k: v for k, v in info.items() if k.endswith("UsageDescription")}
        require(app["appPermissions"]["privacy"] == privacy, "AltStore permissions mismatch")
        with ZipFile(io.BytesIO(z.read(APP + "payload.zip"))) as content:
            check_web(content, version)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("version")
    parser.add_argument("url")
    args = parser.parse_args()
    check(args.ipa, args.manifest, args.version, args.url)
    print(f"Verified iOS {args.version}, payload and AltStore metadata")
