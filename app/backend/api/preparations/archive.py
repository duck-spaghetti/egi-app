"""Compose authorized workspace storage operations without retaining credentials."""

from contextlib import contextmanager
import hashlib
import io
from uuid import NAMESPACE_URL, uuid5

from fastapi import Request
from starlette.concurrency import run_in_threadpool

from .http import Failure, session


def _identity(source, destination):
    """Preserve text bytes as a separately versioned extraction."""
    while block := source.read(65536):
        destination.write(block)
    return "text/plain; charset=utf-8"


def _key(request_key):
    """Derive a stable extraction key distinct from the upload key."""
    return uuid5(NAMESPACE_URL, f"egi:text-extraction:{request_key}")


def selected(request):
    """Return only the explicitly composed editorial storage resources."""
    return getattr(request.app.state, "preparation_storage", None)


def _flows(request, resources):
    """Bind each SQL transaction to the current verified session."""
    from psycopg.rows import tuple_row
    from sync.archive_flows import ArchiveFlows
    digest = session(request, True)
    desk = request.app.state.resources.moderation.desk

    class SessionFlows(ArchiveFlows):
        """Use the app's verified editorial connection per transition."""

        def _query(self, sql, args):
            """Commit before the coordinator transfers object bytes."""
            with desk.acting(digest) as (connection, _):
                with connection.cursor(row_factory=tuple_row) as cursor:
                    return cursor.execute(sql, args).fetchone()[0]

    return SessionFlows(None, resources.originals, resources.extractions)


async def acquire_text(request: Request, workspace, raw, expected, public, key, source_id):
    """Acquire first, then register the text extraction with a stable retry key."""
    resources = selected(request)
    if resources is None or resources.profile != "ingest":
        raise Failure(503, "archive_unavailable")
    from sync.archive_flows import ArchiveScope
    from egi_archive.objects import ArchiveError
    metadata = {
        "kind": "text", "domain": f"workspace:{workspace}", "resource": f"input:{key}",
        "sha256": hashlib.sha256(raw).hexdigest(), "byte_length": len(raw),
        "media_type": "text/plain; charset=utf-8", "acquired_at": None,
        "source_id": str(source_id), "provenance": {"public_attestation": public},
    }
    flows = _flows(request, resources)

    def perform():
        """Run blocking storage I/O outside the event loop."""
        receipt = flows.acquire(ArchiveScope("workspace", workspace, expected), key, metadata, io.BytesIO(raw))
        extraction = flows.extract(ArchiveScope("workspace", workspace, expected + 1),
            receipt["acquisition_id"], _key(key),
            {"method": "community-text", "version": "1", "configuration": {}}, _identity, io.BytesIO())
        return {"input_id": receipt["input_id"], "input_hash": receipt["sha256"],
                "metadata_revision": expected + 1, "storage": {
                    "acquisition_id": receipt["acquisition_id"], "acquisition_status": "complete",
                    "extraction_status": "complete", "extraction_id": extraction["extraction_id"]}}
    try:
        return await run_in_threadpool(perform)
    except ArchiveError:
        raise Failure(503, "archive_unavailable") from None


async def read_original(request: Request, workspace, acquisition):
    """Authorize the exact original on every read and verify its bytes."""
    from .http import execute
    value = await execute(request, "SELECT preparation.read_acquisition(%s,%s) AS result",
                          (workspace, acquisition))
    resources = selected(request)
    if resources is None or resources.originals is None:
        raise Failure(503, "archive_unavailable")
    from egi_archive.objects import ArchiveError, copy_verified, resolve_content
    def read():
        """Verify the bounded Community original through the selected store."""
        content = value["content"]
        if content["byte_length"] > 5 * 1024 * 1024:
            raise Failure(413, "input_too_large")
        store = resources.originals
        if resources.profile == "read":
            store = store._store
        selected_store, ref = resolve_content(content, {(store.region, store.bucket): store})
        output = io.BytesIO()
        copy_verified(selected_store, ref, output)
        return output.getvalue(), ref.media_type
    try:
        result = await run_in_threadpool(read)
        current = await execute(request, "SELECT preparation.read_acquisition(%s,%s) AS result",
                                (workspace, acquisition))
        if current["content"]["content_id"] != value["content"]["content_id"]:
            raise Failure(404, "archive_acquisition_not_found")
        return result
    except ArchiveError:
        raise Failure(503, "archive_unavailable") from None


