"""Run a real installed development wheel outside the checkout against an owned database."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import sysconfig
from tempfile import TemporaryDirectory
from uuid import uuid4


def require(condition):
    """Stop without printing submitted secrets, cookies or response bodies."""
    if not condition:
        raise RuntimeError("Invalid installed App rehearsal")


def worker():
    """Use isolated Python imports and compare HTTP, metadata and mounted private routes."""
    from importlib.metadata import version
    from fastapi.testclient import TestClient
    from app.backend import main
    from app.backend.release import current_release
    from app.backend.api.community.desk import API
    from app.backend.api.community.unified import LIBRARY

    data = json.load(sys.stdin)
    identity = current_release()
    require(sys.flags.isolated and Path(main.__file__).is_relative_to(Path(sysconfig.get_path("purelib"))))
    require(identity.revision == data["sha"] and identity.channel == "development" and not identity.dirty)
    require(version("egi-app") == identity.python_version)
    origin = "http://127.0.0.1"
    with TestClient(main.app, base_url=origin, client=("127.0.0.1", 55003), follow_redirects=False) as client:
        require(client.get("/health").status_code == 200)
        entry = client.get("/community")
        require(entry.status_code == 303 and entry.headers["location"] == "/community/cataloghi")
        require(client.get(entry.headers["location"]).status_code == 200)
        for name in ("operator", "unified", "document-table", "column-mapping", "reconciliation", "editorial", "visitors"):
            require(client.get("/community/assets/" + name + ".mjs").status_code == 200)
        headers = {"Origin": origin}
        login = client.post("/moderazione/accedi", headers=headers, data={"login": "debug", "password": data["password"]})
        require(login.status_code == 303)
        shell = client.get(LIBRARY)
        proof = re.search('data-csrf="([0-9a-f]{64})"', shell.text)
        require(shell.status_code == 200 and proof)
        headers["X-EGI-CSRF"] = proof[1]
        created = client.post(API + "/create", headers=headers,
                              json={"title": "Installed example", "request_id": str(uuid4())})
        require(created.status_code == 200)
        uid = created.json()["id"]
        require(client.get(f"{LIBRARY}/{uid}/foglio").status_code == 200)
        sheet, = client.get(API, params={"uid": uid}).json()["preps"]
        require(sheet["rev"] == 0 and not sheet["rows"])
        url = "/api/cataloghi/" + data["cid"]
        for view in ("community", "map"):
            result = client.get(url, params={"view": view})
            require(result.status_code == 200 and result.json()["release_id"] == data["release"])
            require(len(result.json()["rows"]) == 1)
    print("Installed web application passed", identity.python_version, sys.version.split()[0])


def exercise(python):
    """Keep operator provisioning and the tested wheel in different processes."""
    from checks.catalogue_samples import publish_sample
    from checks.unified_fixture import installation
    root = Path(__file__).resolve().parents[1]
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    with installation() as site, TemporaryDirectory() as work:
        cid, release = publish_sample(site.fixture.target, site.admin)
        data = json.dumps(dict(password=site.password, cid=str(cid), release=str(release), sha=sha))
        subprocess.run([python, "-IB", str(Path(__file__).resolve()), "--worker"], cwd=work, check=True,
                       env={**os.environ, **site.environment()}, input=data, text=True, timeout=60)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--python", type=Path)
    mode.add_argument("--worker", action="store_true")
    args = parser.parse_args()
    if args.worker:
        worker()
    else:
        exercise(args.python.absolute())
