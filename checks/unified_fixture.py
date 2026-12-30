"""Provision disposable synthetic users outside the web runtime and own the trial."""

from contextlib import contextmanager
from dataclasses import dataclass, field
import os
import secrets
from uuid import UUID, uuid4
from unittest.mock import patch

import pyotp
from fastapi.testclient import TestClient

from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker, Grants, replace_grants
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

    admin_password: str = field(repr=False)
    admin_secret: str = field(repr=False)
    layer_settings: dict = field(default_factory=dict, repr=False)

    def curator(self, cid):
        """Grant only the designated moderator access to a synthetic catalogue and its intake."""
        target = self.fixture.target
        broker = Broker(target)
        digest = auth.token_hash(broker.sign_in("debug", self.password))
        try:
            with target.editor(digest, purpose="read") as (_, identity):
                actor = UUID(identity["actor_id"])
        finally:
            broker.close(digest)
        with target.editor(self.admin, "catalogue_overview", purpose="read") as (db, _):
            pid = UUID(db.execute("SELECT api.catalogue_overview(%s)->>'intake_id'", (cid,)).fetchone()[0])
        replace_grants(target, self.admin, [
            Grants("catalogue", cid, actor, ("read", "adopt", "moderate", "approve", "publish", "evidence")),
            Grants("preparation", pid, actor, ("read", "edit", "adopt", "evidence")),
        ])
        return actor

    def example(self, slug="roma", title="Roma"):
        """Provision an unpublished example only on explicit request in the temporary trial."""
        with self.fixture.target.editor(self.admin, "catalogue_create") as (db, _):
            cid = db.execute("SELECT api.catalogue_create(%s,%s,%s)", (uuid4(), slug, title)).fetchone()[0]
        self.curator(cid)
        return str(cid)

    def environment(self, mode="full"):
        """Provide independent physical checks to a child server on the private socket."""
        target = self.fixture.target
        values = {
            "EGI_COMMUNITY_MODE": mode, "EGI_DATA_MODE": "canonical",
            "EGI_CATALOGUE_DATABASE": target.database, "EGI_CATALOGUE_SOCKET": str(target.socket),
            "EGI_CATALOGUE_PORT": str(target.port), "EGI_EDITORIAL_SECURE_COOKIE": "0",
            "EGI_EDITORIAL_COOKIE_SECRET": secrets.token_hex(32),
            "EGI_ERROR_DIR": str(self.fixture.path / "diagnostics"),
            "EGI_TRANSPORT_ROOT": str(self.fixture.path / "test-roma_mobilita"),
            "EGI_RAIL_ROOT": str(self.fixture.path / "test-trenitalia"),
            "EGI_MAP3D_ROOT": str(self.fixture.path / "map3d"),
            "EGI_OSM_RAIL_ROOT": str(self.fixture.path / "osm-rail"),
            "EGI_CYCLEWAYS_ROOT": str(self.fixture.path / "cycleways"),
            "EGI_GEOCODER_RATE_FILE": str(self.fixture.path / "geocoder.lock"),
            **self.layer_settings,
        }
        return values

    def configuration(self, mode="full"):
        """Exercise the real environment loader against the owned physical target."""
        with patch.dict(os.environ, self.environment(mode)):
            return Configuration.load()

    def client(self, mode="full", *, storage=None):
        """Run an independent lifespan with a real loopback client identity."""
        overrides = {"preparation_storage": storage} if storage is not None else None
        return TestClient(create_app(self.configuration(mode), overrides), base_url="http://127.0.0.1",
                          client=("127.0.0.1", 50001), follow_redirects=False)


@contextmanager
def installation(*, password=None, factory=trial):
    """Use a separate test operator and the verified broker for every human password."""
    with factory() as (fixture, _):
        broker = Broker(fixture.target)
        invitation, digest = auth.new_token()
        fixture.sql(f"SELECT access.bootstrap_admin('testadmin','Test admin','{digest}');")
        secret = auth.new_totp_secret()
        admin_password = secrets.token_urlsafe(24)
        broker.accept_password(invitation, admin_password, secret=secret, code=pyotp.TOTP(secret).now())
        admin = auth.token_hash(broker.sign_in("testadmin", admin_password, pyotp.TOTP(secret).now()))
        with fixture.target.editor(admin, "register_language") as (db, _):
            db.execute("SELECT api.register_language('it','Italiano','Italian','ltr')")
        passwords = {"debug": password or secrets.token_urlsafe(24), "other": secrets.token_urlsafe(24)}
        users = {}
        for login, value in passwords.items():
            token, invitation_hash = auth.new_token()
            with fixture.target.editor(admin, "create_account") as (db, _):
                users[login] = db.execute("SELECT api.create_account(%s,%s,'moderator',%s)",
                                          (login, login.capitalize(), invitation_hash)).fetchone()[0]
            broker.accept_password(token, value)
        try:
            yield Installation(fixture, passwords["debug"], admin, passwords["other"], users, admin_password, secret)
        finally:
            broker.close(admin)
