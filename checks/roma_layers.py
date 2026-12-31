"""Exercise authorized local Roma cartography with a synthetic, private SQL installation."""

from datetime import datetime
import hashlib
import os
from pathlib import Path
from zoneinfo import ZoneInfo

from checks.catalogue_handoff import COMBINED, Partner
from checks.catalogue_samples import publish_sample
from checks.unified_fixture import installation


ROOTS = ("EGI_MAP3D_ROOT", "EGI_CYCLEWAYS_ROOT", "EGI_OSM_RAIL_ROOT")


def enable(site):
    """Populate only synthetic SQL schedules and select read-only local reference layers."""
    site.fixture.check_database()
    settings = {key: str(Path(os.environ[key]).resolve(strict=True)) for key in ROOTS}
    settings.update(EGI_LOCAL_LAYERS="1", EGI_MAP_REQUIRE_COMPLETE="1", EGI_MAP3D_SOURCE="local")
    partner = Partner(site.fixture, COMBINED)
    partner.run("addresses")
    day = datetime.now(ZoneInfo("Europe/Rome")).date().isoformat()
    for feed in ("roma_mobilita", "trenitalia"):
        partner.run("convert", feed, day, "active.json", "cutover-demo")
    site.layer_settings = settings
    return partner


def ranges(site):
    """Read each real file locally and compare three HTTP ranges against its exact manifest."""
    with site.client("public") as client:
        addresses = client.app.state.resources.address_catalog
        options = addresses.suggest("Ostiense")
        if not options["suggestions"]:
            raise AssertionError("Synthetic street unavailable")
        point = addresses.map_point("1", options["snapshot_id"], "12/a")
        if point["access_id"] != "1":
            raise AssertionError("Wrong lookup for a civic suffix")
        layer = client.app.state.resources.map3d
        manifest = layer.active()
        version = manifest["version"]
        items = {name: data for name, data in manifest["files"].items() if name.endswith(".pmtiles")}
        if len(items) != 7:
            raise AssertionError("Expected the seven reviewed Roma PMTiles")
        for name, info in items.items():
            size = info["bytes"]
            with layer.file(version, name).open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != info["sha256"]:
                    raise AssertionError("Invalid local PMTiles checksum")
                for start in (0, size // 2, size - 127):
                    stream.seek(start)
                    end = start + 126
                    result = client.get(f"/map3d/{version}/{name}", headers={"Range": f"bytes={start}-{end}",
                                                                          "Accept-Encoding": "identity"})
                    if (result.status_code != 206 or result.content != stream.read(127)
                            or result.headers.get("content-range") != f"bytes {start}-{end}/{size}"):
                        raise AssertionError("Incorrect local PMTiles range")
        if layer.active() != manifest:
            raise AssertionError("The reviewed layer rotated during the run")
        print("Local map", version, "7 file digests and 21 byte ranges verified.", flush=True)


def main():
    """Probe the real App twice and then use the visible controls on the published map."""
    from checks.unified_browser import browser
    with installation() as site:
        enable(site)
        cid, release = publish_sample(site.fixture.target, site.admin)
        ranges(site)
        browser(site, "layers", cid=str(cid), release=release)
        print("Browser passed the local 2D and 3D controls and Community handoff.")


if __name__ == "__main__":
    main()
