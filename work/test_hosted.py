"""Offline hosted-mode acceptance tests with isolated SQLite and real process restarts."""
from contextlib import closing
from http.client import HTTPConnection
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://review.example.org'
LOOPBACK = '127.0.0.1'

# Only the HTTP Host/Origin headers refer to the example domain. Both ends
# of the connection stay on loopback, as if a local TLS proxy had forwarded it.
CHILD = """
import os, sys
from pathlib import Path
from threading import Thread
sys.path.insert(0, sys.argv[1])
import server
assert server.ROOT.resolve() == Path(sys.argv[1]).resolve()
assert server.DB.resolve().parent == Path(os.environ['ZHUDIAN_DATA']).resolve()
import hosted
with hosted.build_server(host='127.0.0.1', port=0) as service:
    assert service.server_address[0] == '127.0.0.1'
    thread = Thread(target=service.serve_forever, args=(.025,), daemon=True)
    thread.start()
    Path('port.tmp').write_text(str(service.server_address[1]), encoding='ascii')
    Path('port.tmp').replace('port')
    sys.stdin.buffer.read(1)
    service.shutdown()
    thread.join(2)
"""


class HostedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory(prefix='zhudian-hosted-')
        cls.addClassCleanup(tmp.cleanup)
        cls.folder = Path(tmp.name)
        cls.key = secrets.token_hex(32).encode('ascii')
        secret = cls.folder / 'admin_key'
        secret.write_bytes(cls.key + b'\n')
        cls.env = dict(os.environ, ZHUDIAN_SITE_URL=SITE, ZHUDIAN_BIND=LOOPBACK,
                       ZHUDIAN_ADMIN_KEY_FILE=str(secret), ZHUDIAN_PORT='0',
                       ZHUDIAN_DATA=str(cls.folder / 'data'))
        cls.start()

    @classmethod
    def start(cls):
        # A second interpreter prevents any in-memory cookies, connections or
        # shared project settings from accidentally surviving the restart.
        ready = cls.folder / 'port'
        ready.unlink(missing_ok=True)
        proc = subprocess.Popen(
            [sys.executable, '-B', '-X', 'utf8', '-c', CHILD, str(ROOT)],
            cwd=cls.folder, env=cls.env, stdin=subprocess.PIPE)
        cls.proc = proc
        cls.addClassCleanup(cls.stop, proc)
        deadline = time.monotonic() + 60
        while not ready.exists():
            if proc.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError('Hosted test server did not report a loopback port')
            time.sleep(.05)
        cls.port = int(ready.read_text('ascii'))

    @staticmethod
    def stop(proc):
        if proc.stdin.closed:
            return
        try:
            proc.communicate(b'x' if proc.poll() is None else None, timeout=6)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            raise
        if proc.returncode:
            raise RuntimeError(f'Hosted test process exited with {proc.returncode}')

    def request(self, path, cookie=None, *, body=None, expected=200, **headers):
        outgoing = {'Host': urlsplit(SITE).netloc, 'Origin': SITE, 'X-Zhudian': '1'}
        if cookie:
            outgoing['Cookie'] = cookie
        outgoing.update(headers)
        with closing(HTTPConnection(LOOPBACK, self.port, timeout=15)) as client:
            client.request('GET' if body is None else 'POST', path, body=body, headers=outgoing)
            response = client.getresponse()
            data = response.read()
            allowed = (expected,) if isinstance(expected, int) else expected
            self.assertIn(response.status, allowed, f'{path} returned HTTP {response.status}')
            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
            if response.getheader('Content-Type', '').startswith('application/json'):
                data = json.loads(data)
            return data, response.getheader('Set-Cookie')

    def session(self, invite=None):
        if invite is None:
            _, header = self.request('/api/login', body=self.key,
                                     **{'Content-Type': 'text/plain;charset=UTF-8'})
        else:
            _, header = self.request('/api/join', body=b'', **{'X-Invite': invite})
        self.assertTrue(header)
        cookies = SimpleCookie(header)
        self.assertEqual(len(cookies), 1)
        token = next(iter(cookies.values()))
        self.assertTrue(token['secure'] and token['httponly'])
        self.assertEqual(token['samesite'].lower(), 'strict')
        self.assertEqual(token['path'], '/')
        self.assertNotIn(self.key.decode(), header)
        if token['max-age']:
            self.assertTrue(0 < int(token['max-age']) <= 28800)
        return f'{token.key}={token.value}'

    def share(self, admin, project='demo'):
        data, _ = self.request('/api/lan?enable=1&project=' + project, admin, body=b'')
        self.assertTrue(data['hosted'] and data['enabled'])
        self.assertEqual(data['project'], project)
        keys = {}
        for role in ('worker', 'reader', 'manager'):
            url = urlsplit(data[role]['url'])
            self.assertEqual(url._replace(fragment='').geturl(), SITE + '/')
            self.assertTrue(url.fragment and data[role]['qr'].startswith('data:image/'))
            keys[role] = url.fragment
        self.assertEqual(len(set(keys.values())), 3)
        return keys

    def test_health_login_and_sign_out(self):
        health, _ = self.request('/health')
        self.assertTrue(health['hosted'] and health['ready'])
        self.assertEqual(health['version'], (ROOT / 'VERSION').read_text('utf-8').strip())
        for path in ('/api/state', '/api/projects', '/api/image?id=01', '/api/report'):
            self.request(path, expected=401)
        self.request('/api/login', body=secrets.token_hex(32).encode(), expected=(401, 403))
        self.request('/api/login', body=self.key, Origin='https://other.example.org', expected=403)
        admin = self.session()
        self.assertEqual(self.request('/api/state', admin)[0]['role'], 'admin')
        self.request('/api/stop', admin, body=b'', expected=(403, 404))
        self.request('/api/logout', admin, body=b'')
        self.request('/api/state', admin, expected=401)

    def test_invite_permissions_and_revocation(self):
        admin = self.session()
        tokens = self.share(admin)
        users = {role: self.session(token) for role, token in tokens.items()}
        for role, cookie in users.items():
            with self.subTest(role=role):
                state, _ = self.request('/api/state?project=live', cookie)
                self.assertEqual((state['role'], state['project']), (role, 'demo'))
                self.request('/api/projects', cookie, expected=(403, 404))
                self.request('/api/lan', cookie, expected=(403, 404))
                self.request('/api/reset', cookie, body=b'', expected=403)
        self.request('/api/report', users['worker'], expected=403)
        self.request('/api/review?id=01', users['worker'], body=b'', expected=403)
        self.request('/api/remove?id=01', users['manager'], body=b'', expected=403)
        self.request('/api/image?id=01', users['reader'], expected=403)
        self.request('/api/submit?id=01', users['reader'], body=b'', expected=403)
        self.assertTrue(self.request('/api/report', users['reader'])[0].startswith(b'PK'))
        self.request('/api/lan?enable=0', admin, body=b'')
        for role, cookie in users.items():
            self.request('/api/state', cookie, expected=401)
            self.request('/api/join', body=b'', expected=401, **{'X-Invite': tokens[role]})

    def test_invitation_rotation_and_replay(self):
        admin = self.session()
        first = self.share(admin)
        worker = self.session(first['worker'])
        second = self.share(admin, 'live')
        self.assertNotEqual(first['worker'], second['worker'])
        self.request('/api/state', worker, expected=401)
        self.request('/api/join', body=b'', expected=401, **{'X-Invite':first['worker']})
        reader = self.session(second['reader'])
        self.assertEqual(self.request('/api/state', reader)[0]['project'], 'live')
        self.request('/api/logout', reader, body=b'')
        self.request('/api/state', reader, expected=401)
        self.assertTrue(self.request('/api/lan', admin)[0]['enabled'])
        self.request('/api/lan?enable=0', admin, body=b'')

    def test_untrusted_origin_and_private_routes(self):
        admin = self.session()
        self.request('/api/state', admin, Host='127.0.0.1', expected=403)
        self.request('/api/state', admin, Origin='https://another.example.org', expected=403)
        for path in ('/data/project.sqlite3', '/server.py', '/.env', '/.secrets/admin_key'):
            self.request(path, admin, expected=404)
        self.request('/api/login', body=b'a' * 150, expected=400)
        self.assertEqual(self.request('/api/state', admin)[0]['role'], 'admin')

    def test_persistent_submission_and_temporary_sessions(self):
        admin = self.session()
        invite = self.share(admin, 'live')['worker']
        worker = self.session(invite)
        path = '/api/state?project=live'
        photo = '/api/image?project=live&id=01&kind=photo'
        initial = self.request(path, worker)[0]['points'][0]
        self.assertEqual((initial['id'], initial['status']), ('01', 'missing'))
        self.request('/api/submit?project=live&id=01&rev=' + initial['revision'], worker,
                     body=(ROOT / 'samples' / '01-match.jpg').read_bytes())
        saved = self.request(path, admin)[0]['points'][0]
        self.assertEqual((saved['status'], saved['attempts']), ('done', 1))
        image = self.request(photo, admin)[0]
        self.assertTrue(image.startswith(b'\xff\xd8'))
        self.request(photo, worker, expected=403)
        self.stop(self.proc)
        self.start()
        self.request(path, admin, expected=401)
        self.request(path, worker, expected=401)
        self.request('/api/join', body=b'', expected=401, **{'X-Invite': invite})
        admin = self.session()
        self.assertFalse(self.request('/api/lan', admin)[0]['enabled'])
        self.assertEqual(self.request(path, admin)[0]['points'][0], saved)
        self.assertEqual(self.request(photo, admin)[0], image)


if __name__ == '__main__':
    unittest.main()
