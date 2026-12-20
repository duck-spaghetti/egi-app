"""Verify the exact local source snapshots selected for the SGF integration harness."""
import hashlib
import json
from pathlib import Path
import subprocess

APP = Path(__file__).resolve().parents[1]
MANIFEST = APP / ".checks/storage-flow.json"
ROOTS = {"database": APP.parent / "egi_database", "importer": APP.parent / "egi-importer", "app": APP}


def snapshot(root):
    """Fingerprint changed source files without reading ignored or private files."""
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args]).decode().splitlines()
    paths = set(git("diff", "--name-only", "HEAD")) | set(git("ls-files", "--others", "--exclude-standard"))
    paths.discard(".checks/storage-flow.json")
    allowed = {".py", ".sql", ".md", ".toml", ".js", ".json", ".plan"}
    files = {}
    for name in sorted(paths):
        path = root / name
        if path.suffix not in allowed or not path.is_file() or path.is_symlink():
            raise ValueError(f"Unrecognized changed file: {name}")
        files[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    return {"head": git("rev-parse", "HEAD")[0], "branch": git("branch", "--show-current")[0], "files": files}


def main():
    """Fail closed if any selected checkout differs from the reviewed snapshot."""
    expected = json.loads(MANIFEST.read_text())
    actual = {name: snapshot(root) for name, root in ROOTS.items()}
    if actual != expected:
        raise SystemExit("SGF source pins differ from the recorded snapshots")
    print("SGF source pins verified")


if __name__ == "__main__":
    main()
