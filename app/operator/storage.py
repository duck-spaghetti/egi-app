"""Private local immutable originals and the encrypted registry's conditional head."""

from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
import stat
from tempfile import NamedTemporaryFile

from egi_archive.objects import ArchiveError
from sync.archive_registry import RegistryChannel

from app.editorial_transfer import MAX_ORIGINAL, TransferError, private


def encode(value):
    """Use deterministic bytes for retries of the same version descriptor."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def sync_directory(path):
    """Make a newly linked name durable before returning its receipt."""
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def directory(parent, name):
    """Create one private child and reject a substituted root or symlink."""
    private(parent, stat.S_ISDIR)
    path = parent / name
    try:
        path.mkdir(mode=0o700)
        sync_directory(parent)
    except FileExistsError:
        pass
    private(path, stat.S_ISDIR)
    return path


def read(path, maximum=MAX_ORIGINAL):
    """Read a bounded private regular file without following its final component."""
    private(path.parent, stat.S_ISDIR)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or info.st_size > maximum):
            raise TransferError()
        data = stream.read(maximum + 1)
        if len(data) != info.st_size:
            raise TransferError()
        return data


@contextmanager
def staged(path, data):
    """Flush an unaddressable temporary version before installing it atomically."""
    private(path.parent, stat.S_ISDIR)
    with NamedTemporaryFile(dir=path.parent, delete=False) as pending:
        try:
            pending.write(data)
            pending.flush()
            os.fsync(pending.fileno())
            yield pending.name
        finally:
            if os.path.exists(pending.name):
                os.unlink(pending.name)
    sync_directory(path.parent)


def first(path, data):
    """Return the one winning version, including after an interrupted response."""
    with staged(path, data) as name:
        try:
            os.link(name, path)
        except FileExistsError:
            pass
    return read(path, len(data) + 4096)


def ensure(path, data):
    """Treat a retry as success only after rereading the identical bytes."""
    if first(path, data) != data:
        raise TransferError(409)


class LocalRegistry(RegistryChannel):
    """Keep the secondary head independent of the SQL database and of primary storage."""

    def __init__(self, secondary, restic):
        """Use a version-checked local head and the existing verified Restic protocol."""
        super().__init__(None, None, restic, secondary)
        self.head = secondary / "current.json"
        self.lock = secondary / "registry.lock"
        self.verified_etag = None
        self.losses = {}

    def require_anchor(self, registry):
        """Require the independent primary identity before recovery or normal access."""
        anchor = self.head.parent / "primary.json"
        if read(anchor, 1024) != encode({"authority": registry.authority}):
            raise TransferError()

    def authorized_snapshot(self, registry):
        """Compare live SQL against the last independently verified head on every access."""
        self.require_anchor(registry)
        head, etag = self.read_head()
        if (not head or head.get("state") != "ready"
                or head.get("authority", registry.authority) != registry.authority):
            raise TransferError()
        if self.verified_etag != etag:
            verified, _ = self.latest_verified()
            self.losses = {key: verified["registry"][key] for key in ("high", "suppressed")}
            self.verified_etag = etag
        snapshot = registry.export()
        if (snapshot["nonce"] is not None or any(snapshot["registry"][k] != v for k, v in self.losses.items())
                or self.read_head() != (head, etag)):
            raise TransferError()
        return snapshot

    def read_head(self):
        """Open one atomic snapshot for a compare-and-set operation."""
        try:
            data = read(self.head, 4096)
        except FileNotFoundError:
            return None, None
        return json.loads(data), hashlib.sha256(data).hexdigest()

    def _replace(self, value, etag):
        """Serialize competing local writers and preserve the previous head on conflict."""
        fd = os.open(self.lock, os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR, 0o600)
        with os.fdopen(fd, "r+b") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if self.read_head()[1] != etag:
                raise ArchiveError("registry_head_conflict")
            with staged(self.head, encode(value)) as name:
                os.replace(name, self.head)
