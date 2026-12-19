"""Authenticated API for a single project server behind an HTTPS reverse proxy.

The Windows launcher never calls this entry point. No client (even loopback)
inherits administrator rights. SQLite persists; logins and invites do not.
"""
import hashlib
from http.cookies import SimpleCookie, CookieError
import os
from pathlib import Path
import re
import secrets
from threading import BoundedSemaphore
import time
from urllib.parse import parse_qs, urlsplit

import server as core
from server import LOCK, RequestError, require

LIFETIME = 8 * 3600
COOKIE = '__Host-zhudian'
ROLES = ('worker', 'reader', 'manager')


def read_config():
    origin = os.environ.get('ZHUDIAN_SITE_URL', '').strip().rstrip('/')
    if not re.fullmatch(r'https://[a-z0-9][a-z0-9.-]*[a-z0-9](?::[1-9]\d{0,4})?', origin):
        raise ValueError('ZHUDIAN_SITE_URL 须为 HTTPS 站点根地址')
    site = urlsplit(origin)
    if '..' in site.hostname or (site.port is not None and site.port > 65535):
        raise ValueError('无效的 HTTPS 站点地址')
    keyfile = os.environ.get('ZHUDIAN_ADMIN_KEY_FILE')
    data = os.environ.get('ZHUDIAN_DATA')
    if not keyfile or not data:
        raise ValueError('必须设置独立管理员密钥文件及数据目录')
    dest, source = Path(data).resolve(), Path(keyfile).resolve()
    if dest != core.DATA.resolve() or dest == (core.ROOT / 'data').resolve():
        raise ValueError('请使用独立服务器数据目录，不能使用桌面版默认数据库')
    if source.is_relative_to(dest) or source.is_relative_to(core.PUB.resolve()):
        raise ValueError('管理员密钥文件应独立于数据目录和静态文件目录')
    secret = source.read_bytes().strip()
    if not re.fullmatch(rb'[a-zA-Z0-9_-]{32,96}', secret):
        raise ValueError('请通过部署脚本生成管理员密钥')
    return origin, hashlib.sha256(secret).digest()


def cookie_header(value, seconds):
    return {'Set-Cookie': f'{COOKIE}={value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={seconds}'}


class Access:
    """The process owns one active invitation set. All changes use core.LOCK."""

    def __init__(self, origin, digest):
        self.origin = origin
        self.host = urlsplit(origin).netloc
        self.digest = digest
        self.sessions = {}
        self.invites = {}
        self.project = None
        self.expires = 0
        self.failed_logins = []

    def close_invites(self):
        self.sessions = {k: v for k, v in self.sessions.items() if v[0] == 'admin'}
        self.invites.clear()
        self.project = None
        self.expires = 0

    def expire(self):
        now = time.time()
        if self.project and now >= self.expires:
            self.close_invites()
        for key in [k for k, (_, until) in self.sessions.items() if now >= until]:
            del self.sessions[key]

    def invite_info(self, project, change):
        with LOCK:
            self.expire()
            if change is not None:
                enable = change.get('enable')
                require(enable in ('1', '0'), '请指定邀请操作')
                if enable == '1':
                    core.collect(project)
                self.close_invites()
                if enable == '1':
                    self.project = project
                    self.expires = time.time() + LIFETIME
                    self.invites = {role: secrets.token_urlsafe(24) for role in ROLES}
            result = dict(hosted=True, enabled=bool(self.project), addresses=[], ip=self.host)
            if self.project:
                result.update(project=self.project, until=core.stamp(
                    core.datetime.fromtimestamp(self.expires, core.CST)))
                for role, key in self.invites.items():
                    link = f'{self.origin}/#{key}'
                    result[role] = dict(url=link, qr=core.qr(link))
            return result

    def create_session(self, current, path, payload):
        with LOCK:
            self.expire()
            now = time.time()
            if path == '/api/login':
                self.failed_logins = [t for t in self.failed_logins if now - t < 60]
                require(len(self.failed_logins) < 20, '请稍后再试', 429)
                if not secrets.compare_digest(hashlib.sha256(payload).digest(), self.digest):
                    self.failed_logins.append(now)
                    raise RequestError(401, '无法登录')
                role, until = 'admin', now + LIFETIME
            else:
                role = next((r for r, k in self.invites.items()
                             if secrets.compare_digest(k.encode('ascii'), payload)), None)
                require(role and self.project, '请重新扫码获取有效邀请', 401)
                until = self.expires
            self.sessions.pop(current, None)
            if role != 'admin':
                require(len(self.sessions) < 2000, '同时访问人数过多', 429)
            token = secrets.token_urlsafe(32)
            self.sessions[token] = (role, until)
            return role, cookie_header(token, max(1, int(until - now)))

    def identify(self, token, project):
        with LOCK:
            self.expire()
            session = self.sessions.get(token)
            require(session, '请登录或重新扫码', 401)
            role = session[0]
            if role == 'admin':
                return role, project
            require(self.project, '邀请已失效', 401)
            return role, self.project


