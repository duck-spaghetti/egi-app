"""Export or check the pip compatibility snapshot from a clean Poetry main install."""
import argparse
from importlib.metadata import distributions
from pathlib import Path
import re

SNAPSHOT = Path(__file__).resolve().parents[1] / "requirements.lock.txt"


def normalized(name):
    """Use one spelling for comparisons across platforms and installers."""
    return re.sub(r"[-_.]+", "-", name).lower()


def installed():
    """Exclude the installer and build tools from the application dependency set."""
    return {normalized(dist.name): dist.version for dist in distributions()
            if normalized(dist.name) not in {"pip", "setuptools", "wheel"}}


def main():
    """Require a clean main-only environment and detect drift before optional installs."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Regenerate after a reviewed lock change")
    args = parser.parse_args()
    packages = installed()
    if {"egi-app", "egi-importer", "egi-storage", "poetry"} & packages.keys():
        parser.error("Use a fresh Poetry main-only environment without the project or extras")
    if args.write:
        SNAPSHOT.write_text("".join(f"{name}=={packages[name]}\n" for name in sorted(packages)))
    else:
        expected = {}
        for line in SNAPSHOT.read_text().splitlines():
            name, version = line.split("==")
            expected[normalized(name)] = version
        if packages != expected:
            changed = sorted(name for name in expected.keys() | packages.keys()
                             if packages.get(name) != expected.get(name))
            parser.error("Runtime snapshot mismatch for " + ", ".join(changed))
    print(f"Verified {len(packages)} runtime versions")


if __name__ == "__main__":
    main()
