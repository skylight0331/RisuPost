"""Offline checks for the release gate. Run python -B scripts/release/test_verify_web.py."""
import hashlib
import io
import json
import unittest
from zipfile import ZipFile

from verify_web import check_apk, check_web


def archive(entries):
    raw = io.BytesIO()
    with ZipFile(raw, "w") as z:
        for key, value in entries.items():
            z.writestr(key, value)
    return raw.getvalue()


def screen(version="1.0.0", prefix="dist/", code="const dependency = '1.0.0';"):
    return archive({
        prefix + "index.html": f'<meta content="{version}" name="risupost-version">',
        prefix + "assets/app.js": code,
    })


class WebPackageTest(unittest.TestCase):
    def test_checks_identity_and_content_across_layouts(self):
        raw = screen()
        digest = hashlib.sha256(raw).hexdigest()[:16]
        apk = archive({"assets/payload.zip": raw, "assets/payload.json": json.dumps({"id": digest, "files": 2})})
        with ZipFile(io.BytesIO(screen(prefix=""))) as desktop:
            self.assertEqual(check_apk(io.BytesIO(apk), "1.0.0"), check_web(desktop, "1.0.0", ""))

    def test_rejects_stale_and_test_builds(self):
        for raw in (screen("1.0.0-beta"), screen(code="window.__risupostTest={}"),
                    archive({"dist/index.html": "<script>let v='1.0.0'</script>"})):
            with self.assertRaises(ValueError), ZipFile(io.BytesIO(raw)) as ui:
                check_web(ui, "1.0.0")

    def test_only_app_locations_can_be_shipped_with_their_bundle(self):
        index = {"files": ["src/ts/process/scripts.ts"], "lines": {"660": [41, 0, 199]}}
        def check(payload, bundle="app"):
            raw = archive({
                "dist/index.html": '<meta name="risupost-version" content="1.5.2">',
                f"dist/assets/{bundle}.js": "void 0",
                "dist/assets/app.js.frames.json": json.dumps(payload),
            })
            with ZipFile(io.BytesIO(raw)) as ui:
                return check_web(ui, "1.5.2")
        self.assertIn("assets/app.js.frames.json", check(index))
        for extra in ({"sourcesContent": ["source"]}, {"files": ["C:/home/app.ts"]},
                      {"files": ["src/../secret.ts"]}, {"lines": {"2": [1, 0, "body"]}}):
            with self.assertRaisesRegex(ValueError, "line index"):
                check({**index, **extra})
        with self.assertRaisesRegex(ValueError, "orphan"):
            check(index, "other")

    def test_rejects_bad_payload_id(self):
        apk = archive({"assets/payload.zip": screen(), "assets/payload.json": '{"id":"bad","files":2}'})
        with self.assertRaisesRegex(ValueError, "payload id"):
            check_apk(io.BytesIO(apk), "1.0.0")


if __name__ == "__main__":
    unittest.main()
