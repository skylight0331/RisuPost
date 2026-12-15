"""Exercise the actual RisuPost Web executable with a temporary, empty library."""
import argparse
import contextlib
import http.client
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlencode

PROXY = 'https://library.example.test'


def check(exe: Path):
    with tempfile.TemporaryDirectory(prefix='rp-web-smoke-') as td:
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        origin = f'http://127.0.0.1:{port}'
        password = secrets.token_urlsafe(24)
        env = dict(os.environ, RISUPOST_WEB_DATA=td, RISUPOST_WEB_PORT=str(port),
                   RISUPOST_WEB_ORIGIN=PROXY, POCKETRISU_HOST='0.0.0.0', PORT='1')

        def request(path, body=None, headers=None, expected=200):
            c = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
            try:
                c.request('GET' if body is None else 'POST', path, body=body, headers=headers or {})
                res = c.getresponse()
                data = res.read()
                if res.status != expected:
                    raise AssertionError(f'{path}: got HTTP {res.status}, expected {expected}')
                return dict((k.lower(), v) for k, v in res.getheaders()), data
            finally:
                c.close()

        @contextlib.contextmanager
        def host():
            flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0
            p = subprocess.Popen([exe, '--no-open', '--exit-on-stdin-close'], env=env, cwd=td, stdin=subprocess.PIPE, creationflags=flags)
            try:
                for _ in range(150):
                    if p.poll() is not None:
                        raise RuntimeError('Web server stopped on startup')
                    try:
                        request('/')
                        break
                    except ConnectionError:
                        time.sleep(0.1)
                else:
                    raise TimeoutError('Did not start')
                yield
            finally:
                if p.poll() is None:
                    try:
                        if os.name == 'nt':
                            p.stdin.close()
                        else:
                            p.send_signal(signal.SIGTERM)
                        p.wait(timeout=15)
                    finally:
                        if p.poll() is None:
                            p.terminate()
                            p.wait(timeout=10)
                    if p.returncode != 0:
                        raise RuntimeError(f'Web server did not shut down cleanly ({p.returncode})')

        def form(mode, repeat=None, pw=password):
            fields = {'mode': mode, 'password': pw}
            if repeat:
                fields['repeat'] = repeat
            return urlencode(fields)
        def cookie(response):
            value = response[0]['set-cookie']
            assert 'HttpOnly' in value and 'SameSite=Strict' in value
            return value.split(';')[0]

        with host():
            assert b'data-mode="setup"' in request('/')[1]
            request('/api/test_auth', expected=401)
            request('/', headers={'Host': 'not.allowed.test'}, expected=403)
            remote = {'Host': PROXY[8:], 'Origin': PROXY}
            local = {'Origin': origin}
            request('/web/login', form('setup', password), remote, 403)
            request('/web/login', form('setup', password), {'Origin':'https://wrong.test'}, 403)
            request('/web/login', form('setup', 'bad'), local, 400)
            request('/web/login', form('setup', 'weak', 'weak'), local, 400)
            session = cookie(request('/web/login', form('setup', password), local, 303))
            assert session.startswith('rp-web-')
            # The launcher must not run a second database, even on a different port.
            other = subprocess.run([exe,'--no-open'], cwd=td, env={**env,'RISUPOST_WEB_PORT':'47202'},
                                   timeout=8, capture_output=True)
            assert other.returncode and b'already open' in other.stderr
            h = {'Cookie':session}
            page_headers, page = request('/', headers=h)
            assert b'RisuPost' in page and b'id="app"' in page and b'__risupostTest' not in page
            assert page_headers.get('x-risupost-web') == '1'
            assert json.loads(request('/manifest.json')[1])['display'] == 'standalone'
            request('/api/test_auth', headers={**h,'sec-fetch-site':'cross-site'},expected=403)
            request('/api/set_password', body=b'{}',headers=h,expected=403)
            jwt = json.loads(request('/api/test_auth', headers=h)[1])['token']
            assert json.loads(request('/api/token/refresh', b'', {**h,**local})[1])['token']
            api = {**h, 'risu-auth': jwt, 'file-path': b'web-private-test'.hex()}
            request('/api/write', b'saved in web edition', {**api,'content-type':'application/octet-stream'})
            assert request('/api/read', headers=api)[1] == b'saved in web edition'

        with host():
            assert b'data-mode="login"' in request('/')[1]
            request('/web/login', form('login', pw='no'), local, 401)
            api['risu-auth'] = json.loads(request('/api/test_auth',headers=h)[1])['token']
            assert request('/api/read', headers=api)[1] == b'saved in web edition'
            screen = {'x-session-id': 'test-screen'}
            request('/api/session/claim', b'', {**api, **screen})
            def role(headers):
                return json.loads(request('/api/session/lock-status', headers={**headers, **screen})[1])['state']
            assert role(api) == 'active'
            other = cookie(request('/web/login', form('login'), local, 303))
            request('/web/logout', b'', {**local, 'Cookie':other, 'x-session-id':'other-screen'}, 303)
            assert role(api) == 'active', 'sign-out of a different tab released the writer'
            request('/web/logout', b'', {**local,**h,**screen}, 303)
            request('/api/read', headers=api, expected=401)
            request('/api/test_auth', headers=h, expected=401)
            signed = request('/web/login', form('login'), remote, 303)
            remote_cookie = cookie(signed)
            assert remote_cookie.startswith('__Host-rp-web=') and '; Secure' in signed[0]['set-cookie']
            proxy_session = {**remote, 'Cookie':remote_cookie}
            proxy_jwt = json.loads(request('/api/test_auth', headers=proxy_session)[1])['token']
            assert role({**proxy_session, 'risu-auth':proxy_jwt}) != 'active', 'writer survived logout'
            request('/api/test_auth', headers={'Cookie': remote_cookie}, expected=401)
            print('Web host startup, access control, session revocation, exclusive lock, private proxy and restart persistence OK')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('executable', type=Path)
    check(parser.parse_args().executable.resolve(strict=True))
