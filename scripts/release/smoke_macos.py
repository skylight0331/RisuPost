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
    binary = contents / 'MacOS' / info['CFBundleExecutable']
    archs = subprocess.check_output(['lipo', '-archs', binary], text=True).split()
    require(set(archs) == {'arm64', 'x86_64'}, f'expected a universal executable, got {archs}')
    with ZipFile(contents / 'Resources/app/dist.zip') as web:
        check_web(web, version, '')
    return binary


def check_window(pid):
    # Only capture this process's window, never the runner's desktop. The
    # window list works even on hosts without screen recording permission.
    window = subprocess.check_output(['swift', '-e', f"""
        import CoreGraphics
        let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as! [[String: Any]]
        for item in list where item["kCGWindowOwnerPID"] as? Int == {pid} && item["kCGWindowLayer"] as? Int == 0 {{
            let size = item["kCGWindowBounds"] as! [String: Any]
            if (size["Width"] as! Double) >= 360 && (size["Height"] as! Double) >= 500 {{
                print(item["kCGWindowNumber"] as! Int)
                break
            }}
        }}
    """], text=True, timeout=90).strip()
    require(window.isdigit(), 'no visible RisuPost window')
    if os.environ.get('GITHUB_ACTIONS') == 'true':
        Path('checks').mkdir(exist_ok=True)
        subprocess.run(['screencapture', '-x', '-o', '-l', window, 'checks/window.png'], timeout=15)


def launch(binary, version, home):
    data = home / 'Library/Application Support/app.risupost.desktop'
    env = dict(os.environ, HOME=str(home))
    env.pop('RISUPOST_DEV_APP_ROOT', None)
    app = subprocess.Popen([binary], cwd=home, env=env)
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
        bundle = install(image, Path(tmp))
        executable = verify_app(bundle, sys.argv[2])
        launch(executable, sys.argv[2], Path(tmp))
