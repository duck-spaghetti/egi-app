"""Provision disposable synthetic users outside the web runtime and own the trial."""

from contextlib import contextmanager
from dataclasses import dataclass, field
import os
import secrets
from unittest.mock import patch

import pyotp
from fastapi.testclient import TestClient

from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker
from app.backend.config import Configuration
from app.backend.main import create_app
from checks.catalogue_fixture import trial


@dataclass
class Installation:
    """Hold only in-process test material, with separate admin and moderator sessions."""

    fixture: object
    password: str = field(repr=False)
    admin: str = field(repr=False)
    other: str = field(repr=False)
    users: dict = field(repr=False)

    def environment(self, mode="full"):
        """Provide independent physical checks to a child server on the private socket."""
        target = self.fixture.target
        values = {
            "EGI_COMMUNITY_MODE": mode, "EGI_DATA_MODE": "canonical",
            "EGI_CATALOGUE_DATABASE": target.database, "EGI_CATALOGUE_SOCKET": str(target.socket),
            "EGI_CATALOGUE_PORT": str(target.port), "EGI_EDITORIAL_SECURE_COOKIE": "0",
            "EGI_EDITORIAL_COOKIE_SECRET": secrets.token_hex(32),
            "EGI_ERROR_DIR": str(self.fixture.path / "diagnostics"),
        }
        return values

    def configuration(self, mode="full"):
        """Exercise the real environment loader against the owned physical target."""
        with patch.dict(os.environ, self.environment(mode)):
            return Configuration.load()

    def client(self, mode="full"):
        """Run an independent lifespan with a real loopback client identity."""
        return TestClient(create_app(self.configuration(mode)), base_url="http://127.0.0.1",
                          client=("127.0.0.1", 50001), follow_redirects=False)


@contextmanager
def installation(*, password=None):
    """Use a separate test operator and the verified broker for every human password."""
    with trial() as (fixture, _):
        broker = Broker(fixture.target)
        invitation, digest = auth.new_token()
        fixture.sql(f"SELECT access.bootstrap_admin('testadmin','Test admin','{digest}');")
        secret = auth.new_totp_secret()
        admin_password = secrets.token_urlsafe(24)
        broker.accept_password(invitation, admin_password, secret=secret, code=pyotp.TOTP(secret).now())
        admin = auth.token_hash(broker.sign_in("testadmin", admin_password, pyotp.TOTP(secret).now()))
        passwords = {"debug": password or secrets.token_urlsafe(24), "other": secrets.token_urlsafe(24)}
        users = {}
        for login, value in passwords.items():
            token, invitation_hash = auth.new_token()
            with fixture.target.editor(admin, "create_account") as (db, _):
                users[login] = db.execute("SELECT api.create_account(%s,%s,'moderator',%s)",
                                          (login, login.capitalize(), invitation_hash)).fetchone()[0]
            broker.accept_password(token, value)
        try:
            yield Installation(fixture, passwords["debug"], admin, passwords["other"], users)
        finally:
            broker.close(admin)
