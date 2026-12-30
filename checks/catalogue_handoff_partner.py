"""Run one isolated producer or recovery step from the selected importer's Git archive."""

from datetime import datetime, timedelta, timezone
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
from uuid import uuid4

import psycopg


def require(condition):
    """Stop the disposable run on inconsistent evidence, without logging its contents."""
    if not condition:
        raise RuntimeError("Handoff invariant failed")


def deliver(target, archive, source, prep):
    """Commit two originals, their sealed selectors and a separately verified extraction."""
    from sync.baseline import session
    from sync.baseline_evidence import Editions

    editions = Editions(target)
    with session("importer", target) as db:
        run = db.execute("SELECT api.preparation_run(%s,%s,'fixture','1','{}','{}')->>'run_id'",
                         (prep, uuid4())).fetchone()[0]
    delivery = str(uuid4())
    members = []
    for fmt, name, data, media, value in (
        ("csv", "locations", b'1,"A,B"', "text/csv", "A,B"),
        ("json", "schools", '[{"name":"Caffè"}]'.encode(), "application/json", "Caffè"),
    ):
        key = uuid4()
        edition = dict(delivery=delivery, member=name, format=fmt, encoding="UTF8")
        original = archive.acquire(source, key, name, BytesIO(data), media, edition=edition)
        require(archive.acquire(source, key, name, BytesIO(data), media, edition=edition) == original)
        acquisition = original["acquisition_id"]
        with session("importer", target) as db:
            revision = db.execute("SELECT api.preparation_read(%s)", (prep,)).fetchone()[0]["revision"]
        start, end = (0, len(data)) if fmt == "csv" else (1, len(data) - 1)
        record = dict(key=name, start=start, end=end, quote=data[start:end].decode(), facts={"name": value})
        if fmt == "json":
            record["path"] = [0]
        editions.ingest(prep, revision, uuid4(), uuid4(), run, acquisition, data, [record])
        members.append(dict(key=name, acquisition_id=acquisition, sha256=hashlib.sha256(data).hexdigest(),
                            run_id=run, count=1))
    first, second = (member["acquisition_id"] for member in members)
    operation = archive.start_extraction(source, uuid4(), first, "csv", "1", {})
    extraction = archive.store(operation, str(source), BytesIO(b"[]"), "application/json", extraction=True)
    stream = BytesIO()
    archive.copy(source, first, stream, extraction["extraction_id"])
    require(stream.getvalue() == b"[]")
    sealed = editions.seal(prep, source, delivery, {"scope": "city", "members": members})
    require(editions.receipts(prep, delivery) == [sealed])
    return dict(first=first, second=second, extraction=extraction["extraction_id"], delivery=delivery, sealed=sealed)


