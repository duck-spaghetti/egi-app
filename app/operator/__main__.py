"""Run a supervised local editorial archive on a private socket, independently of HTTP."""

import argparse
import fcntl
import os
from pathlib import Path
import selectors
import socket
import stat
import sys
from uuid import UUID

from egi_archive.backups import Restic
from sync import baseline
from sync.baseline_backup import Registry

from app.backend.db.catalogue import BASELINE, PROVIDER, Target
from app.editorial_transfer import private
from .originals import Originals
from .service import serve
from .storage import LocalRegistry


def installation(args):
    """Require the reviewed adapter and three separate provisioned SQL profiles."""
    if (baseline.PROVIDER_REVISION, baseline.BASELINE) != (PROVIDER, BASELINE):
        raise RuntimeError("Incompatible operator")
    for path in (args.primary, args.secondary, args.socket.parent):
        private(path, stat.S_ISDIR)
    if args.primary.is_relative_to(args.secondary) or args.secondary.is_relative_to(args.primary):
        raise RuntimeError("Expected independent storage directories")
    services = Path(os.environ["PGSERVICEFILE"])
    private(services, stat.S_ISREG)
    editor = Target(services, args.cluster, args.port, args.database)
    target = baseline.Target(args.cluster, args.port, args.database)
    with baseline.session("evidence_writer", target), editor.transaction("app_editor", "verify_session"):
        pass
    restic = Restic(os.environ["EGI_ARCHIVE_RESTIC"], args.secondary / "encrypted", args.primary / "key")
    channel = LocalRegistry(args.secondary, restic)
    registry = Registry(target, channel)
    channel.require_anchor(registry)
    marker, _ = channel.read_head()
    if marker and marker["state"] != "ready":
        registry.reconcile()
    channel.authorized_snapshot(registry)
    return Originals(editor, registry, args.source, args.primary, args.secondary)


def run(args):
    """Stop when the supervisor closes stdin. Keep one owner of this socket and archive."""
    private(args.primary, stat.S_ISDIR)
    fd = os.open(args.primary / "operator.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "r+b") as owner, socket.socket(socket.AF_UNIX) as server:
        fcntl.flock(owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
        operator = installation(args)
        server.bind(str(args.socket))
        try:
            args.socket.chmod(0o600)
            server.listen(8)
            with selectors.DefaultSelector() as selector:
                selector.register(server, selectors.EVENT_READ)
                selector.register(sys.stdin, selectors.EVENT_READ)
                print("ready", flush=True)
                while True:
                    for key, _ in selector.select():
                        if key.fileobj is sys.stdin:
                            return
                        connection, _ = server.accept()
                        with connection:
                            serve(connection, operator)
        finally:
            args.socket.unlink(missing_ok=True)


def main():
    """Choose one explicitly provisioned, local-only installation at process startup."""
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("primary", "secondary", "socket", "cluster"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--database", required=True)
    parser.add_argument("--source", type=UUID, required=True)
    run(parser.parse_args())


if __name__ == "__main__":
    main()
