"""Compare the pinned catalogue dictionary, app tickets and optional read-only local API.

This is developer evidence for planning. It cannot certify the installed Sqitch
revision, resource grants, importer delivery or consumer behavior.
"""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess

import psycopg


PROVIDER = "dd367beb625dbb7e0dd73b5124916bce0a8ff6ce"
PLAN = "487bdb618aa05b651d76ff75d4df5132767ae72a"
PROFILES = ("session_broker", "app_editor", "ai_worker", "intake", "map_reader", "transport_reader")
ADAPTER = Path.home() / ".local/share/egi/adapter-dd367beb"
SOCKET = str(ADAPTER / "socket")
TARGET = (SOCKET, 55438, "egi_adapter")


def pinned(repo, branch, revision, path):
    """Read one immutable blob only when the supplied checkout is at the agreed pin."""
    git = ["git", "--no-optional-locks", "-C", str(repo)]
    if (subprocess.check_output([*git, "branch", "--show-current"], text=True).strip() != branch
            or subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip() != revision):
        raise ValueError(f"Recheck {branch} before using this baseline")
    return subprocess.check_output([*git, "show", f"{revision}:{path}"], text=True)


def dictionary(provider, plan):
    """Check all ticket signatures, return types and grants against the provider dictionary."""
    raw = pinned(provider, "ms/database-baseline", PROVIDER, "docs/database/inventory/inventory.json")
    expected = {}
    for key, entry in json.loads(raw)["objects"].items():
        if key.startswith("routine:api."):
            name = key.split("(")[0].removeprefix("routine:api.")
            roles = {group.removeprefix("egi_") for group, privilege, _ in entry["acl"]
                     if privilege == "EXECUTE" and group != "egi_core_owner"}
            expected[name] = entry["arguments"], entry["result"], roles
    if len(expected) != 150:
        raise ValueError("Unexpected provider API size")

    backlog = pinned(plan, "ms/database-inventory-spec", PLAN, "docs/specs/app-tickets.md")
    seen = set()
    for line in backlog.splitlines():
        if not line.startswith("| [APP-"):
            continue
        _, _, signature, groups, _, _ = line.split("|")
        name = signature.strip().split("(")[0].removeprefix("`api.")
        arguments, result, roles = expected[name]
        if (signature.strip() != f"`api.{name}({arguments})` → `{result}`"
                or set(re.findall(r"`(\w+)`", groups)) != roles or name in seen):
            raise ValueError(f"Check ticket contract for api.{name}")
        seen.add(name)
    if len(seen) != 124:
        raise ValueError("Unexpected ticket API size")
    print(f"Source only: {len(seen)} ticket signatures checked against {len(expected)} provider routines")
    return expected


def check_target(connection, profile):
    """Verify client endpoint and server identity before inspecting any API metadata."""
    info = connection.info
    login = f"dev_{profile}"
    if (info.host, info.port, info.dbname) != TARGET or info.user != login:
        raise ValueError("Unexpected libpq target")
    connection.read_only = True
    identity = connection.execute("""
        SELECT current_database(), session_user, current_user, current_setting('port'),
               inet_server_addr() IS NULL, current_setting('transaction_read_only')
    """).fetchone()
    if identity != (TARGET[2], login, login, str(TARGET[1]), True, "on"):
        raise ValueError("Unexpected server identity or access mode")


def compare(expected, profile, rows):
    """Fail on missing, extra or changed signatures and on unexpected grants or denials."""
    actual = {}
    for name, arguments, result, allowed in rows:
        if name in actual:
            raise ValueError("Unexpected API overload")
        actual[name] = arguments, result, allowed
    wanted = {name: (args, result, profile in roles) for name, (args, result, roles) in expected.items()}
    if actual != wanted:
        changed = sorted(name for name in set(actual) | set(wanted) if actual.get(name) != wanted.get(name))
        raise ValueError(f"API drift for {profile} ({len(changed)} routines)")
    return sum(allowed for _, _, allowed in actual.values())


def service(profile, environment):
    """Allow only the six named profiles and the operator-supplied service file."""
    overrides = {key for key in environment if key.startswith("PG")}
    if (profile not in PROFILES or overrides != {"PGSERVICEFILE"}
            or environment["PGSERVICEFILE"] != str(ADAPTER / "services.conf")):
        raise ValueError("Require an app profile and the designated PGSERVICEFILE alone")
    return f"service={profile}"


def inspect_profile(profile, expected):
    """Use one unprivileged service and read only public PostgreSQL metadata."""
    with psycopg.connect(service(profile, os.environ), connect_timeout=3) as connection:
        check_target(connection, profile)
        if not connection.execute("SELECT has_schema_privilege('api', 'USAGE')").fetchone()[0]:
            raise ValueError("Missing API schema access")
        rows = connection.execute("""
            SELECT p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
                   has_function_privilege(p.oid, 'EXECUTE')
              FROM pg_catalog.pg_proc AS p
              JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
             WHERE n.nspname = 'api'
        """).fetchall()
        allowed = compare(expected, profile, rows)
        print(f"{profile}: verified endpoint and {len(rows)} API entries, {allowed} executable")


def main():
    """Require explicit local opt-in and refuse ambient libpq overrides or alternate files."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", type=Path, required=True)
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--shared-read-only", action="store_true")
    args = parser.parse_args()
    expected = dictionary(args.provider, args.plan)
    if args.shared_read_only:
        for profile in PROFILES:
            try:
                inspect_profile(profile, expected)
            except ValueError as error:
                raise SystemExit(f"{profile}: {error}") from None
            except psycopg.Error as error:
                raise SystemExit(f"{profile}: {error.sqlstate or 'connection failed'}") from None
        print("Installed revision and resource access remain unverified.")


if __name__ == "__main__":
    main()