def exercise(root, action, args, target):
    """Keep the local object fixture, operator service and encrypted snapshots outside app sessions."""
    from egi_archive.backups import Restic
    from egi_archive.objects import S3Objects
    from sync.archive_registry import RegistryChannel
    from sync.baseline import PROFILES, session
    from sync.baseline_backup import Backup, Recovery, Registry, verified_copies
    from sync.baseline_evidence import EvidenceArchive, register_source
    from tests.test_egi_baseline_archive import FileObjects

    key = root / "key"
    registry_root = root.parent / "registry" / "registry"
    if action == "register":
        registry_root.mkdir(mode=0o700, parents=True)
        with key.open("xb") as stream:
            stream.write(secrets.token_hex(32).encode())
    secondary = Restic(os.environ["EGI_ARCHIVE_RESTIC"], registry_root / "encrypted", key)
    disk = FileObjects(root / "objects")
    originals = S3Objects(disk, "originals", "local-test")
    extractions = S3Objects(disk, "extractions", "local-test")
    channel = RegistryChannel(FileObjects(root.parent), "registry", secondary, root)
    registry = Registry(target, channel)
    recovery = Recovery(target, channel)
    if action == "register":
        for profile in PROFILES:
            with session(profile, target):
                pass
        secondary.init()
        request = uuid4()
        body = {"name": "Handoff", "source_kind": "text"}
        source = register_source(target, request, body)
        require(register_source(target, request, body) == source)
        return source
    if action == "worksheet":
        source, files = args
        archive = EvidenceArchive(target, originals, extractions)
        results = []
        for name, original in files:
            fmt = name.rsplit(".", 1)[-1]
            require(fmt in ("csv", "json"))
            edition = dict(delivery=str(uuid4()), member=name, format=fmt, encoding="UTF8")
            key = uuid4()
            media = "text/csv" if fmt == "csv" else "application/json"
            record = archive.acquire(source, key, name, BytesIO(original.encode()), media, edition=edition)
            require(archive.acquire(source, key, name, BytesIO(original.encode()), media, edition=edition) == record)
            results.append([name, record["acquisition_id"]])
        return results
    if action == "deliver":
        return deliver(target, EvidenceArchive(target, originals, extractions), *args)
    if action == "suppress":
        def suppress(db):
            """Apply one suppression as the authorized writer."""
            db.execute("SELECT api.evidence_suppress(%s,%s,'Withdrawn')", args)

        registry.mutate(lambda: session("evidence_writer", target), suppress)
        return True
    if action == "check_rollback":
        stream = BytesIO()
        EvidenceArchive(target, originals, extractions).copy(*args, stream)
        require(stream.getvalue() == b'1,"A,B"')
        return True
    if action == "denied":
        with session("importer", target) as db:
            try:
                db.execute("SELECT api.evidence_read(%s,%s)", args)
            except psycopg.errors.InsufficientPrivilege:
                return True
        raise RuntimeError("Revoked evidence visible")
    if action == "snapshot":
        def dump(snapshot, path):
            """Export the frozen snapshot with just the private structural service."""
            subprocess.run([os.environ["EGI_PG_BIN"] + "/pg_dump", "-w", "-Fc", f"--snapshot={snapshot}",
                            "-f", path, "service=setup"], check=True, timeout=90)

        stores = {(s.region, s.bucket): s for s in (originals, extractions)}
        manifest, receipt = Backup(target, stores, secondary, root).create(
            datetime.now(timezone.utc) + timedelta(days=1), dump)
        require(len(manifest["contents"]) >= 2)
        secondary.restore(receipt, root / "verified")
        payload, = (root / "verified").rglob("database.dump")
        require(json.loads(payload.with_name("manifest.json").read_text()) == manifest)
        (root / "receipt").write_text(receipt)
        return True
    receipt = (root / "receipt").read_text()
    payload, = (root / "verified").rglob("database.dump")
    manifest = json.loads(payload.with_name("manifest.json").read_text())
    if action == "close":
        recovery.close(manifest["backup_id"], datetime.now(timezone.utc) + timedelta(minutes=20))
        return True
    if action != "release":
        raise ValueError("Invalid trial operation")
    lease = channel.current_restore(manifest["backup_id"])
    _, copies = verified_copies(manifest, payload.with_name("contents"), tempfile.mkdtemp(dir=root))
    result = recovery.open(lease, manifest, receipt, copies)
    require(result["revoked"] > 0 and result["suppressed"] > 0 and result["quarantined"] > 0)
    require(result["verified_copies"] == len(manifest["contents"]))
    # finish verifies the independent head, acknowledges it, audits as maintenance, then releases the lock.
    verified = recovery.finish(lease)
    require(channel.latest_verified()[0] == verified and registry.export()["nonce"] is None)
    require(verified["registry"]["high"] == result["registry_high"])
    return {key: result[key] for key in ("revoked", "suppressed", "quarantined", "verified_copies")}


def convert_timetable(socket, target, feed, day, pointer, label):
    """Drive the real SQL poll and separately prepare an independent historical SQLite oracle."""
    from unittest.mock import patch
    from sync.transport_load import TransportLoader
    from tests.gtfs_fixture import gtfs_zip, historical_edition
    from transport.rail import poll_rail
    from transport.transport import poll, GTFS_URL

    require(feed in ("roma_mobilita", "trenitalia") and pointer in ("active.json", "pending.json"))
    root = socket / ("test-" + feed)
    first = datetime.fromisoformat(day).date()
    rail = feed == "trenitalia"
    if rail:
        content = (Path.cwd() / "tests/fixtures/transport-netex.xml.gz").read_bytes()
        if label.startswith("cutover-") or day != "2026-01-05":
            import gzip
            xml = gzip.decompress(content).replace(b"2026-01-07", (first + timedelta(days=2)).isoformat().encode())
            xml = xml.replace(b"2026-01-05", first.isoformat().encode())
            if label.startswith("cutover-"):
                xml = xml.replace(b"<Name>Regionale</Name>", b"<Name>Regionale " + label.encode() + b"</Name>", 1)
            content = gzip.compress(xml, mtime=0)
    else:
        content = gtfs_zip(label, start=first)
    version = hashlib.sha256(content).hexdigest() + "-6"
    today = first - timedelta(days=int(pointer == "pending.json"))

    def fetch(url, destination, maximum):
        """Return synthetic publisher bytes without leaving the trial directory."""
        if rail or url == GTFS_URL:
            destination.write_bytes(content)
        else:
            destination.write_text(hashlib.md5(content).hexdigest())
        return {"requested_url": url, "retrieved_at": day + "T00:00:00+00:00"}

    clock = "transport.rail.rome_today" if rail else "transport.transport.rome_today"
    with patch(clock, return_value=today.isoformat()), patch("sqlite3.connect", side_effect=AssertionError):
        (poll_rail if rail else poll)(root, fetch, loader=TransportLoader(target, feed))
    manifest = json.loads((root / pointer).read_bytes())
    require(manifest["version"] == version and not list(root.rglob("*.sqlite")))
    oracle = socket / ("oracle-" + feed) / version
    if not oracle.exists():
        historical_edition(oracle, content, feed, first)
    return version


