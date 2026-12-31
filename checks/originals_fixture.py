"""Provision and supervise a local original archive for an owned synthetic catalogue."""

from contextlib import contextmanager
from dataclasses import dataclass
import os
from pathlib import Path
import secrets
import selectors
import subprocess
import sys
from uuid import UUID, uuid4

from psycopg.types.json import Jsonb

from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker, Grants, replace_grants
from app.editorial_transfer import Operator
from checks.catalogue_fixture import ROOT


PURGE_PROVIDER = "04bce7f976c665d36d7402d5137b264b24c4c54a"


def upgrade_preparation_purge(fixture):
    """Deploy the pinned migration to a fixture that owns its disposable PostgreSQL cluster."""
    fixture.check_database()
    provider = Path(os.environ.get("EGI_PREPARATION_PURGE_PROVIDER") or os.environ["EGI_CATALOGUE_PROVIDER"])
    git = ["git", "--no-replace-objects", "-C", str(provider)]
    if subprocess.run([*git, "cat-file", "-e", PURGE_PROVIDER], check=False).returncode:
        raise RuntimeError("Set EGI_PREPARATION_PURGE_PROVIDER to a repository with the pinned Database 021 commit")
    for path in ("sqitch.plan", "deploy/021_preparation_purge.sql", "verify/021_preparation_purge.sql",
                 "revert/021_preparation_purge.sql", "sql/preparation/trash_021.sql",
                 "sql/preparation/trash_before_021.sql", "sql/operations/attest_021.sql"):
        (fixture.source / path).write_bytes(subprocess.check_output([*git, "show", f"{PURGE_PROVIDER}:{path}"]))
    fixture.sqitch("deploy", "--verify")


@dataclass
class Archive:
    """Let the test supervisor own every non-web credential and both isolated stores."""

    fixture: object
    source: UUID
    primary: Path
    secondary: Path
    layer_settings: dict

    @property
    def endpoint(self):
        """Keep socket names short enough for the native Unix address limit."""
        return self.fixture.path / "editor.sock"

    @contextmanager
    def running(self):
        """Wait for a live private service and stop it through the supervisor pipe."""
        target = self.fixture.target
        self.fixture.check_database()
        environment = {name: os.environ[name] for name in ("PATH", "EGI_ARCHIVE_RESTIC")}
        environment["PGSERVICEFILE"] = str(self.primary / "service.conf")
        args = [sys.executable, "-B", "-m", "app.operator", "--primary", self.primary,
                "--secondary", self.secondary, "--socket", self.endpoint,
                "--cluster", target.socket, "--port", str(target.port),
                "--database", target.database, "--source", str(self.source)]
        with subprocess.Popen(args, cwd=ROOT, env=environment, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              start_new_session=True) as process:
            try:
                with selectors.DefaultSelector() as selector:
                    selector.register(process.stdout, selectors.EVENT_READ)
                    if not selector.select(timeout=45) or process.stdout.readline() != b"ready\n":
                        raise RuntimeError("Archive operator did not become ready")
                self.layer_settings["EGI_EDITORIAL_OPERATOR"] = str(self.endpoint)
                yield Operator(self.endpoint)
            finally:
                self.layer_settings.pop("EGI_EDITORIAL_OPERATOR", None)
                process.stdin.close()
                if process.wait(timeout=45) != 0:
                    raise RuntimeError("Archive operator was interrupted")

class SampleArchive(Archive):
    """Provide explicit source revocation for the synthetic editor."""

    def __init__(self, site, source, primary, secondary, actor):
        """Keep the management session outside both the web and the independent writer."""
        super().__init__(site.fixture, source, primary, secondary, site.layer_settings)
        self.admin = site.admin
        self.actor = actor

    def revoke(self):
        """Use the verified human manager and the real external registry to remove a right."""
        replace_grants(self.fixture.target, self.admin, [Grants("source", self.source, self.actor, ("read",))],
                       coordinator=Operator(self.endpoint))


def archive(site):
    """Provision one admitted source and three explicitly separated operator profiles."""
    from egi_archive.backups import Restic

    fixture = site.fixture
    fixture.check_database()
    target = fixture.target
    broker = Broker(target)
    digest = auth.token_hash(broker.sign_in("debug", site.password))
    try:
        with target.editor(digest, purpose="read") as (_, user):
            actor = UUID(user["actor_id"])
    finally:
        broker.close(digest)
    with target.editor(site.admin, "source_register", "source_admit") as (db, _):
        metadata = Jsonb(dict(name="Originali di prova", source_kind="text"))
        source = db.execute("SELECT api.source_register(%s,%s)", (uuid4(), metadata)).fetchone()[0]
        db.execute("SELECT api.source_admit(%s,'Synthetic files only')", (source,))
    replace_grants(target, site.admin, [
        Grants("source", source, actor, ("read", "edit", "evidence")),
        Grants("source", source, UUID(fixture.actors["evidence_writer"]), ("edit", "evidence")),
    ])
    primary, secondary = fixture.path / "vault", fixture.path / "replica"
    for path in (primary, secondary):
        path.mkdir(mode=0o700)
    install_services(target, primary)
    key = primary / "key"
    key.write_bytes(secrets.token_hex(32).encode())
    key.chmod(0o600)
    Restic(os.environ["EGI_ARCHIVE_RESTIC"], secondary / "encrypted", key).init()
    provision_registry(target, primary, secondary)
    return SampleArchive(site, source, primary, secondary, actor)


def provision_registry(target, primary, secondary):
    """Anchor a new owned trial independently before starting the operator on any socket."""
    from unittest.mock import patch
    from egi_archive.backups import Restic
    from sync.baseline import Target
    from sync.baseline_backup import Registry
    from app.operator.storage import LocalRegistry, encode, ensure
    from checks.storage_install import verify_install

    verify_install(ROOT, Path(os.environ["EGI_CATALOGUE_IMPORTER"]))
    with patch.dict(os.environ, {"PGSERVICEFILE": str(primary / "service.conf")}):
        restic = Restic(os.environ["EGI_ARCHIVE_RESTIC"], secondary / "encrypted", primary / "key")
        channel = LocalRegistry(secondary, restic)
        registry = Registry(Target(target.socket, target.port, target.database), channel)
        anchor = secondary / "primary.json"
        if anchor.exists() or anchor.is_symlink():
            raise RuntimeError("Cannot initialize an existing authority")
        if channel.read_head() == (None, None):
            snapshot = registry.export()
            if snapshot["nonce"] is not None:
                raise RuntimeError("Refuse to initialize a pending registry")
            channel.publish(str(uuid4()), None, snapshot)
        ensure(anchor, encode({"authority": registry.authority}))
        channel.authorized_snapshot(registry)


def install_services(target, primary):
    """Give the operator only its three actual profiles, even on a synthetic target."""
    common = f"host={target.socket}\nport={target.port}\ndbname={target.database}\n"
    profiles = ("app_editor", "evidence_writer", "evidence_backup")
    services = primary / "service.conf"
    services.write_text("".join(f"[{name}]\n{common}user=dev_{name}\n" for name in profiles))
    services.chmod(0o600)
