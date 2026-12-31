"""Serve one local request at a time without ever accepting SQL, paths or executable names."""

from contextlib import contextmanager
import json
import secrets
from time import monotonic

import psycopg
from pydantic import ValidationError

from app.backend.api.moderation.catalogue_access import apply_rights
from app.backend.db.catalogue import Unavailable
from app.editorial_transfer import Capture, Order, Reserve, Retrieve, Reuse, TransferError, receive, send


def change(operator, digest, operation):
    """Hold the SQL writer lock while claiming the verified independent registry."""
    registry = operator.registry
    registry.channel.authorized_snapshot(registry)
    required = {"grants": "set_grants", "deactivate": "deactivate_account", "visibility": "visibility_set"}

    @contextmanager
    def transaction():
        """Rebind the verified editor on the connection that will apply the change."""
        with operator.editor.editor(digest, "registry_begin", required[operation.action]) as (db, _):
            yield db

    # Deny an expired session before reserving any external head.
    with operator.editor.editor(digest) as (_, identity):
        if operation.action == "deactivate" and identity["role"] != "admin":
            raise TransferError(403)
    try:
        return registry.mutate(transaction, lambda db: apply_rights(db, operation))
    except (psycopg.Error, ValueError, TransferError, Unavailable):
        # A refused transaction needs a verified rollback receipt, never a repeated decision.
        registry.reconcile()
        raise


def transfer(connection, stream, size):
    """Accept the bytes only on the already authorized socket under a short-lived single-use nonce."""
    token = secrets.token_hex(32)
    deadline = monotonic() + 30
    send(connection, {"status": 200, "token": token})
    proof = json.loads(receive(stream))
    if (not isinstance(proof, dict) or set(proof) != {"token"} or not isinstance(proof["token"], str)
            or not proof["token"].isascii() or not secrets.compare_digest(proof["token"], token)):
        raise TransferError(403)
    content = stream.read(size)
    if monotonic() > deadline or len(content) != size:
        raise TransferError(422)
    return content


def execute(connection, stream, operator):
    """Route one closed command and reauthorize on every connection, including retries."""
    order = Order.model_validate_json(receive(stream))
    target = operator.editor
    if order.endpoint != (str(target.socket), target.port, target.database):
        raise TransferError(403)
    digest, operation = order.session, order.operation
    if isinstance(operation, Reserve):
        result = operator.reserve(digest, operation.document)
    elif isinstance(operation, Capture):
        operator.bind(digest, operation)
        data = transfer(connection, stream, operation.document.size)
        result = operator.capture(digest, operation, data)
    elif isinstance(operation, Reuse):
        result = operator.reuse(digest, operation)
    elif isinstance(operation, Retrieve):
        data = operator.retrieve(digest, operation)
        send(connection, {"status": 200, "size": len(data)})
        connection.sendall(data)
        return
    else:
        result = change(operator, digest, operation)
    send(connection, {"status": 200, "receipt": result})


def serve(connection, operator):
    """Map all failures to safe outcomes without logging orders, secrets, file data or SQL."""
    connection.settimeout(30)
    try:
        with connection.makefile("rb") as stream:
            execute(connection, stream, operator)
        return
    except TransferError as failure:
        status = failure.status
    except (ValidationError, json.JSONDecodeError):
        status = 422
    except psycopg.Error as error:
        status = {"42501": 403, "40001": 409, "23505": 409, "22023": 422, "55000": 409}.get(error.sqlstate, 503)
    except Exception:
        status = 503
    try:
        send(connection, {"status": status})
    except OSError:
        pass
