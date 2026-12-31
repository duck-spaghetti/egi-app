"""Separate verified human sign-in from editorial grant changes on the catalogue DB."""

import asyncio
from dataclasses import asdict, dataclass, field
import secrets
from typing import Protocol
from uuid import UUID

from app.editorial_transfer import Deactivate, Grant, Replace, Visibility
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
    """Only the operator can claim the external head while holding the SQL fence."""

    def request(self, target: Target, digest: str, operation):
        """Apply one typed human decision or report a safe failure."""


def apply_rights(db, operation):
    """Apply one allowlisted administrative decision on the already bound connection."""
    if isinstance(operation, Replace):
        for grant in operation.changes:
            db.execute("SELECT api.set_grants(%s,%s,%s,%s::text[])",
                       (grant.kind, grant.resource, grant.actor, grant.rights))
    elif isinstance(operation, Deactivate):
        db.execute("SELECT api.deactivate_account(%s)", (operation.account,))
    elif isinstance(operation, Visibility):
        args = (operation.catalogue, operation.kind, operation.item, operation.hidden,
                operation.revision, operation.reason)
        return {"policy": db.execute("SELECT api.visibility_set(%s,%s,%s,%s,%s,%s)", args).fetchone()[0]}
    else:
        raise ValueError("Unknown decision")
    return {"saved": True}


def deactivate(target: Target, digest: str, account: UUID, *, coordinator: RegistryCoordinator):
    """Revoke this account and its sessions together under the independent pending head."""
    if coordinator is None:
        raise ValueError("Missing registry operator")
    coordinator.request(target, digest, Deactivate(account=account))


def replace_grants(target: Target, digest: str, changes: list[Grants], *,
                   coordinator: RegistryCoordinator | None = None):
    """Use the coordinated writer for losses and allow unfenced provisioning only where SQL permits."""
    operation = Replace(changes=[Grant(**asdict(grant)) for grant in changes])
    if coordinator is not None:
        coordinator.request(target, digest, operation)
        return
    with target.editor(digest, "set_grants") as (db, _):
        apply_rights(db, operation)
