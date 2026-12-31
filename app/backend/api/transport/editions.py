"""Read the public network projection from one local, immutable transport edition."""

import hashlib
import json
import os
from pathlib import Path
import re


FEEDS = ("roma_mobilita", "trenitalia")
PREFIX = {"roma_mobilita": "private/transport/it/roma-mobilita/gtfs/",
          "trenitalia": "private/transport/it/trenitalia/netex/"}
CONVERTERS = {"roma_mobilita": "gtfs-rome/1", "trenitalia": "netex-rome/1"}
SOURCES = {"roma_mobilita": "https://romamobilita.it/sistemi-e-tecnologie/open-data/",
           "trenitalia": "https://www.cciss.it/nap/mmtis/public/catalog/Dataset/1077621"}
DIGEST = re.compile(r"[a-f0-9]{64}")
LIMIT = 256 * 1024 * 1024
BINDING = ".storage-binding.json"


def fingerprint(value):
    """Refuse a missing or malformed SHA-256 reference."""
    if not isinstance(value, str) or not DIGEST.fullmatch(value):
        raise ValueError("invalid_transport_digest")
    return value


def manifest_feed(manifest):
    """Recognize only the reviewed timetable recipes and bind them to their publisher."""
    feed = next((name for name, url in SOURCES.items() if manifest.get("source_url") == url), None)
    if "timetable" not in manifest:
        if "receipt_sha256" in manifest or ("sql_counts" in manifest and "storage_manifest" not in manifest):
            raise ValueError("incomplete_transport_manifest")
        if "storage_manifest" in manifest:
            if not feed or "sql_counts" not in manifest:
                raise ValueError("invalid_historical_selection")
            return feed
        return None
    data = manifest["timetable"]
    if feed is None or not isinstance(data, dict) or "sql_counts" not in manifest:
        raise ValueError("invalid_transport_recipe")
    config = {"modes": {"0": "tram", "1": "metro", "2": "rail", "3": "bus"},
              "timezone": "Europe/Rome", "minute_limit": 2880, "full_detail_zoom": 17,
              "simplification_m": {"11": 50.0, "13": 12.0, "15": 3.0}}
    if feed == "trenitalia":
        config["bbox"] = [41.65, 12.23, 42.05, 12.86]
    expected = dict(schema="egi-timetable/1", converter=CONVERTERS[feed], configuration=config,
                    network_sha256=fingerprint(data.get("network_sha256")),
                    logical_sha256=fingerprint(data.get("logical_sha256")))
    if json.dumps(data, sort_keys=True) != json.dumps(expected, sort_keys=True):
        raise ValueError("unknown_transport_recipe")
    if "storage_manifest" not in manifest:
        fingerprint(manifest.get("receipt_sha256"))
    return feed


def generation(path):
    """Invalidate cached reads after a write, replacement or change of filesystem identity."""
    if path.is_symlink() or not path.is_file():
        raise ValueError("invalid_transport_file")
    info = path.stat()
    if not 0 < info.st_size <= LIMIT:
        raise ValueError("invalid_network_size")
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def reference(ref, key, limit):
    """Confine each object to the exact expected key, size and digest."""
    if (not isinstance(ref, dict) or set(ref) != {"key", "size", "sha256"} or ref["key"] != key
            or type(ref["size"]) is not int or not 0 < ref["size"] <= limit):
        raise ValueError("invalid_transport_reference")
    return fingerprint(ref["sha256"])


def read_object(feed, key, size, digest):
    """Open only the scoped read-only S1 client. No producer or cloud fallback is allowed."""
    try:
        from egi_archive.storage import Storage, StorageError
    except ImportError:
        raise ValueError("transport_storage_unavailable") from None
    if not os.environ.get("EGI_STORAGE", "").startswith("file:///"):
        raise ValueError("local_transport_storage_required")
    try:
        store = Storage.from_env(prefix=PREFIX[feed], read_only=True)
        with store.open(key) as stream:
            raw = stream.read(size + 1)
    except StorageError:
        raise ValueError("transport_object_unavailable") from None
    if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("transport_integrity")
    return raw


def dependencies(files, prefix, feed, pointer, direct):
    """Check all declared roles and keys without granting the App access to private bytes."""
    required = {"original", "receipt", "network"}
    legacy = required | {"departures"}
    allowed = (required,) if direct else (legacy, legacy | {"native_manifest"})
    if not isinstance(files, dict) or set(files) not in allowed:
        raise ValueError("invalid_transport_dependencies")
    digest = fingerprint(pointer["sha256"])
    extension = ".zip" if feed == "roma_mobilita" else ".xml.gz"
    if (pointer["version"] != digest + "-6"
            or reference(files["original"], prefix + "captures/" + digest + extension, LIMIT) != digest):
        raise ValueError("invalid_transport_capture")
    receipt = files["receipt"]
    key = receipt["key"]
    if not re.fullmatch(re.escape(prefix) + r"receipts/[a-f0-9]{32}\.json", key):
        raise ValueError("invalid_transport_receipt")
    reference(receipt, key, 256 * 1024)
    if "native_manifest" in files:
        ref = files["native_manifest"]
        key = prefix + "evidence/native-manifests/" + fingerprint(ref["sha256"]) + ".json"
        reference(ref, key, 256 * 1024)
    if not direct:
        ref = files["departures"]
        key = prefix + "artifacts/departures/" + fingerprint(ref["sha256"]) + ".sqlite"
        reference(ref, key, 2**63 - 1)


def bound_network(root, pointer, target=None):
    """Match destination, feed, SQL service and immutable manifest before resolving a network."""
    binding = root / BINDING
    if binding.is_symlink() or generation(binding)[2] > 16384:
        raise ValueError("invalid_transport_binding")
    scope = json.loads(binding.read_bytes())
    feed, uri = scope["feed"], os.environ.get("EGI_STORAGE", "")
    if (feed not in PREFIX or not uri.startswith("file:///") or uri != scope["destination"]
            or scope["prefix"] != PREFIX[feed] or pointer["source_url"] != SOURCES[feed]
            or set(scope) != {"feed", "destination", "prefix", "sql"}):
        raise ValueError("foreign_transport_binding")
    if target is not None and scope["sql"] != dict(socket=str(target.socket), port=target.port,
                                                 database=target.database):
        raise ValueError("foreign_transport_database")
    prefix = PREFIX[feed]
    key = prefix + "versions/" + pointer["version"] + "/manifest.json"
    ref = pointer["storage_manifest"]
    digest = reference(ref, key, 256 * 1024)
    content = json.loads(read_object(feed, key, ref["size"], digest))
    files = content.pop("files")
    direct = "timetable" in pointer
    schema = "egi-transport-storage/2" if direct else "egi-transport-storage/1"
    if (content.pop("schema") != schema or content.pop("feed") != feed or "storage_manifest" in content
            or {**content, "storage_manifest": ref} != pointer or manifest_feed(pointer) != feed):
        raise ValueError("unverified_transport_edition")
    dependencies(files, prefix, feed, pointer, direct)
    network = files["network"]
    digest = pointer["timetable"]["network_sha256"] if direct else fingerprint(network["sha256"])
    key = prefix + "artifacts/networks/" + digest + ".json"
    if reference(network, key, LIMIT) != digest:
        raise ValueError("unverified_transport_network")
    path = Path(uri[7:]) / key
    if path.resolve(strict=True) != path or generation(path)[2] != network["size"]:
        raise ValueError("invalid_transport_object")
    return path, feed, key, digest