class HostedHandler(core.Handler):
    """Strict same-site API. Only the proxy serves the HTML and static files."""

    def invitations(self, project, change=None):
        return self.server.access.invite_info(project, change)

    def shared_project(self):
        with LOCK:
            self.server.access.expire()
            return self.server.access.project

    def route(self, post):
        access = self.server.access
        host = self.headers.get('Host', '').lower()
        require(len(self.headers.get_all('Host', [])) == 1, '无效主机', 403)
        parsed = urlsplit(self.path)
        path = parsed.path
        if not post and path == '/health':
            require(host in (access.host, '127.0.0.1:' + str(self.server.server_port)), '无效主机', 403)
            with core.closing(core.connect()) as db:
                db.execute('SELECT key FROM projects LIMIT 1').fetchone()
            return self.send(dict(ready=True, app='zhudian28', version=core.VERSION, hosted=True))
        require(host == access.host, '无效主机', 403)
        require(path.startswith('/api/') and path != '/api/stop', '未找到资源', 404)
        origins = self.headers.get_all('Origin', [])
        require((not post and not origins) or origins == [access.origin], '禁止跨站请求', 403)
        require(not self.headers.get('Transfer-Encoding'), '请使用定长请求', 400)
        size = 0
        if post:
            require(self.headers.get('X-Zhudian') == '1', '无法验证请求', 403)
            lengths = self.headers.get_all('Content-Length', ['0'])
            require(len(lengths) == 1 and re.fullmatch(r'[0-9]{1,9}', lengths[0]), '无效长度', 400)
            size = int(lengths[0])
            limit = 32 if path in ('/api/pdf', '/api/add', '/api/edit', '/api/project',
                                   '/api/new-project') else 12
            require(size <= limit * 1024 * 1024, f'文件不能超过 {limit} MB', 413)
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', '')).get(COOKIE)
        except CookieError:
            cookie = None
        token = cookie.value if cookie else ''
        if post and path == '/api/logout':
            with LOCK:
                access.sessions.pop(token, None)
            return self.send({'ok': True}, headers=cookie_header('', 0))
        if post and path in ('/api/login', '/api/join'):
            require(size <= 128, '无效登录请求', 400)
            payload = (self.rfile.read(size) if path == '/api/login'
                       else self.headers.get('X-Invite', '').encode('utf-8'))
            role, headers = access.create_session(token, path, payload)
            return self.send(dict(ok=True, role=role), headers=headers)
        try:
            args = {k: v[0] for k, v in parse_qs(parsed.query, max_num_fields=32).items()}
        except ValueError:
            raise RequestError(400, '无效请求参数') from None
        role, project = access.identify(token, args.get('project', 'demo'))
        require(re.fullmatch(r'[a-zA-Z0-9]{1,20}', project), '无效项目')
        return self.serve_project(post, path, args, size, role, project)


class HostedServer(core.Server):
    def __init__(self, address, access):
        self.access = access
        self.workers = BoundedSemaphore(32)
        super().__init__(address, HostedHandler)

    def service_actions(self):
        with LOCK:
            self.access.expire()

    def process_request(self, request, client_address):
        if not self.workers.acquire(timeout=1):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self.workers.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.workers.release()


def build_server(host=None, port=None):
    origin, digest = read_config()
    bind = host or os.environ.get('ZHUDIAN_BIND', '127.0.0.1')
    server = HostedServer((bind, core.PORT if port is None else port), Access(origin, digest))
    try:
        core.init()
        return server
    except Exception:
        server.server_close()
        raise


if __name__ == '__main__':
    os.umask(0o077)
    with build_server() as server:
        print(f'筑点 v{core.VERSION} · 服务器模式 · {server.access.origin}', flush=True)
        server.serve_forever()