def restore_timetable(socket, target, feed, version, destination):
    """Replay only the selected real original from a local read-only storage client."""
    from unittest.mock import patch
    from egi_archive.storage import Storage
    from sync.transport_load import TransportLoader
    from transport.edition_storage import EditionStorage, DATASETS
    from transport.stored_poll import binding
    from transport.transport import atomic_json

    bucket = Path(destination)
    require(bucket.is_absolute() and bucket.resolve(strict=True) == bucket and feed in DATASETS)
    root = socket / ("stored-" + feed)
    root.mkdir(exist_ok=True, mode=0o700)
    archive = EditionStorage(feed, Storage.from_env({"EGI_STORAGE": bucket.as_uri()},
                                                   prefix=DATASETS[feed][0], read_only=True))
    loader = TransportLoader(target, feed)
    binding(root, archive, loader, initialize=True)
    pointer, _ = archive.select(version)
    require("timetable" in pointer)
    before = loader.metadata(pointer)
    with patch("sqlite3.connect", side_effect=AssertionError):
        archive.attest(root, pointer, loader, verify_originals=True)
    require(pointer["sql_counts"] == loader.metadata(pointer))
    atomic_json(root / "active.json", pointer)
    return "created" if before is None else "replayed"


def realtime(socket, timestamp):
    """Ask the selected producer to acquire all three synthetic streams without HTTP."""
    from tests.test_realtime_edition import payload
    from transport.realtime import poll_realtime

    root = socket / "test-roma_mobilita"
    require(root.resolve() == root and root.is_dir() and type(timestamp) is int)

    def serve(url, destination, maximum):
        """Return synthetic protobuf messages in place of each remote publisher."""
        destination.write_bytes(payload(timestamp))

    result = poll_realtime(root, serve, lambda: timestamp)
    require(result["result"] == "updated" and not result["vehicles_stale"])
    return result


def restore_pair(socket, target, feed, pair, stop_before_pending):
    """Run the actual producer lock, journal and recovery on the private synthetic root."""
    from sync.transport_load import TransportLoader
    from transport.operations import rollback, resume_rollback

    require(feed in ("roma_mobilita", "trenitalia"))
    root = socket / ("test-" + feed)
    require(root.resolve() == root and root.is_dir())
    loader = TransportLoader(target, feed)
    if pair is None:
        return resume_rollback(root, loader)
    require(len(pair) == 2)
    if stop_before_pending:
        def interrupt(event, args):
            """Inject an I/O failure at the second rename in this disposable process only."""
            if event == "os.rename" and args[1] == str(root / "pending.json"):
                raise InterruptedError("Interrupted synthetic pointer pair")

        sys.addaudithook(interrupt)
    try:
        return rollback(root, loader, *pair)
    except InterruptedError:
        require(stop_before_pending and (root / ".rollback-pointers.json").is_file())
        return {"result": "interrupted"}


def main():
    """Restrict execution to an owned, socket-only fixture and its extracted producer archive."""
    os.umask(0o077)
    directory = Path.cwd()
    socket = directory.parent
    record = json.loads((socket / "resource.json").read_text())
    require(record["phase"] == "running" and record["path"] == str(socket)
            and record["inode"] == socket.stat().st_ino and record["uid"] == os.getuid())
    require(directory.name == "producer" and Path(os.environ["PGSERVICEFILE"]) == socket / "operator.conf")
    sys.path.insert(0, str(directory))
    from sync import baseline
    from egi_archive import backups

    require(all(Path(module.__file__).is_relative_to(directory) for module in (baseline, backups)))
    request = json.load(sys.stdin)
    require(request["provider"] == baseline.PROVIDER_REVISION and tuple(request["pin"]) == baseline.BASELINE)
    action = request["action"]
    restored = action in ("close", "release") or (action == "denied" and request["restored"])
    target = baseline.Target(socket, 55437, "egi_recovered" if restored else "egi_app_trial")
    if action == "addresses":
        from importers.anncsu import pipeline
        from sync.catalogue import load_reference
        from tests.anncsu_fixture import capture
        package = pipeline.prepare(capture(socket / "street-fixture"), socket / "street-runtime")
        delivery = load_reference(target, package)
        require(delivery["outcome"] == "activated" and load_reference(target, package)["outcome"] == "no_op")
        result = delivery["active"]["snapshot_id"]
    elif action == "restore-pair":
        result = restore_pair(socket, target, *request["args"])
    elif action == "realtime":
        result = realtime(socket, *request["args"])
    elif action == "restore-timetable":
        result = restore_timetable(socket, target, *request["args"])
    elif action == "convert":
        result = convert_timetable(socket, target, *request["args"])
    elif action == "transport":
        from sync.transport_load import TransportLoader
        feed, manifest, relative, replay = request["args"]
        path = (socket / relative).resolve(strict=True)
        require(path.is_relative_to(socket) and path.suffix == ".sqlite")
        result = TransportLoader(target, feed).ensure(manifest, path, replay=replay)
    else:
        result = exercise(socket / "archive", action, request["args"], target)
    print(json.dumps(result, default=str))


if __name__ == "__main__":
    main()