async def acquire_edition(request, workspace, raw, delivery, options, fmt, meta):
    """Retain the original before attempting semantic validation."""
    resources = selected(request)
    if resources is None or resources.profile != "ingest":
        raise Failure(503, "archive_unavailable")
    from sync.archive_flows import ArchiveScope
    from egi_archive.objects import ArchiveError
    encoding = options.get("encoding", "UTF8")
    if fmt not in ("csv", "json") or encoding not in ("UTF8", "LATIN1"):
        raise Failure(422, "invalid_edition_options")
    revision = meta["metadata_revision"]
    metadata = {
        "kind": "edition_member", "domain": f"workspace:{workspace}", "resource": f"edition:{delivery}",
        "sha256": hashlib.sha256(raw).hexdigest(), "byte_length": len(raw),
        "media_type": "text/csv" if fmt == "csv" else "application/json",
        "acquired_at": None, "source_id": str(meta["source_id"]),
        "provenance": {"public_attestation": False, "options": options},
        "format": fmt, "encoding": encoding, "delivery": str(delivery), "member": "upload",
    }
    flows = _flows(request, resources)

    def perform():
        """Commit acquisition before running the existing file parser."""
        scope = ArchiveScope("workspace", workspace, revision)
        receipt = flows.acquire(scope, delivery, metadata, io.BytesIO(raw))
        return receipt, scope

    try:
        receipt, scope = await run_in_threadpool(perform)
        return await finish_edition(request, workspace, raw, delivery, options, fmt, receipt, scope)
    except ArchiveError:
        raise Failure(503, "archive_unavailable") from None


async def finish_edition(request, workspace, raw, delivery, options, fmt, receipt, scope, request_key=None):
    """Register a validated index or preserve the failed attempt for retry."""
    import json
    from psycopg.types.json import Jsonb
    from .edition_files import FileProblem, index_file
    from egi_archive.objects import ArchiveError
    resources = selected(request)
    flows = _flows(request, resources)
    encoding = options.get("encoding", "UTF8")
    recipe = {"method": "community-records", "version": "1", "configuration": {
        "format": fmt, "encoding": encoding, "options": options}}

    def perform():
        """Run parser and fixed SQL transitions without holding a transaction over I/O."""
        from sync.archive_flows import ArchiveScope
        from uuid import uuid5, NAMESPACE_URL
        key = request_key or uuid5(NAMESPACE_URL, f"egi:edition-extraction:{delivery}")
        from sync.archive_flows import ArchiveParseError
        index = None

        def parse(source, destination):
            """Parse verified bytes and write the versioned index."""
            nonlocal index
            index = index_file(source.read(), fmt, encoding, options.get("delimiter"), options.get("record_path"))
            destination.write(json.dumps(index, sort_keys=True, separators=(",", ":")).encode())
            return "application/json"

        def describe(error):
            """Expose only the existing safe file diagnostics."""
            if isinstance(error, FileProblem):
                return {"code": error.code, **({"record_no": error.record} if error.record is not None else {})}
            return None

        try:
            extraction, reused = flows.extract(scope, receipt["acquisition_id"], key, recipe, parse, io.BytesIO(),
                                               describe_failure=describe, with_status=True)
        except ArchiveParseError as error:
            return {**error.detail, "storage": {"acquisition_id": receipt["acquisition_id"],
                    "acquisition_status": "complete", "extraction_status": "failed"}}, 422
        if index is None:
            # A completed extraction can precede a crash before edition registration.
            index = index_file(raw, fmt, encoding, options.get("delimiter"), options.get("record_path"))
        member = {"key": "upload", "format": fmt, "encoding": encoding, "sha256": receipt["sha256"]}
        manifest = {"members": [member], "complete": options.get("complete", False),
                    "scope": {"label": options["scope"]} if options.get("scope") else {}}
        for name in ("source_date", "source_version"):
            if options.get(name):
                manifest[name] = options[name]
        result = flows.register_edition(workspace, delivery, manifest, raw, index)
        result["storage"] = {"acquisition_id": receipt["acquisition_id"], "acquisition_status": "complete",
                             "extraction_status": "complete", "extraction_id": extraction["extraction_id"]}
        return result, 200 if reused else 201

    try:
        return await run_in_threadpool(perform)
    except ArchiveError:
        raise Failure(503, "archive_unavailable") from None


async def change_policy(request, sql, args):
    """Coordinate a fixed policy operation with the selected recovery channel."""
    from .http import execute
    channel = getattr(request.app.state, "preparation_policy_channel", None)
    if channel is None or selected(request) is None:
        return await execute(request, sql, args, True)
    from contextlib import contextmanager
    from psycopg.rows import tuple_row
    from egi_archive.objects import ArchiveError
    from sync.archive_registry import RegistrySync
    digest = session(request, True)
    desk = request.app.state.resources.moderation.desk

    class Connection:
        """Return tuple rows for the shared registry coordinator."""
        def __init__(self, connection):
            self.connection = connection

        def execute(self, statement, params=()):
            return self.connection.cursor(row_factory=tuple_row).execute(statement, params)

    @contextmanager
    def connections():
        with desk.acting(digest) as (connection, _):
            yield Connection(connection)

    def perform():
        coordinator = RegistrySync(connections, channel)
        return coordinator.mutate(lambda db: db.execute(sql, args).fetchone()[0])

    try:
        return await run_in_threadpool(perform)
    except ArchiveError:
        raise Failure(503, "archive_unavailable") from None
