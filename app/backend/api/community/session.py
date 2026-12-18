"""Loopback browser sessions and per-operation verified database transactions.

LocalSessions bootstraps only the server-configured operator, signs independent
cookies/CSRF tokens and supplies the same transaction factory to Library and A.
Database epoch verification, not a browser preference, decides session validity.
"""
from contextlib import contextmanager
import hashlib
import hmac
import re
import secrets
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import psycopg

from .library import LibraryFailure

COOKIE = 'egi_community_local'
TOKEN_HEADER = 'x-egi-local-token'


class LocalSessions:
    """Keep one application instance's local cookies separate from editorial sessions."""

    def __init__(self, connections, actor_id, *, testing=False):
        """Start an explicit configured operator instance; create no DB login/account."""
        self.connections = connections
        self.actor_id = UUID(str(actor_id))
        self.instance_id = uuid4()
        self.secret = secrets.token_bytes(32)
        self.testing = testing
        with connections() as db:
            db.execute('SELECT editorial.configure_local_operator(%s)', (self.actor_id,))
            db.execute('SELECT editorial.start_local_instance(%s)', (self.instance_id,))

    @staticmethod
    def digest(token):
        """Store/transport only a SHA256 digest to database session functions."""
        return hashlib.sha256(token.encode()).hexdigest()

    def signed(self, token):
        """Authenticate a random browser token using this process's fresh secret."""
        signature = hmac.new(self.secret, token.encode(), hashlib.sha256).hexdigest()
        return token + '.' + signature

    def token(self, request):
        """Refuse altered, missing or previous-instance cookies before opening SQL."""
        cookie = getattr(request.state, 'local_cookie', None) or request.cookies.get(COOKIE, '')
        if not isinstance(cookie, str) or len(cookie) > 160 or cookie.count('.') != 1:
            raise LibraryFailure(401, 'session_invalid')
        token, signature = cookie.split('.')
        if not re.fullmatch(r'[A-Za-z0-9_-]{43}', token) or not re.fullmatch(r'[0-9a-f]{64}', signature) or not hmac.compare_digest(self.signed(token), cookie):
            raise LibraryFailure(401, 'session_invalid')
        return token

    def form_token(self, token):
        """Derive a per-browser CSRF token without exposing its HttpOnly cookie."""
        return hmac.new(self.secret, ('form:' + self.digest(token)).encode(), hashlib.sha256).hexdigest()

    def origin(self, request, mutation):
        """Check real loopback, trusted Host and same-origin intent; ignore proxies."""
        hosts = {'localhost', '127.0.0.1', '::1'}
        clients = {'127.0.0.1', '::1'}
        if self.testing:
            hosts.add('testserver')
            clients.add('testclient')
        if not request.client or request.client.host not in clients or request.url.hostname not in hosts:
            raise LibraryFailure(403, 'local_origin_required')
        if any(name == 'forwarded' or name.startswith('x-forwarded-') for name in request.headers):
            raise LibraryFailure(403, 'local_origin_required')
        origin = request.headers.get('origin')
        expected = str(request.base_url).rstrip('/')
        if request.headers.get('sec-fetch-site') == 'cross-site' or (origin is not None and origin != expected):
            raise LibraryFailure(403, 'local_origin_required')
        if mutation and origin != expected:
            raise LibraryFailure(403, 'local_origin_required')
        # Host must describe this actual ASGI listener, not a different local service.
        server = request.scope.get('server')
        if server and not self.testing:
            port = urlsplit(expected).port or (443 if request.url.scheme == 'https' else 80)
            if port != server[1]:
                raise LibraryFailure(403, 'local_origin_required')

    def transactions(self, request, *, mutation=False, preparation_id=None, item_id=None, purpose='library', repeatable_read=False, require_token=False):
        """Return a reusable callback opening one verified transaction per operation.

        The request's scope is chosen by its mounted handler, never a body actor or
        browser role. No transaction stays open across an external provider call.
        """
        if type(repeatable_read) is not bool or type(require_token) is not bool or (mutation and repeatable_read):
            raise LibraryFailure(422, 'invalid_request')
        self.origin(request, mutation or require_token)
        token = self.token(request)
        form = request.headers.get(TOKEN_HEADER, '')
        if (mutation or require_token) and (not re.fullmatch(r'[0-9a-f]{64}', form) or not hmac.compare_digest(form, self.form_token(token))):
            raise LibraryFailure(403, 'local_token_required')
        if type(mutation) is not bool:
            raise LibraryFailure(422, 'invalid_request')
        try:
            preparation = UUID(str(preparation_id)) if preparation_id is not None else None
            item = UUID(str(item_id)) if item_id is not None else None
        except (ValueError, TypeError, AttributeError):
            raise LibraryFailure(422, 'invalid_request') from None
        if purpose not in ('library', 'geography', 'catalogue'):
            raise LibraryFailure(422, 'invalid_request')

        @contextmanager
        def transaction():
            """Recheck epoch/identity and bind the exact scope inside the consumer's transaction."""
            try:
                with self.connections() as db:
                    if repeatable_read:
                        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
                    db.execute("SELECT set_config('statement_timeout','10000',true)")
                    db.execute("SELECT set_config('lock_timeout','5000',true)")
                    db.execute('SELECT editorial.verify_local_session(%s,%s,%s,%s,%s,%s)',
                        (self.instance_id, self.digest(token), purpose, preparation, item, mutation))
                    yield db
            except psycopg.errors.InsufficientPrivilege as error:
                if error.diag.message_primary in ('local_session_invalid', 'local_operator_required'):
                    raise LibraryFailure(401, 'session_invalid') from None
                raise
        return transaction

    def quota_scope(self, request):
        """Return a server-only quota key for the verified operator/instance epoch."""
        token = self.token(request)
        with self.transactions(request)() as db:
            identity = db.execute('SELECT editorial.verify_local_session(%s,%s,%s)',
                (self.instance_id, self.digest(token), 'library')).fetchone()[0]
        body = f"{identity['actor_id']}:{identity['epoch']}:{self.instance_id}"
        return 'local:' + hmac.new(self.secret, body.encode(), hashlib.sha256).hexdigest()

    def bootstrap(self, request):
        """Automatically issue a local session only on a safe GET/HEAD request."""
        self.origin(request, False)
        if request.method not in ('GET', 'HEAD'):
            raise LibraryFailure(403, 'local_token_required')
        issued = False
        try:
            token = self.token(request)
            with self.transactions(request)():
                pass
        except LibraryFailure as error:
            if error.status != 401:
                raise
            token = secrets.token_urlsafe(32)
            try:
                with self.connections() as db:
                    db.execute('SELECT editorial.open_local_session(%s,%s)', (self.instance_id, self.digest(token)))
            except psycopg.errors.InsufficientPrivilege:
                raise LibraryFailure(401, 'session_invalid') from None
            request.state.local_cookie = self.signed(token)
            issued = True
        request.state.local_csrf = self.form_token(token)
        return issued

    def cookie(self, request, response):
        """Set the newly issued independent HttpOnly cookie and contain all private responses."""
        if getattr(request.state, 'local_cookie', None):
            response.set_cookie(COOKIE, request.state.local_cookie, httponly=True, samesite='strict',
                                secure=request.url.scheme == 'https', max_age=8 * 60 * 60, path='/')
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
