"""Compare the reviewed SQL dictionary with the tickets and explicitly selected adapter."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

import psycopg

if __name__ == "__main__" and not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.backend.db.catalogue import (
    API_SIZE, BASELINE, EXECUTIONS, PROVIDER, Target, Unavailable, require_signatures,
)


PLAN = "487bdb618aa05b651d76ff75d4df5132767ae72a"
ADAPTER = Path.home() / ".local/share/egi/adapter-dd367beb"
SHARED = Target(ADAPTER / "services.conf", ADAPTER / "socket", 55438, "egi_adapter")


def pinned(repo, revision, path):
    """Read an immutable commit blob, independent of branch, index and replacement refs."""
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("Full commit ID required")
    git = ["git", "--no-optional-locks", "--no-replace-objects", "-C", str(repo)]
    try:
        actual = subprocess.check_output([*git, "rev-parse", "--verify", revision + "^{commit}"],
                                         text=True, stderr=subprocess.PIPE)
        if actual.strip() != revision:
            raise ValueError("Unexpected provider or plan commit")
        return subprocess.check_output([*git, "cat-file", "blob", f"{revision}:{path}"],
                                       text=True, stderr=subprocess.PIPE)
    except subprocess.CalledProcessError as error:
        raise ValueError("Approved provider or plan content unavailable") from error


def dictionary(provider, plan):
    """Check all ticket signatures, return types and grants against the provider dictionary."""
    raw = pinned(provider, PROVIDER, "docs/database/inventory/inventory.json")
    expected = {}
    for key, entry in json.loads(raw)["objects"].items():
        if key.startswith("routine:api."):
            name = key.split("(")[0].removeprefix("routine:api.")
            if name in expected:
                raise ValueError(f"Unexpected overload of api.{name}")
            roles = {group.removeprefix("egi_") for group, privilege, _ in entry["acl"]
                     if privilege == "EXECUTE" and group != "egi_core_owner"}
            expected[name] = entry["arguments"], entry["result"], roles
    if len(expected) != API_SIZE:
        raise ValueError("Unexpected provider API size")
    require_signatures((name, args, result) for name, (args, result, _) in expected.items())

    backlog = pinned(plan, PLAN, "docs/specs/app-tickets.md")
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
    arguments, result, roles = expected["adapter_baseline"]
    if (arguments or result != "TABLE(project text, terminal_change text, change_id text)"
            or not roles.issuperset(EXECUTIONS.keys())):
        raise ValueError("Check adapter attestation contract")
    for profile, allowed in EXECUTIONS.items():
        if allowed != {name for name, (_, _, roles) in expected.items() if profile in roles}:
            raise ValueError(f"Check executable routines for {profile}")
    print(f"Source only: {len(seen)} ticket signatures and six grant lists checked against {len(expected)} routines")
    return expected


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


def inspect_profile(profile, expected, target=SHARED):
    """Verify the exact registry first and compare public metadata on the same connection."""
    with target.transaction(profile, readonly=True) as db:
        rows = db.execute("""
            SELECT p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
                   has_function_privilege(p.oid, 'EXECUTE')
              FROM pg_catalog.pg_proc AS p
              JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
             WHERE n.nspname = 'api'
        """).fetchall()
        return compare(expected, profile, rows)


def main():
    """Report each real login separately and fail the run if any profile is unavailable."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", type=Path, required=True)
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--shared-read-only", action="store_true")
    args = parser.parse_args()
    expected = dictionary(args.provider, args.plan)
    if args.shared_read_only:
        failed = False
        for profile in EXECUTIONS:
            try:
                allowed = inspect_profile(profile, expected)
                print(f"{profile}: {BASELINE[1]} verified, {allowed} executable")
            except (Unavailable, ValueError, psycopg.Error) as error:
                reason = error.sqlstate if isinstance(error, psycopg.Error) else str(error)
                print(f"{profile}: disabled ({reason or 'metadata error'})")
                failed = True
        if failed:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
