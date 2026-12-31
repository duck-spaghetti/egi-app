"""Bounded local protocol shared by the web client and the separate editorial operator."""

from dataclasses import dataclass
import json
import os
from pathlib import Path
import socket
import stat
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_ORIGINAL = 8 * 1024 * 1024
MAX_HEADER = 65536
BUCKET = "editor-originals"


class TransferError(Exception):
    """Report only a safe outcome and never relay a database or storage diagnostic."""

    def __init__(self, status=503):
        """Keep uncertain deliveries distinguishable from denials and invalid orders."""
        self.status = status if status in (403, 404, 409, 422, 429) else 503
        super().__init__("operator_unavailable")


class Message(BaseModel):
    """Allow only documented fields on the private channel."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class Document(Message):
    """Bind the submitted name and byte fingerprint to the caller's retry key."""

    request_id: UUID
    name: str = Field(min_length=1, max_length=120, pattern=r"^[^/\\\x00-\x1f\x7f]+$")
    size: int = Field(strict=True, gt=0, le=MAX_ORIGINAL)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")

    @field_validator("name")
    @classmethod
    def supported(cls, value):
        """Accept plain filenames for supported structured originals only."""
        if value.strip() != value or not value.lower().endswith((".csv", ".json")):
            raise ValueError("invalid_name")
        return value

    @property
    def format(self):
        """Select a trusted media type from the admitted suffix."""
        return self.name.rsplit(".", 1)[-1].lower()


class Reserve(Message):
    """Verify live source rights before creating a private worksheet."""

    action: Literal["reserve"] = "reserve"
    document: Document


class Capture(Message):
    """Request a single-use byte transfer for the reserved scope."""

    action: Literal["capture"] = "capture"
    document: Document
    preparation: UUID
    source: UUID


class Reuse(Message):
    """Resolve a completed original by its exact byte fingerprint and the current actor."""

    action: Literal["reuse"] = "reuse"
    document: Document
    source: UUID


class Retrieve(Message):
    """Resolve the current SQL receipt instead of accepting storage coordinates."""

    action: Literal["retrieve"] = "retrieve"
    preparation: UUID
    acquisition: UUID


class Grant(Message):
    """Replace one complete capability set under the verified human session."""

    kind: Literal["preparation", "source", "catalogue"]
    resource: UUID
    actor: UUID
    rights: list[str] = Field(max_length=32)


class Replace(Message):
    """Keep related grant changes in a single transaction."""

    action: Literal["grants"] = "grants"
    changes: list[Grant] = Field(min_length=1, max_length=100)

    @field_validator("changes")
    @classmethod
    def unique(cls, changes):
        """Refuse competing intents for the same grant before reserving any external marker."""
        if len({(g.kind, g.resource, g.actor) for g in changes}) != len(changes):
            raise ValueError("Require one replacement per actor and resource")
        return changes


class Deactivate(Message):
    """Fence session and account loss as one operation."""

    action: Literal["deactivate"] = "deactivate"
    account: UUID


class Visibility(Message):
    """Recheck the reviewed policy version before a visibility change."""

    action: Literal["visibility"] = "visibility"
    catalogue: UUID
    kind: Literal["location", "listing", "address", "point"]
    item: UUID
    hidden: bool = Field(strict=True)
    revision: int = Field(ge=0, strict=True)
    reason: str = Field(min_length=1, max_length=500)


class Order(Message):
    """Address one physical catalogue, never an arbitrary endpoint or operation."""

    session: str = Field(pattern=r"^[0-9a-f]{64}$", repr=False)
    endpoint: tuple[str, int, str]
    operation: Annotated[Reserve | Capture | Reuse | Retrieve | Replace | Deactivate | Visibility,
                         Field(discriminator="action")]


def private(path, kind):
    """Require an absolute canonical private directory, socket or regular file owned by this user."""
    info = path.lstat()
    if (path.resolve(strict=True) != path or info.st_uid != os.getuid()
            or info.st_mode & 0o077 or not kind(info.st_mode)):
        raise TransferError()


def receive(stream):
    """Read one bounded line without consuming subsequent binary content."""
    line = stream.readline(MAX_HEADER + 1)
    if len(line) > MAX_HEADER or not line.endswith(b"\n"):
        raise TransferError()
    return line


def send(connection, value):
    """Refuse an oversized JSON envelope before attempting a write."""
    body = json.dumps(value, separators=(",", ":"), allow_nan=False).encode() + b"\n"
    if len(body) > MAX_HEADER:
        raise TransferError(422)
    connection.sendall(body)


def reply(stream):
    """Interpret only the protocol's finite set of safe statuses."""
    response = json.loads(receive(stream))
    if not isinstance(response, dict) or type(response.get("status")) is not int:
        raise TransferError()
    if response["status"] != 200:
        raise TransferError(response["status"])
    return response


@dataclass(frozen=True)
class Operator:
    """Contact the installed local service without loading its packages or credentials."""

    path: Path

    def request(self, target, digest, operation, *, data=None):
        """Use one private socket per request. Never retry a write with an unknown outcome."""
        order = Order(endpoint=(str(target.socket), target.port, target.database), session=digest, operation=operation)
        try:
            private(self.path.parent, stat.S_ISDIR)
            private(self.path, stat.S_ISSOCK)
            with socket.socket(socket.AF_UNIX) as connection:
                connection.settimeout(45)
                connection.connect(str(self.path))
                with connection.makefile("rb") as stream:
                    send(connection, order.model_dump(mode="json"))
                    response = reply(stream)
                    if isinstance(operation, Capture):
                        token = response["token"]
                        if not isinstance(token, str) or len(token) != 64 or len(data) != operation.document.size:
                            raise TransferError()
                        send(connection, {"token": token})
                        connection.sendall(data)
                        response = reply(stream)
                    if isinstance(operation, Retrieve):
                        size = response["size"]
                        if type(size) is not int or not 0 < size <= MAX_ORIGINAL:
                            raise TransferError()
                        content = stream.read(size)
                        if len(content) != size:
                            raise TransferError()
                        return content
                    return response["receipt"]
        except (OSError, ValueError, KeyError, TypeError, RecursionError):
            raise TransferError() from None
