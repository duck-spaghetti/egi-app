"""Immutable input and result values for the Geocoder interface and its adapters."""
from dataclasses import asdict, dataclass
from typing import Any
from .normalization import AddressNormalization


@dataclass(frozen=True)
class AddressInput:
    """An original address plus explicitly supplied territorial components."""

    line1: str = ''
    municipality: str = ''
    country: str = 'IT'
    original: str = ''
    evidence: tuple[str, ...] = ()
    municipality_inferred: bool = False


@dataclass(frozen=True)
class NormalizedAddress:
    """Display normalization and diagnoses, never a claim of canonical identity."""

    original: str
    line1: str
    municipality: str
    country: str
    street: str = ''
    civic: str = ''
    diagnoses: tuple[str, ...] = ()
    transformations: tuple[str, ...] = ()
    evidence: tuple[str, ...] = ()

    @property
    def complete(self) -> bool:
        """Whether an unambiguous Italian civic lookup is supported."""
        return bool(self.street and self.civic and self.municipality
                    and self.country == 'IT' and not self.diagnoses)


@dataclass(frozen=True)
class CoordinateReading:
    """A source coordinate reading with explicit validity and provenance."""

    status: str
    latitude: float | None = None
    longitude: float | None = None
    reason: str | None = None
    provenance: str = 'source'


@dataclass(frozen=True)
class Candidate:
    """An attributed point whose precision is separate from its confirmation."""

    id: str
    latitude: float
    longitude: float
    municipality: str = ''
    line1: str = ''
    country: str = 'IT'
    precision: str = 'unknown'
    origin: str = 'source'
    attribution: str = ''
    object_id: str | None = None
    retrieved_at: str | None = None
    response_digest: str | None = None
    native_score: Any = None


@dataclass(frozen=True)
class ProviderReply:
    """A bounded provider observation; technical failures never mean no match."""

    candidates: tuple[Candidate, ...] = ()
    code: str = 'succeeded'
    retry_after: int | None = None
    cache_state: str | None = None


@dataclass(frozen=True)
class ResolutionRequest:
    """One address at an input revision and optional existing source coordinates."""

    address: AddressInput | str | dict | NormalizedAddress | AddressNormalization
    coordinates: dict | None = None
    input_revision: str | None = None
    suggestion_id: str | None = None


@dataclass(frozen=True)
class Resolution:
    """A proposal with diagnoses and bounded observations, without editorial effects."""

    address: NormalizedAddress | AddressNormalization
    outcome: str
    assessment: str = 'insufficient'
    precision: str = 'unknown'
    candidates: tuple[Candidate, ...] = ()
    selected: str | None = None
    reasons: tuple[str, ...] = ()
    attempts: tuple[dict, ...] = ()
    input_revision: str | None = None
    schema_version: int = 1
    configuration_id: str = ''

    def to_dict(self) -> dict:
        """Serialize only the stable result values, not adapter internals."""
        value = asdict(self)
        from .normalization import AddressNormalization
        if isinstance(self.address, AddressNormalization) and self.selected:
            from dataclasses import replace
            from .suggestions import candidate_address
            candidate = next((c for c in self.candidates if c.id == self.selected), None)
            if candidate:
                reconciled = candidate_address(candidate)
                value['reconciled_address'] = replace(reconciled, original=self.address.original,
                    status='reconciled' if self.assessment == 'reliable_candidate' else reconciled.status).to_dict()
        return value
