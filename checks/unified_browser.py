"""Launch two real web processes in turn against one disposable catalogue."""

import argparse
from contextlib import contextmanager
import json
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

from checks.catalogue_samples import publish_sample
from checks.unified_demo import web_environment
from checks.unified_fixture import installation


@contextmanager
def server(environment, *, samples=False, tools=False):
    """Pass an already bound loopback socket only to the owned web process."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = "http://127.0.0.1:" + str(sock.getsockname()[1])
        command = [sys.executable, "-B", "-m", "uvicorn", "app.backend.main:app", "--fd", str(sock.fileno()),
                   "--no-access-log", "--no-proxy-headers", "--log-level", "warning"]
        if samples or tools:
            command[4] = ("checks.worksheet_fixture:tool_application" if tools
                          else "checks.worksheet_fixture:application")
            command.append("--factory")
        with subprocess.Popen(command, pass_fds=(sock.fileno(),), env=web_environment(environment)) as process:
            try:
                for _ in range(120):
                    if process.poll() is not None:
                        raise RuntimeError("Server exited during startup")
                    try:
                        with urlopen(url + "/health", timeout=1) as response:
                            if json.load(response)["status"] == "ok":
                                break
                    except (URLError, TimeoutError):
                        time.sleep(0.1)
                else:
                    raise RuntimeError("Server did not become ready")
                yield url
            finally:
                if process.poll() is None:
                    process.terminate()
                    process.wait(timeout=20)


def browser(site, phase, uid=None, **extra):
    """Pass synthetic credentials on a pipe, never in process arguments or captures."""
    with server(site.environment(), samples=phase in ("document", "reopen"),
                tools=phase == "repeat-upload") as url:
        data = dict(url=url, phase=phase, uid=uid, password=site.password, other=site.other, **extra)
        result = subprocess.run(["node", Path(__file__).with_suffix(".mjs")], check=True,
                                input=json.dumps(data), text=True, stdout=subprocess.PIPE, timeout=100)
        return json.loads(result.stdout)


def samples():
    """Exercise byte recognition, review and publication across separate application lifespans."""
    from checks.worksheet_fixture import originals
    with installation() as site:
        cid = site.example()
        uid, _ = originals(site)["Roma-demo.csv"]
        browser(site, "document", uid, cid=cid)
        print("Browser passed original matching, column mapping, human review and versioning.")
        browser(site, "reopen", uid, cid=cid)
        print("Browser passed restart, original matching, publication and mobile reading.")


def uploads():
    """Start with no acquisitions. Keep only the isolated DB and stores through service restarts."""
    from checks.originals_fixture import archive
    with installation() as site:
        cid = site.example()
        vault = archive(site)
        with vault.running():
            uid = browser(site, "upload", cid=cid)["uid"]
            browser(site, "document", uid, cid=cid)
        with vault.running():
            browser(site, "reopen", uid, cid=cid)
            browser(site, "lifecycle", uid, cid=cid)
        print("Browser passed new originals, restart, reuse, rename, bin, two releases and visibility.", cid, uid)


def repeat_upload(phase="repeat-upload"):
    """Exercise direct selection, a repeated upload and Cestino on disposable data."""
    from checks.originals_fixture import archive, upgrade_preparation_purge
    with installation() as site:
        upgrade_preparation_purge(site.fixture)
        extra = {}
        if phase == "reviewer":
            cid, _ = publish_sample(site.fixture.target, site.admin)
            site.curator(cid)
            with site.fixture.target.editor(site.admin, "catalogue_snapshot", "catalogue_rows", purpose="read") as (db, _):
                item = db.execute("""
                    SELECT * FROM api.catalogue_rows(api.catalogue_snapshot(%s,'public'), '{}', 1)
                """, (cid,)).fetchone()[0]
            extra = dict(cid=str(cid), listing=item["id"])
        with archive(site).running():
            browser(site, phase, **extra)
        print("Browser passed", phase, "on disposable CSV data.")


def prepared_report():
    """Reopen the privately accepted report across a process restart and check denial."""
    with installation() as site:
        cid = site.example()
        uid = browser(site, "prepare-report", cid=cid)["uid"]
        browser(site, "resume-report", uid, cid=cid)
        print("Browser passed independent report preparation, correction, decision, restart and denial.")
    with installation() as site:
        cid, _ = publish_sample(site.fixture.target, site.admin)
        site.curator(cid)
        uid = browser(site, "prepare-report", cid=str(cid), incoming=True)["uid"]
        browser(site, "resume-report", uid, cid=str(cid), incoming=True)
        print("Browser passed public submission, private sheet enforcement, acceptance and restart.")


def main():
    """Reopen the same UUID after terminating the entire first application."""
    with installation() as site:
        first = browser(site, "create")
        second = browser(site, "resume", first["uid"])
        if first["uid"] != second["uid"]:
            raise AssertionError("Wrong reopened preparation")
        print("Browser passed creation, save, server restart, reopening and denial.")
        cid, release = publish_sample(site.fixture.target, site.admin)
        browser(site, "published", cid=str(cid), release=release)
        print("Browser passed published choice, Map menu, Community card, CSV and private intake retry.")
    with installation() as site:
        browser(site, "review", cid=site.example())
        print("Browser passed the private queue, adoption, approval and public activation.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", action="store_true", help="Run the separate storage-backed browser rehearsal")
    parser.add_argument("--uploads", action="store_true", help="Submit new local original fixtures through the desk")
    parser.add_argument("--repeat-upload", action="store_true", help="Rehearse repeated upload and recovery on provider 021")
    parser.add_argument("--reports", action="store_true", help="Prepare and reopen a private report worksheet")
    parser.add_argument("--reviewer", action="store_true", help="Exercise the native reviewer on synthetic data")
    args = parser.parse_args()
    if args.reviewer:
        repeat_upload("reviewer")
    elif args.repeat_upload:
        repeat_upload()
    elif args.reports:
        prepared_report()
    elif args.uploads:
        uploads()
    elif args.samples:
        samples()
    else:
        main()
