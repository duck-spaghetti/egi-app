"""Exercise the optional S1 reader with the qualified full importer distribution."""

import hashlib
import json
import unittest
from unittest.mock import patch

from app.backend.api.transport.network import load_active, select_roots
from app.backend.api.transport.timetable import Edition, FEEDS, TimetableUnavailable
from tests.test_transport_editions import EditionFixture


class StoredEditionTests(EditionFixture, unittest.TestCase):
    """Verify both storage schemas, target scope and immutable dependencies."""

    def storage(self, *, historical=False, foreign=None):
        """Install the exact S1 layout in an isolated bucket, retaining an unrelated native copy."""
        import os
        from app.backend.api.transport.editions import PREFIX

        feed = FEEDS[0]
        prefix = PREFIX[feed]
        bucket = self.root.parent / "bucket"
        bucket.mkdir(exist_ok=True, mode=0o700)
        self.enterContext(patch.dict(os.environ, {"EGI_STORAGE": bucket.as_uri()}))
        binding = dict(feed=feed, prefix=prefix, destination=bucket.as_uri(),
                       sql=dict(socket="/tmp/proof", port=55555, database="trial"))
        (self.root / ".storage-binding.json").write_text(json.dumps(binding))

        def put(key, data):
            """Write only data for this unit fixture and return an exact S1 descriptor."""
            path = bucket / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            return dict(key=key, size=len(data), sha256=hashlib.sha256(data).hexdigest())

        def descriptor(name, digest):
            """Describe an opaque dependency that web must not open."""
            return dict(key=prefix + name, size=1, sha256=digest)

        pointer = dict(self.data)
        pointer.pop("receipt_sha256")
        digest = pointer["timetable"]["network_sha256"]
        files = dict(original=descriptor("captures/" + pointer["sha256"] + ".zip", pointer["sha256"]),
                     receipt=descriptor("receipts/" + "f" * 32 + ".json", "b" * 64),
                     network=put(prefix + "artifacts/networks/" + digest + ".json", self.network.read_bytes()))
        if historical:
            pointer.pop("timetable")
            files["departures"] = descriptor("artifacts/departures/" + "d" * 64 + ".sqlite", "d" * 64)
        if foreign:
            files[foreign]["key"] = files[foreign]["key"].replace(prefix, PREFIX[FEEDS[1]])
        schema = "egi-transport-storage/" + ("1" if historical else "2")
        manifest = dict(**pointer, files=files, feed=feed, schema=schema)
        key = prefix + "versions/" + pointer["version"] + "/manifest.json"
        pointer["storage_manifest"] = put(key, json.dumps(manifest).encode())
        self.pointer.write_text(json.dumps(pointer))
        return bucket / files["network"]["key"]

    def test_scoped_storage(self):
        """Read a bound network without native files and invalidate the warm cache on corruption."""
        from types import SimpleNamespace
        from app.backend.api.transport.network import verify_pointer

        path = self.storage()
        self.network.unlink()
        item = load_active(self.root)
        target = SimpleNamespace(socket="/tmp/proof", port=55555, database="trial")
        verify_pointer(self.root, item, FEEDS[0], target)
        target.database = "different"
        with self.assertRaises(ValueError):
            verify_pointer(self.root, item, FEEDS[0], target)
        data = path.read_bytes()
        path.write_bytes(b"!" + data[1:])
        self.assertEqual(select_roots([self.root], "2026-01-05"), [None])

    def test_storage_rollback(self):
        """An original format-1 rollback still reads through its SQL selection."""
        self.storage(historical=True)
        self.network.unlink()
        item = load_active(self.root)
        edition = Edition.from_network(FEEDS[0], item.manifest, item.network)
        self.assertEqual((edition.trips, edition.minutes), (3, 3))
        with self.assertRaises(TimetableUnavailable):
            Edition.from_network(FEEDS[1], item.manifest, item.network)

    def test_foreign_dependencies(self):
        """A valid outer hash must not legitimize objects from a different feed."""
        for role in ("original", "receipt"):
            with self.subTest(role=role):
                self.storage(foreign=role)
                self.assertEqual(select_roots([self.root], "2026-01-05"), [None])
