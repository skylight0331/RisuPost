"""Mount the release DMG, copy it like Finder and launch the installed app on a clean Mac."""
import json
import os
from pathlib import Path
import platform
import plistlib
import subprocess
import sys
import tempfile
import time
import urllib.request
from zipfile import ZipFile

from verify_packages import macos_package
from verify_web import VersionMarker, check_web, require


def install(dmg, root):
    mount = root / 'disk'
    app = root / 'Test Applications' / 'RisuPost.app'
    mount.mkdir()
    app.parent.mkdir()
    subprocess.run(['hdiutil', 'verify', dmg], check=True, timeout=120)
    subprocess.run(['hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg],
                   check=True, timeout=60)
    try:
        link = mount / 'Applications'
        require(link.is_symlink() and link.resolve() == Path('/Applications').resolve(),
                'missing Applications shortcut')
        subprocess.run(['ditto', mount / app.name, app], check=True, timeout=90)
    finally:
        subprocess.run(['hdiutil', 'detach', mount], check=True, timeout=60)
    return app


def verify_app(app, version):
    subprocess.run(['codesign', '--verify', '--deep', '--strict', '--all-architectures',
                    '--verbose=2', app], check=True, timeout=60)
    contents = app / 'Contents'
    info = plistlib.loads((contents / 'Info.plist').read_bytes())
    require(info['CFBundleIdentifier'] == 'app.risupost.desktop', 'wrong app identifier')
    require(info['CFBundleShortVersionString'] == version, 'wrong app version')
    require(info['CFBundleExecutable'] == 'RisuPost', 'unexpected executable')
    require(info['LSMinimumSystemVersion'] == '15.0', 'wrong minimum macOS version')
    require(info.get('NSLocalNetworkUsageDescription'), 'missing local sync permission message')
    types = {ext for doc in info['CFBundleDocumentTypes'] for ext in doc['CFBundleTypeExtensions']}
    require(types == {'charx', 'risum', 'risup'}, 'unexpected Finder document types')
    require((contents / 'Resources' / info['CFBundleIconFile']).is_file(), 'missing Mac app icon')
    binary = contents / 'MacOS' / info['CFBundleExecutable']
    archs = subprocess.check_output(['lipo', '-archs', binary], text=True).split()
    require(set(archs) == {'arm64', 'x86_64'}, f'expected a universal executable, got {archs}')
    with ZipFile(contents / 'Resources/app/dist.zip') as web:
        check_web(web, version, '')
    return binary


def check_window(pid):
    # Check only the process ID, layer and bounds. No screen capture required.
    visible = subprocess.check_output(['swift', '-e', f"""
        import Foundation
        import CoreGraphics
        let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as! [[String: Any]]
        for item in list where item["kCGWindowOwnerPID"] as? Int == {pid} && item["kCGWindowLayer"] as? Int == 0 {{
            let size = item["kCGWindowBounds"] as! [String: Any]
            if (size["Width"] as! Double) >= 360 && (size["Height"] as! Double) >= 500 {{
                print("visible")
                break
            }}
        }}
    """], text=True, timeout=90).strip()
    require(visible == 'visible', 'no visible RisuPost window')


def launch(binary, version, home):
    data = home / 'Library/Application Support/app.risupost.desktop'
    require(not data.exists(), 'launch check requires an empty app profile')
    env = dict(os.environ, HOME=str(home))
    env.pop('RISUPOST_DEV_APP_ROOT', None)
    app = subprocess.Popen([binary], cwd=home, env=env,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(180):
            require(app.poll() is None, f'RisuPost quit during startup ({app.returncode})')
            try:
                if json.loads((data / 'save/__sessions').read_text()):
                    break
            except (OSError, json.JSONDecodeError):
                pass
            time.sleep(0.5)
        else:
            require((data / 'desktop-port').is_file(), 'app did not select a local port')
            require((data / 'logs/server.log').is_file(), 'app did not reach server initialization')
            require((data / 'save').is_dir(), 'server did not initialize storage')
            raise RuntimeError('No authenticated WebKit session in the new profile')
        port = int((data / 'desktop-port').read_text())
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=10) as response:
            # statics::inject_head rewrites index.html and adds the server flags.
            html = response.read().decode('utf-8')
            marker = VersionMarker()
            marker.feed(html)
            marker.close()
            require(marker.versions == [version] and 'globalThis.__NODE__ = true' in html,
                    'the running server did not serve the expected desktop build')
        time.sleep(5)
        check_window(app.pid)
        require(app.poll() is None, 'app exited after loading the page')
        print(f'Installed DMG passed on {platform.machine()}: signed universal app, WebKit login, page and window')
    finally:
        if app.poll() is None:
            app.terminate()
            app.wait(timeout=15)


if __name__ == '__main__':
    image = macos_package(Path(sys.argv[1]), sys.argv[2])
    with tempfile.TemporaryDirectory(prefix='risupost-mac-') as tmp:
        # macOS temporary paths can start with the /var symlink. Tauri
        # requires a physical path to locate signed bundle resources.
        root = Path(tmp).resolve(strict=True)
        bundle = install(image, root)
        executable = verify_app(bundle, sys.argv[2])
        launch(executable, sys.argv[2], root)
