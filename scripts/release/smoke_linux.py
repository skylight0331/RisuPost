"""Start a packaged Tauri app on a private X display in a fresh XDG home."""
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request


def check(program, capture, version):
    with tempfile.TemporaryDirectory(prefix='risupost-linux-') as directory:
        home = Path(directory)
        env = dict(os.environ, HOME=directory, XDG_DATA_HOME=str(home/'data'),
                   XDG_CONFIG_HOME=str(home/'config'), XDG_CACHE_HOME=str(home/'cache'),
                   GDK_BACKEND='x11', LIBGL_ALWAYS_SOFTWARE='1')
        # Xvfb has no accelerated compositor. Only change the runner's test process.
        env['WEBKIT_DISABLE_COMPOSITING_MODE'] = '1'
        for k in ['TAURI_SIGNING_PRIVATE_KEY', 'POCKETRISU_SHELL_TOKEN','RISUPOST_DEV_APP_ROOT']:
            env.pop(k, None)
        xauth = Path.home()/'.Xauthority'
        if xauth.exists():
            env.setdefault('XAUTHORITY', str(xauth))
        manager = subprocess.Popen(['openbox'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        p = subprocess.Popen([str(Path(program).resolve())], env=env, cwd=directory)
        data = home/'data'/'app.risupost.desktop'
        try:
            for _ in range(180):
                if p.poll() is not None:
                    raise RuntimeError(f'Shell stopped before the page loaded ({p.returncode})')
                session = data/'save'/'__sessions'
                if (data/'desktop-port').exists() and session.exists():
                    try:
                        if len(json.loads(session.read_text())) > 0:
                            break
                    except (json.JSONDecodeError, OSError):
                        pass
                time.sleep(0.5)
            else:
                raise RuntimeError('No authenticated WebKit session on fresh startup')
            port = int((data/'desktop-port').read_text())
            with urllib.request.urlopen(f'http://127.0.0.1:{port}/',timeout=10) as r:
                page = r.read()
            assert b'risupost-version' in page and version.encode() in page
            time.sleep(5)
            if p.poll() is not None:
                raise RuntimeError('App quit unexpectedly')
            print('Linux shell startup, authenticated WebKit session and packaged web version OK')
        finally:
            subprocess.run(['import','-window','root',capture], check=False,timeout=10)
            if p.poll() is None:
                subprocess.run(['xdotool','search','--onlyvisible','--name','RisuPost','windowactivate','--sync','key','alt+F4'],env=env,timeout=8,check=False)
                try:
                    p.wait(timeout=12)
                except subprocess.TimeoutExpired:
                    p.terminate()
                    p.wait(timeout=10)
            manager.terminate()
            manager.wait(timeout=10)


if __name__ == '__main__':
    check(*sys.argv[1:])
