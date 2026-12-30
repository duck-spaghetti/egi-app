"""Separate verified human sign-in from editorial grant changes on the catalogue DB."""

import asyncio
from contextlib import contextmanager
from dataclasses import dataclass, field
import secrets
from typing import Protocol
from uuid import UUID

from . import auth
from .oidc import Oidc
from ...db.catalogue import Target


@dataclass(frozen=True)
class Broker:
    """Check password and any required second factor before issuing a new session."""

    target: Target
    _dummy: str = field(init=False, repr=False, default_factory=lambda: auth.PASSWORDS.hash(secrets.token_urlsafe(16)))

    def accept_password(self, invitation: str, password: str, *, secret=None, code=""):
        """Redeem a single invitation after checking the chosen second factor, if supplied."""
        if secret is not None and not auth.code_matches(secret, code):
            raise PermissionError("wrong_credentials")
        verifier = auth.hash_password(password)
        with self.target.transaction("session_broker", "accept_invitation") as db:
            return db.execute("SELECT api.accept_invitation(%s,'password',%s,NULL,NULL,%s)",
                              (auth.token_hash(invitation), verifier, secret)).fetchone()[0]

    def sign_in(self, login, password, code=""):
        """Return a fresh browser token only after the sign-in transaction commits."""
        with self.target.transaction("session_broker", "password_material", "open_session") as db:
            row = db.execute("SELECT * FROM api.password_material(%s)", (login.strip().lower(),)).fetchone()
            if not auth.password_matches(row[2] if row else self._dummy, password) or row is None:
                raise PermissionError("wrong_credentials")
            account, role, _, secret = row
            second = bool(secret) and auth.code_matches(secret, code)
            if (role == "admin" or secret) and not second:
                raise PermissionError("wrong_credentials")
            token, digest = auth.new_token()
            db.execute("SELECT api.open_session(%s,%s,'password',%s)", (account, digest, second))
            # open_session now holds the account lock. A concurrent invitation may
            # have replaced the verifier while the broker was checking the password.
            current = db.execute("SELECT * FROM api.password_material(%s)", (login.strip().lower(),)).fetchone()
            if current != row:
                raise PermissionError("wrong_credentials")
        return token

    async def sign_in_oidc(self, provider: Oidc, code, redirect_uri, nonce, verifier, *, invitation=None):
        """Exchange a state-checked callback before entering any database transaction."""
        issuer, subject = await provider.identity(code, redirect_uri, nonce, verifier)
        return await asyncio.to_thread(self._verified_oidc, issuer, subject, invitation)

    def _verified_oidc(self, issuer, subject, invitation):
        """Resolve the verified pair only, and optionally redeem the broker's invitation."""
        with self.target.transaction("session_broker", "oidc_account", "open_session", "accept_invitation") as db:
            if invitation is not None:
                db.execute("SELECT api.accept_invitation(%s,'oidc',NULL,%s,%s,NULL)",
                           (auth.token_hash(invitation), issuer, subject))
            lookup = "SELECT * FROM api.oidc_account(%s,%s)"
            row = db.execute(lookup, (issuer, subject)).fetchone()
            if row is None:
                raise PermissionError("wrong_credentials")
            token, digest = auth.new_token()
            db.execute("SELECT api.open_session(%s,%s,'oidc',false)", (row[0], digest))
            if db.execute(lookup, (issuer, subject)).fetchone() != row:
                raise PermissionError("wrong_credentials")
        return token

    def close(self, digest):
        """End this browser session using only its digest."""
        with self.target.transaction("session_broker", "close_session") as db:
            db.execute("SELECT api.close_session(%s)", (digest,))


@dataclass(frozen=True)
class Grants:
    """The entire desired set for one provisioned actor on one resource."""

    kind: str
    resource: UUID
    actor: UUID
    rights: tuple[str, ...]


class RegistryCoordinator(Protocol):
    """Trusted operator boundary. Only the independent service handles backup credentials."""

    def request_fence(self) -> UUID:
        """Reserve the independent head durably and return its fresh nonce, or raise."""

    def reconcile(self, nonce: UUID, *, commit_confirmed: bool) -> None:
        """Reconcile even after abort or uncertain commit. Verify persistence before ack."""


@contextmanager
def _change(target, digest, routine, coordinator):
    """Fence a protected loss through the operator and report the commit outcome once."""
    nonce = None
    confirmed = False
    if coordinator is not None:
        nonce = coordinator.request_fence()
        if not isinstance(nonce, UUID) or nonce.int == 0:
            raise ValueError("Missing pending registry nonce")
    try:
        required = (routine, "registry_begin") if nonce else (routine,)
        with target.editor(digest, *required) as (db, _):
            if nonce is not None:
                db.execute("SELECT api.registry_begin(%s)", (nonce,))
            yield db
        confirmed = True
    finally:
        if coordinator is not None:
            coordinator.reconcile(nonce, commit_confirmed=confirmed)


def deactivate(target: Target, digest: str, account: UUID, *, coordinator: RegistryCoordinator):
    """Revoke this account and its sessions together under the independent pending head."""
    if coordinator is None:
        raise ValueError("Missing registry operator")
    with _change(target, digest, "deactivate_account", coordinator) as db:
        db.execute("SELECT api.deactivate_account(%s)", (account,))


def replace_grants(target: Target, digest: str, changes: list[Grants], *,
                   coordinator: RegistryCoordinator | None = None):
    """Apply one atomic change as the verified administrator or scoped manager.

    Supply the coordinator for protected losses. SQL additionally rejects any
    unfenced loss after an acquisition or backup. Never retry a failed commit.
    """
    if not changes or len({(g.kind, g.resource, g.actor) for g in changes}) != len(changes):
        raise ValueError("Require one replacement per actor and resource")
    with _change(target, digest, "set_grants", coordinator) as db:
        for grant in changes:
            db.execute("SELECT api.set_grants(%s,%s,%s,%s::text[])",
                       (grant.kind, grant.resource, grant.actor, list(grant.rights)))
