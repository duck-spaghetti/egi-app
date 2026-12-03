"""Retain side-by-side experiment outcomes without turning agreement into verification."""
from dataclasses import dataclass
from .models import Resolution


@dataclass(frozen=True)
class ComparisonResult:
    """A registry/source baseline followed by each independently evaluated adapter."""

    baseline: Resolution
    results: tuple[dict, ...]
    outcome: str = 'compared'

    def to_dict(self):
        """Expose complete per-provider observations and bounded experiment timings."""
        return {'outcome': self.outcome, 'baseline': self.baseline.to_dict(), 'results': list(self.results)}
