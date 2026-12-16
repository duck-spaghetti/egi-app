"""Hide registry-first resolution, fallback and precision behind one interface."""
import asyncio
import time
import hashlib
import json
import secrets

from .models import AddressInput, Candidate, NormalizedAddress, Resolution, ResolutionRequest
from .normalization import AddressNormalization
from .comparison import ComparisonResult
from .policy import AutocompleteRequest
from .suggestions import AutocompleteResult


class Geocoder:
    """Resolve with injected authorized registry and configured provider adapters."""

    def __init__(self, registry, providers=(), *, mode='interactive', scope='interactive', deadline=20,
                 comparison=False, reexamine=False):
        """Bind trusted policy; neither requests nor source input can override it."""
        if mode not in ('interactive', 'batch', 'sync'):
            raise ValueError('Unsupported Geocoder mode')
        if reexamine and not comparison:
            raise ValueError('Explicit reexamination requires a comparison plan')
        self.registry, self.providers = registry, tuple(providers)
        self.mode, self.scope, self.deadline = mode, scope, deadline
        self.comparison = comparison
        self.reexamine = reexamine
        self._autocomplete_revision = 0
        self._suggestions = {}
        self._autocomplete_operation = None
        policy = {'rule': 'egi-geocoder/1', 'mode': mode, 'deadline': deadline,
                  'providers': [{'name': p.name, 'public': p.public,
                    **({'configuration_id': p.configuration_id} if hasattr(p, 'configuration_id') else {}),
                    'transport': {key: getattr(getattr(p, 'transport', None), key, None)
                                  for key in ('timeout', 'interval', 'positive_ttl', 'negative_ttl', 'limit',
                                              'daily_limit', 'session_limit')}}
                                for p in self.providers]}
        if comparison:
            policy['comparison'] = True
        if reexamine:
            policy['reexamine'] = True
        self.configuration_id = hashlib.sha256(json.dumps(policy, sort_keys=True).encode()).hexdigest()

    def normalize(self, address: AddressInput | str | dict | NormalizedAddress | AddressNormalization) -> NormalizedAddress | AddressNormalization:
        """Normalize text/fields locally, preserving the retained AddressInput view."""
        if isinstance(address, (NormalizedAddress, AddressNormalization)):
            return address
        if isinstance(address, (str, dict)):
            from .normalization import normalize_address
            return normalize_address(address)
        from .address import normalize
        return normalize(address)

    def read_coordinates(self, coordinates: dict | None):
        """Read explicitly formatted source coordinates without external lookup."""
        from .coordinates import read_coordinates
        return read_coordinates(coordinates)

    async def autocomplete(self, request: AutocompleteRequest) -> AutocompleteResult:
        """Return eligible suggestions; superseded requests cannot leave valid selections."""
        from .suggestions import AutocompleteResult, Suggestion, candidate_address
        self._autocomplete_revision += 1
        revision = self._autocomplete_revision
        self._suggestions.clear()
        previous = self._autocomplete_operation
        if previous and not previous.done():
            if not previous.cancelling():
                previous.cancel()
            try:
                await previous
            except asyncio.CancelledError:
                if asyncio.current_task().cancelling():
                    raise
        if revision != self._autocomplete_revision:
            return AutocompleteResult('cancelled', input_revision=request.input_revision, reasons=('superseded',))
        if self.mode != 'interactive':
            return AutocompleteResult('missing', input_revision=request.input_revision, reasons=('policy_disabled',))
        if len(''.join(c for c in request.text if c.isalnum())) < 3:
            return AutocompleteResult('missing', input_revision=request.input_revision, reasons=('query_too_short',))
        if not self.providers:
            return AutocompleteResult('disabled', input_revision=request.input_revision,
                                      reasons=('no_autocomplete_provider_enabled',))
        end, attempts = time.monotonic() + self.deadline, []
        for provider in self.providers:
            if 'autocomplete' not in getattr(provider, 'capabilities', ()):
                attempts.append({'provider': provider.name, 'code': 'unsupported_operation'})
                continue
            remaining = end - time.monotonic()
            if remaining <= 0:
                attempts.append({'provider': provider.name, 'code': 'deadline_exceeded'})
                break
            try:
                operation = asyncio.create_task(provider.autocomplete(request, end, self.scope))
                self._autocomplete_operation = operation
                reply = await asyncio.wait_for(operation, remaining)
            except asyncio.CancelledError:
                if revision != self._autocomplete_revision:
                    return AutocompleteResult('cancelled', input_revision=request.input_revision, reasons=('superseded',))
                raise
            except TimeoutError:
                attempts.append({'provider': provider.name, 'code': 'timeout'})
                continue
            finally:
                if self._autocomplete_operation is operation:
                    self._autocomplete_operation = None
            if revision != self._autocomplete_revision:
                return AutocompleteResult('cancelled', input_revision=request.input_revision, reasons=('superseded',))
            attempts.append({'provider': provider.name, 'code': reply.code, 'retry_after': reply.retry_after,
                             **({'cache': reply.cache_state} if reply.cache_state else {})})
            suggestions = []
            filtered_regions = 0
            for candidate in reply.candidates[:5]:
                if candidate.country != request.country.upper():
                    continue
                if request.city and ' '.join(candidate.municipality.split()).casefold() != ' '.join(request.city.split()).casefold():
                    continue
                if request.region:
                    from .territory import region_matches
                    if not region_matches(request.region, getattr(candidate, 'region', None)):
                        filtered_regions += 1
                        continue
                suggestion = Suggestion(secrets.token_urlsafe(18), candidate_address(candidate), candidate)
                suggestions.append(suggestion)
            if filtered_regions:
                attempts[-1]['region_rejected_or_unconfirmed'] = filtered_regions
            if request.prefer_city:
                preferred = request.prefer_city.casefold()
                suggestions.sort(key=lambda s: (s.address.city or '').casefold() != preferred)
            if suggestions:
                self._suggestions = {s.id: (s, time.monotonic()) for s in suggestions}
                return AutocompleteResult('found', tuple(suggestions), tuple(attempts), request.input_revision)
        codes = {a['code'] for a in attempts}
        outcome = 'deferred' if 'rate_limited' in codes or 'quota_exhausted' in codes else 'failed' if codes - {
            'succeeded', 'unsupported_operation', 'not_configured', 'offline_miss'} else 'missing'
        if revision != self._autocomplete_revision:
            return AutocompleteResult('cancelled', input_revision=request.input_revision, reasons=('superseded',))
        return AutocompleteResult(outcome, attempts=tuple(attempts), input_revision=request.input_revision)

    async def resolve(self, request: ResolutionRequest) -> Resolution | ComparisonResult:
        """Return a proposal, stopping at verified reuse or competing precise points."""
        if self.comparison:
            return await self._compare(request)
        return await self._resolve(request)

    async def _resolve(self, request: ResolutionRequest, *, reuse_baseline: bool = True) -> Resolution:
        """Evaluate providers under a trusted plan while retaining actual registry matching."""
        address = self.normalize(request.address)
        end = time.monotonic() + self.deadline
        if hasattr(self.registry, 'set_deadline'):
            self.registry.set_deadline(end)
        candidates, attempts, component_conflicts = [], [], {}

        def result(outcome, assessment='insufficient', selected=None, reasons=()):
            """Freeze this question's observations without changing caller state."""
            return Resolution(address, outcome, assessment, selected.precision if selected else 'unknown',
                              tuple(candidates), selected.id if selected else None,
                              tuple(reasons) + ((source.reason,) if source.reason else ()),
                              tuple(attempts), request.input_revision, configuration_id=self.configuration_id)

        source = self.read_coordinates(request.coordinates)
        if source.status == 'valid':
            candidates.append(Candidate('source', source.latitude, source.longitude,
                                        origin=source.provenance))
        try:
            found = await asyncio.wait_for(self.registry.lookup(address), max(0, end - time.monotonic())) if address.complete else {'status': 'missing', 'points': []}
        except TimeoutError:
            return result('failed', reasons=('deadline_exceeded',))
        except PermissionError:
            raise
        except OSError:
            return result('failed', reasons=('registry_unavailable',))
        if found['status'] != 'missing':
            points = [Candidate(f'registry:{i}', float(p['latitude']), float(p['longitude']),
                                address.municipality, address.line1, address.country, 'entrance', 'database')
                      for i, p in enumerate(found['points'])]
            candidates.extend(points)
            if reuse_baseline and found['status'] == 'ambiguous':
                return result('ambiguous', reasons=('competing_verified_points',))
            if reuse_baseline and source.status == 'valid' and (source.latitude, source.longitude) != (points[0].latitude, points[0].longitude):
                return result('ambiguous', reasons=('source_registry_conflict',))
            if reuse_baseline:
                return result('found', 'verified_registry', points[0], ('verified_civic',))
        if reuse_baseline and source.status == 'valid':
            return result('found', 'approximate', candidates[0], ('unverified_source_coordinates',))
        if request.suggestion_id:
            found = self._suggestions.get(request.suggestion_id)
            suggestion, created = found if found else (None, 0)
            def identity(value):
                """Bind a selected suggestion to all full address components."""
                return tuple(' '.join(str(v or '').split()).casefold() for v in
                    (value.line1, value.municipality, value.country,
                     getattr(value, 'province', None), getattr(value, 'zip', None),
                     getattr(value, 'metadata', {}).get('province_code')))
            if not suggestion or time.monotonic() - created > 300 or identity(suggestion.address) != identity(address):
                return result('missing', reasons=('invalid_or_expired_selection',))
            point = suggestion.point
            candidates.append(point)
            try:
                matching = await asyncio.wait_for(self.registry.match(address, [point]),
                    max(0, end - time.monotonic())) if address.complete and point.precision in ('building', 'entrance') else []
            except TimeoutError:
                return result('failed', reasons=('deadline_exceeded',))
            except OSError:
                return result('failed', reasons=('registry_unavailable',))
            return result('found', 'reliable_candidate' if matching else 'approximate', point,
                          ('selected_autocomplete',))
        if not address.line1:
            return result('missing', reasons=address.diagnoses)
        if not address.country or len(address.country) != 2:
            return result('missing', reasons=('missing_or_invalid_country',))
        for provider in self.providers:
            if self.mode != 'interactive' and provider.public:
                attempts.append({'provider': provider.name, 'code': 'policy_disabled'})
                continue
            remaining = end - time.monotonic()
            if remaining <= 0:
                attempts.append({'provider': provider.name, 'code': 'deadline_exceeded'})
                break
            try:
                reply = await asyncio.wait_for(provider.search(address, end, self.scope), remaining)
            except TimeoutError:
                from .models import ProviderReply
                reply = ProviderReply(code='timeout')
            attempts.append({'provider': provider.name, 'code': reply.code, 'retry_after': reply.retry_after,
                             **({'cache': reply.cache_state} if reply.cache_state else {})})
            candidates.extend(reply.candidates)
            for point in reply.candidates:
                supplied = getattr(point, 'address_fields', {})
                different = [key for key in ('zip', 'province')
                    if getattr(address, key, None) and supplied.get(key)
                    and ' '.join(getattr(address, key).split()).casefold() != ' '.join(supplied[key].split()).casefold()]
                if different:
                    component_conflicts[point.id] = different
            if any(p.id in component_conflicts for p in reply.candidates):
                attempts[-1]['component_conflicts'] = {p.id: component_conflicts[p.id]
                    for p in reply.candidates if p.id in component_conflicts}
            precise = [p for p in reply.candidates if p.precision in ('entrance', 'building')
                       and p.id not in component_conflicts]
            try:
                matched = await asyncio.wait_for(self.registry.match(address, precise),
                    max(0, end - time.monotonic())) if address.complete and precise else []
            except TimeoutError:
                return result('failed', reasons=('deadline_exceeded',))
            except PermissionError:
                raise
            except OSError:
                return result('failed', reasons=('registry_unavailable',))
            unique = {(p.latitude, p.longitude): p for p in matched}
            if len(unique) > 1:
                return result('ambiguous', reasons=('competing_civic_points',))
            if unique:
                return result('found', 'reliable_candidate', next(iter(unique.values())), ('full_civic_match',))
        def appropriate_suggestion(candidate):
            """Never select an approximate point on an unrelated street or town."""
            def fold(value):
                """Apply only the conservative case/whitespace display comparison."""
                return ' '.join(value.split()).casefold()
            if candidate.country != address.country or fold(candidate.municipality) != fold(address.municipality):
                return False
            parsed = self.normalize(AddressInput(candidate.line1, candidate.municipality, candidate.country))
            expected = address.street or address.line1
            actual = parsed.street or candidate.line1
            if candidate.precision == 'area':
                return not candidate.line1 or fold(expected) == fold(actual)
            return candidate.precision in ('street', 'building', 'civic_estimate') and fold(expected) == fold(actual)

        approximate = next((c for c in candidates if appropriate_suggestion(c)), None)
        if approximate:
            return result('found', 'approximate', approximate, (*address.diagnoses, 'precision_or_address_insufficient',
                *('provider_' + key + '_conflict' for key in component_conflicts.get(approximate.id, ()))))
        failures = [a for a in attempts if a['code'] not in ('succeeded', 'policy_disabled', 'offline_miss')]
        if failures:
            return result('deferred' if any(a['code'] == 'rate_limited' for a in failures) else 'failed',
                          reasons=tuple(a['code'] for a in failures))
        return result('missing', reasons=address.diagnoses or ('no_match',))

    async def _compare(self, request):
        """Run an owner-configured, deadline-bounded experiment without a public override."""
        from .comparison import ComparisonResult
        if request.suggestion_id:
            raise ValueError('Comparison requires an address-only question')
        end = time.monotonic() + self.deadline
        baseline = await Geocoder(self.registry, scope=self.scope, mode=self.mode,
            deadline=max(0, end-time.monotonic())).resolve(request)
        if baseline.outcome != 'missing' and not self.reexamine:
            return ComparisonResult(baseline, tuple({'provider': p.name,
                'code': 'baseline_' + baseline.outcome, 'attempted': False} for p in self.providers))
        values = []
        for provider in self.providers:
            remaining = end-time.monotonic()
            if remaining <= 0:
                values.append({'provider': provider.name, 'code': 'deadline_exceeded', 'attempted': False})
                continue
            start = time.monotonic()
            value = await Geocoder(self.registry, [provider], scope=self.scope,
                mode=self.mode, deadline=remaining)._resolve(request, reuse_baseline=not self.reexamine)
            values.append({'provider': provider.name, 'elapsed_ms': round((time.monotonic()-start)*1000, 3),
                           'result': value.to_dict()})
        return ComparisonResult(baseline, tuple(values))
