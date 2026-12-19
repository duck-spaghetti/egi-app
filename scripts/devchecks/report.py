"""Run bounded subprocess checks and report truthful prerequisite/failure outcomes."""
from dataclasses import asdict, dataclass
from pathlib import Path
import subprocess
import os
import re
from uuid import uuid4
import time
from datetime import datetime, timezone
from .inputs import capture, InputIdentityError


@dataclass
class Check:
    """One observed check, with bounded diagnostics and optional test outcomes."""

    name: str
    status: str
    reason: str = ""
    seconds: float = 0
    tests: list | None = None
    diagnostics: str | None = None
    truncated: bool = False


def public_excerpt(value, root=None, limit=4000):
    """Bound public output and remove credentials and host-specific paths."""
    value = re.sub(r'(?i)postgres(?:ql)?://[^\s]+', '<redacted-dsn>', value)
    value = re.sub(r'(?i)(authorization|cookie|password|token|secret|api[_-]?key)\s*[=:]\s*[^\s,;]+',
                   r'\1=<redacted>', value)
    if root:
        value = value.replace(str(Path(root).resolve()), '<checkout>')
    value = value.replace(str(Path.home()), '<home>')
    return value[-limit:], len(value) > limit


def retained_output(root, name, output):
    """Keep full diagnostics private under the current invocation's unique directory."""
    run_id = os.environ.get('EGI_CHECK_RUN_ID', '')
    if not re.fullmatch('[a-f0-9]{32}', run_id):
        return None
    folder = Path(root) / '.local/checks/runs' / run_id / 'logs'
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = folder / (uuid4().hex + '.log')
    with path.open('x') as stream:
        path.chmod(0o600)
        stream.write(output)
    return str(path.relative_to(root))


def run(name, command, root, *, timeout=300, environment=None):
    """Execute an argument vector without a shell; missing tools are blocked."""
    started = time.monotonic()
    try:
        result = subprocess.run([str(x) for x in command], cwd=root, env=environment,
                                text=True, capture_output=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as error:
        return Check(name, "blocked", type(error).__name__, round(time.monotonic()-started, 3))
    output = result.stdout + result.stderr
    artifact = retained_output(root, name, output) if output else None
    excerpt, truncated = public_excerpt(output, root)
    return Check(name, "passed" if result.returncode == 0 else "failed",
                 excerpt if result.returncode else "",
                 round(time.monotonic()-started, 3), diagnostics=artifact,
                 truncated=truncated if result.returncode else False)



def utc_now():
    """Return a timezone-aware execution timestamp."""
    return datetime.now(timezone.utc).isoformat()


def new_run():
    """Allocate a unique identity before any check starts."""
    return {"id": uuid4().hex, "started_at": utc_now()}


def report(repository, profile, root, checks, *, invocation=None):
    """Aggregate checks without converting missing required evidence to success."""
    invocation = invocation or new_run()
    initial = None
    try:
        initial = capture(root, profile)
    except (InputIdentityError, OSError) as error:
        checks = [Check("effective-inputs", "blocked", str(error))]
    else:
        checks = list(checks)
        if initial is None:
            checks.append(Check("effective-inputs", "blocked", "Git input identity unavailable"))
        try:
            final = capture(root, profile)
            if final is None or initial != final:
                checks.append(Check("effective-inputs", "blocked", "Inputs changed during checks; rerun affected checks"))
        except (InputIdentityError, OSError) as error:
            checks.append(Check("effective-inputs", "blocked", str(error)))
    for item in checks:
        item.reason, shortened = public_excerpt(item.reason, root)
        item.truncated = item.truncated or shortened
    states = {item.status for item in checks}
    status = "failed" if "failed" in states else "blocked" if "blocked" in states else "passed"
    revision = run("source", ["git", "rev-parse", "HEAD"], root)
    source = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, text=True,
                            capture_output=True, check=False).stdout.strip() if revision.status == "passed" else None
    return {"schema_version": 1, "repository": repository, "profile": profile,
            "source": source, "effective_inputs": initial, "status": status,
            "run": {**invocation, "ended_at": utc_now(), "profile": profile,
                    "artifact_directory": ".local/checks/runs/" + invocation["id"]},
            "case_counts": case_counts(checks),
            "case_counts_complete": all(check.tests is not None for check in checks),
            "counts": {key: sum(item.status == key for item in checks)
                       for key in ("passed", "failed", "blocked", "skipped")},
            "seconds": round(sum(item.seconds for item in checks), 3),
            "checks": [asdict(item) for item in checks]}


def exit_code(result):
    """Map observed aggregate state to the common CLI exit contract."""
    return {"passed": 0, "failed": 1, "blocked": 2}[result["status"]]


def case_counts(checks):
    """Count explicitly observed test cases, leaving unknown counts unknown."""
    cases = [case for check in checks if check.tests is not None for case in check.tests]
    if not any(check.tests is not None for check in checks):
        return None
    return {state: sum(case.get("status") == state for case in cases)
            for state in ("passed", "failed", "skipped", "blocked")}
