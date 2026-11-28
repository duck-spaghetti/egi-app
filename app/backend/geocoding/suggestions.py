"""Expose common autocomplete results while retaining source geometry precision."""
from dataclasses import asdict, dataclass, field, replace
from .models import Candidate
from .normalization import AddressNormalization, normalize_address


@dataclass(frozen=True)
class StructuredCandidate(Candidate):
    """Retain provider-specific components in the common attributed address schema."""

    address_fields: dict = field(default_factory=dict)
    region: str | None = None


@dataclass(frozen=True)
class Suggestion:
    """A selectable address with an opaque, scoped selection identity."""

    id: str
    address: AddressNormalization
    point: Candidate


@dataclass(frozen=True)
class AutocompleteResult:
    """Bounded suggestions and attempts tied to the caller's current input revision."""

    outcome: str
    suggestions: tuple[Suggestion, ...] = ()
    attempts: tuple[dict, ...] = ()
    input_revision: str | None = None
    reasons: tuple[str, ...] = ()

    def to_dict(self):
        """Serialize values without selection storage or provider credentials."""
        return asdict(self)


def candidate_address(candidate):
    """Adapt returned address fields without inventing absent provider facts."""
    fields = {'line1': candidate.line1, 'city': candidate.municipality,
              'country': candidate.country, **getattr(candidate, 'address_fields', {})}
    result = normalize_address(fields)
    return replace(result, provenance={k: candidate.origin + ':returned_component' for k in result.provenance})
