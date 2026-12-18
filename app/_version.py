"""Expose the runtime identity to setuptools' standalone dynamic-attribute loader."""
from pathlib import Path
import sys

# Setuptools may execute this file before adding the package root to sys.path.
_root = str(Path(__file__).resolve().parents[1])
sys.path.insert(0, _root)
try:
    from app.backend.release import current_release
    __version__ = current_release().python_version
finally:
    sys.path.pop(0)
