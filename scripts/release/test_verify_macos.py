"""Offline tests for the DMG checks used on release hosts without hdiutil."""
import hashlib
from pathlib import Path
import tempfile
import unittest

from verify_packages import macos_package


class MacPackageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.dmg = self.folder / 'RisuPost_1.1.2_macos_universal.dmg'
        self.manifest = self.folder / 'SHA256SUMS.macos'
        self.image = b'contents' + b'koly' + bytes(508)
        self.dmg.write_bytes(self.image)
        self.line = hashlib.sha256(self.image).hexdigest() + '  ' + self.dmg.name + '\n'
        self.manifest.write_text(self.line)

    def test_accepts_the_matching_image_only(self):
        self.assertEqual(macos_package(self.folder, '1.1.2'), self.dmg)
        for bad in (self.line * 2, self.line.replace('1.1.2', '1.1.1'), ''):
            self.manifest.write_text(bad)
            with self.assertRaisesRegex(ValueError, 'digest or filename'):
                macos_package(self.folder, '1.1.2')

    def test_rejects_corruption_and_non_images(self):
        for data in (b'', bytes(1024), b'x' + self.image):
            self.dmg.write_bytes(data)
            with self.assertRaises(ValueError):
                macos_package(self.folder, '1.1.2')


if __name__ == '__main__':
    unittest.main()
