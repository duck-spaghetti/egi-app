"""Join intentional catalogue searches to durable, authorized geographical evidence.

CatalogueGeocoder accepts B's already verified transaction and registry factories.
It holds no transaction across provider waits, claims each search once, retains
actual registry proof, and delegates every choice/version conflict to the DB.
"""
import asyncio
from collections.abc import Mapping
from dataclasses import asdict
import json
from uuid import UUID, uuid4, uuid5

import psycopg
from psycopg.types.json import Jsonb

from .geocoder import Geocoder
from .models import ResolutionRequest


def _candidate(candidate, provider):
    """Freeze common candidate facts without copying an integral provider response."""
    catalogue = getattr(candidate, 'catalogue_evidence', None)
    precision = {'building': 'civic_estimate', 'area': 'centroid'}.get(candidate.precision, candidate.precision)
    source = {key: getattr(candidate, key) for key in ('origin', 'attribution', 'object_id',
              'retrieved_at', 'response_digest', 'country', 'municipality', 'line1')}
    if catalogue:
        source['catalogue'] = catalogue
    return dict(id=candidate.id, latitude=candidate.latitude, longitude=candidate.longitude,
                precision=precision, method=provider + (':' + catalogue['point_kind'] if catalogue else ''),
                label=', '.join(filter(None, (candidate.line1, candidate.municipality))), source_ref=source)


class CatalogueGeocoder:
    """Expose search, history and explicit decisions for one verified operator/session."""

    def __init__(self, transactions, registry_factory, providers=(), *, scope, deadline=20):
        """Bind trusted B factories, configured adapters and the server's quota scope."""
        self.transactions, self.registry_factory = transactions, registry_factory
        configured = tuple(providers)
        self.providers = {provider.name: provider for provider in configured}
        if (len(self.providers) != len(configured) or 'civic_registry' in self.providers or not scope
                or any(not isinstance(name, str) or not name.strip() or len(name)>100 for name in self.providers)):
            raise ValueError('invalid configured geographic providers or session scope')
        self.scope, self.deadline = scope, deadline

    def _value(self, db, sql, parameters):
        """Read one fixed operation result independently of the connection row factory."""
        row = db.execute(sql, parameters).fetchone()
        return row['value'] if isinstance(row, Mapping) else row[0]

    def _query(self, sql, parameters):
        """Commit one operation in B's freshly verified transaction boundary."""
        with self.transactions() as db:
            return self._value(db, sql, parameters)

    def item(self, context):
        """Read the exact authorized item and its current factual geography."""
        with self.transactions() as db:
            value = self._value(db, 'SELECT editorial.read_item_geography(%s,%s) AS value',
                                (context['preparation_id'], context['item_id']))
            resolved = value['context']
            private = resolved.get('target_kind') == 'derived'
            if not private and resolved['canonical_revision_id'] != resolved['canonical_work_revision_id']:
                raise ValueError('catalogue and canonical heads disagree')
            owned = self._value(db, 'SELECT editorial.read_preparation_item(%s,%s,%s) AS value',
                (context['preparation_id'], context['item_id'], resolved['item_version_id']))
            edits, original = owned.get('draft', {}).get('edits', {}), owned['original']
            address = (resolved.get('geographical_body') or {}).get('address') if private else None
            if address is None:
                address = edits.get('address', original.get('place', {}).get('address', ''))
            published = None
            addresses = []
            if not private:
                addresses = self._value(db, "SELECT coalesce(jsonb_agg(jsonb_build_object('address_id',component_id,"
                    "'formatted',formatted,'line1',line1,'municipality',locality,'country',country_code) ORDER BY component_id),'[]') AS value "
                    'FROM data.addresses WHERE revision_id=%s', (resolved['location_work_revision_id'],))
                published = self._value(db, "SELECT (SELECT jsonb_build_object('location_id',l.entity_id,"
                    "'location_revision_id',l.revision_id,'latitude',l.latitude,'longitude',l.longitude) "
                    'FROM data.service_places p JOIN governance.published_heads h ON h.entity_id=p.location_id '
                    'JOIN data.location_revisions l ON l.revision_id=h.revision_id WHERE p.revision_id=%s) AS value',
                    (resolved['canonical_public_revision_id'],))
            return {**value, 'details': dict(name=edits.get('name', original.get('name', '')),
                address=address, addresses=addresses, public_point=published)}

    def _subject(self, context):
        """Resolve the requested frozen item version so a retry survives its own new head."""
        with self.transactions() as db:
            owned = self._value(db, 'SELECT editorial.read_preparation_item(%s,%s,%s) AS value',
                (context['preparation_id'], context['item_id'], context['item_version_id']))
            if owned['canonical_revision_id'] is None:
                return None, None
            location = self._value(db, 'SELECT (SELECT location_id FROM data.service_places WHERE revision_id=%s) AS value',
                                   (owned['canonical_revision_id'],))
            return owned['canonical_service_id'], location

    def history(self, context, offset=0, limit=50):
        """Read bounded summaries without copying complete observations into the list."""
        return self._query('SELECT editorial.list_geographic_reviews(%s,%s,%s,%s) AS value',
                           (context['preparation_id'], context['item_id'], offset, limit))

    def plans(self, context):
        """Describe configured capabilities/limits after read authorization, without lookup."""
        from .anncsu import Anncsu
        from .providers import RetainedProvider
        self.item(context)
        values = []
        for provider in self.providers.values():
            adapter = getattr(provider, 'adapter', provider)
            transport = getattr(provider, 'transport', None)
            source = 'catalogue' if isinstance(adapter, Anncsu) else 'retained' if isinstance(adapter, RetainedProvider) else 'provider'
            values.append(dict(name=provider.name, configured=getattr(provider, 'configured', True),
                operations=sorted(getattr(provider, 'capabilities', ('resolve',))), source=source,
                limits=dict(session=getattr(transport, 'session_limit', None),
                            provider_day=getattr(transport, 'daily_limit', None),
                            interval_seconds=getattr(transport, 'interval', None))))
        return dict(providers=values, deadline_seconds=self.deadline, automatic_spending=False)

    def review(self, context, review_id, offset=0, limit=50):
        """Reject a review from a different displayed context even if independently readable."""
        value = self._query('SELECT editorial.read_geographic_review(%s,%s,%s) AS value',
                            (review_id, offset, limit))
        if any(UUID(str(context[key])) != UUID(value['review'][key]) for key in ('preparation_id', 'item_id')):
            raise ValueError('geographic review context mismatch')
        return value

    def decide(self, context, review_id, expected_heads, impact, decision, request_key):
        """Apply only an explicit DB-validated choice, with no search or publication side effect."""
        self.review(context, review_id)
        return self._query('SELECT editorial.decide_geographic_review(%s,%s,%s,%s,%s) AS value',
            (review_id, Jsonb(expected_heads), Jsonb(impact), Jsonb(decision), request_key))

    def _record(self, review_id, provider, stage, outcome, candidates=(), diagnostic=None, cache=None):
        """Retain structured observations under a stable receipt for this stage."""
        observation = dict(request_key=str(uuid5(UUID(review_id), provider + ':' + stage)), provider=provider,
            stage=stage, outcome=outcome, candidates=list(candidates), diagnostic=diagnostic or {}, cache=cache)
        return self._query('SELECT editorial.record_geographic_observation(%s,0,%s) AS value',
                           (review_id, Jsonb(observation)))

    def _claim(self, review_id, names):
        """Claim all intentional provider attempts atomically before any external wait."""
        try:
            with self.transactions() as db:
                for name in names:
                    observation = dict(request_key=str(uuid4()), provider=name, stage='attempt',
                                       outcome='started', candidates=[])
                    self._value(db, 'SELECT editorial.record_geographic_observation(%s,0,%s) AS value',
                                (review_id, Jsonb(observation)))
            return True
        except psycopg.Error as error:
            if error.sqlstate == '23505' or error.diag.message_primary == 'geographic_review_closed':
                return False
            raise

    async def search(self, context, expected_heads, address, provider_names, request_key):
        """Run one intentional plan; retries observe progress and never restart an attempt."""
        names = tuple(provider_names)
        if len(set(names)) != len(names) or len(names) > 10 or any(name not in self.providers for name in names):
            raise ValueError('unconfigured or duplicate geographic provider')
        selected = [self.providers[name] for name in names]
        normalized = Geocoder(None).normalize(address)
        literal = normalized.original if isinstance(normalized.original, str) else json.dumps(normalized.original, ensure_ascii=False, sort_keys=True)
        question = dict(literal=literal, normalized=asdict(normalized), country=normalized.country,
                        municipality=normalized.municipality)
        snapshot = await asyncio.to_thread(self.item, context)
        resolved = snapshot['context']
        private = resolved.get('target_kind') == 'derived'
        captured_heads = {'item_version_id': resolved['item_version_id']} if private else {
            'service_work': resolved['canonical_work_revision_id'], 'service_public': resolved['canonical_public_revision_id'],
            'location_work': resolved['location_work_revision_id'], 'location_public': resolved['location_public_revision_id']}
        reexamine = context['mode'] in ('reexamine', 'compare')
        policy = Geocoder(None, selected, comparison=True, reexamine=reexamine,
                          scope=self.scope, deadline=self.deadline)
        plan = dict(providers=['civic_registry', *names], policy_version=policy.configuration_id)
        service_id, location_id = await asyncio.to_thread(self._subject, context)
        started = await asyncio.to_thread(self._query,
            'SELECT editorial.start_geographic_review(%s,%s,%s,%s,%s,%s,%s) AS value',
            (Jsonb(context), service_id, location_id, Jsonb(expected_heads), Jsonb(question), Jsonb(plan), request_key))
        review_id = started['review_id']
        view = await asyncio.to_thread(self.review, context, review_id)
        if (view.get('decision') or view['observations'] or view['current_heads'] != started['expected_heads']
                or captured_heads != started['expected_heads']):
            return view
        if not await asyncio.to_thread(self._claim, review_id, plan['providers']):
            return await asyncio.to_thread(self.review, context, review_id)
        registry = _ObservedRegistry(self, review_id, self.registry_factory(resolved))
        providers = [_ObservedProvider(self, review_id, provider) for provider in selected]
        module = Geocoder(registry, providers, comparison=True, reexamine=reexamine,
                          scope=self.scope, deadline=self.deadline)
        geography = snapshot['geography']
        coordinates = {key: geography[key] for key in ('latitude', 'longitude')} if geography.get('latitude') is not None else None
        result = None
        try:
            result = await module.resolve(ResolutionRequest(normalized, coordinates, resolved['item_version_id']))
        finally:
            # Unvisited providers are explicit observations too. An interrupted or
            # completed attempt is never replaced with an invented no-match result.
            for observer in (registry, *providers):
                if not observer.finished:
                    code = next((value.get('code') for value in getattr(result, 'results', ())
                                 if value['provider'] == getattr(observer, 'name', None)), None)
                    await asyncio.shield(observer.unvisited(code or 'address_incomplete_or_search_interrupted'))
        view = await asyncio.to_thread(self.review, context, review_id)
        return {**view, 'proposal': result.to_dict()}


class _ObservedRegistry:
    """Retain the actual first registry snapshot while preserving real civic matching."""

    def __init__(self, owner, review_id, registry):
        """Bind one question's short-lived authorized registry and journal."""
        self.owner, self.review_id, self.registry = owner, review_id, registry
        self.finished, self.snapshot = False, None

    def set_deadline(self, deadline):
        """Forward the actual cancellation/query deadline to the real registry."""
        if hasattr(self.registry, 'set_deadline'):
            self.registry.set_deadline(deadline)

    async def lookup(self, address):
        """Keep the verified references seen by this question, never a fake empty registry."""
        if self.snapshot is not None:
            return self.snapshot
        try:
            value = await self.registry.lookup(address)
        except asyncio.CancelledError:
            await asyncio.shield(asyncio.to_thread(self.owner._record, self.review_id, 'civic_registry',
                'interrupted', 'interrupted', (), dict(code='cancelled_or_deadline')))
            self.finished = True
            raise
        except Exception:
            await asyncio.to_thread(self.owner._record, self.review_id, 'civic_registry',
                                   'complete', 'failed', (), dict(code='registry_error'))
            self.finished = True
            raise
        proofs = value.get('evidence', ())
        if any(not any(proof.get('verification_id') and proof.get('address_id') and proof.get('location_revision_id')
                       and proof['latitude'] == point['latitude'] and proof['longitude'] == point['longitude']
                       for proof in proofs) for point in value['points']):
            await asyncio.to_thread(self.owner._record, self.review_id, 'civic_registry', 'complete',
                                   'failed', (), dict(code='civic_verification_evidence_missing'))
            self.finished = True
            raise OSError('Registry verification evidence unavailable')
        candidates = [dict(id='registry:' + str(index), latitude=point['latitude'], longitude=point['longitude'],
            precision='entrance', method='verified_civic_register', label=address.line1,
            source_ref=dict(verifications=[proof for proof in proofs
                if proof['latitude'] == point['latitude'] and proof['longitude'] == point['longitude']]))
            for index, point in enumerate(value['points'])]
        await asyncio.to_thread(self.owner._record, self.review_id, 'civic_registry', 'complete',
            'succeeded' if candidates else 'no_match', candidates, dict(status=value['status']))
        self.snapshot, self.finished = value, True
        return value

    async def match(self, address, candidates):
        """Use the real authorized database civic-key rule without manufacturing acceptance."""
        return await self.registry.match(address, candidates)

    async def unvisited(self, code):
        """Record why the plan did not complete a registry read."""
        await asyncio.to_thread(self.owner._record, self.review_id, 'civic_registry', 'complete',
                               'not_executed', (), dict(code=code))
        self.finished = True


class _ObservedProvider:
    """Retain one configured adapter's result and distinguish interruption from absence."""

    def __init__(self, owner, review_id, provider):
        """Preserve the adapter's configured policy and expose only its actual name."""
        self.owner, self.review_id, self.provider = owner, review_id, provider
        self.name, self.public = provider.name, provider.public
        self.transport = getattr(provider, 'transport', None)
        if hasattr(provider, 'configuration_id'):
            self.configuration_id = provider.configuration_id
        self.finished, self.called = False, False

    async def search(self, address, deadline, scope):
        """Save technical/provider outcomes without adopting or verifying any point."""
        self.called = True
        try:
            reply = await self.provider.search(address, deadline, scope)
        except asyncio.CancelledError:
            await asyncio.shield(asyncio.to_thread(self.owner._record, self.review_id, self.name,
                'interrupted', 'interrupted', (), dict(code='cancelled_or_deadline')))
            self.finished = True
            raise
        except Exception:
            await asyncio.to_thread(self.owner._record, self.review_id, self.name,
                                   'complete', 'failed', (), dict(code='provider_error'))
            self.finished = True
            raise
        candidates = [_candidate(candidate, self.name) for candidate in reply.candidates]
        outcome = ('succeeded' if candidates else 'no_match') if reply.code == 'succeeded' else (
            'not_executed' if reply.code in ('not_configured', 'policy_disabled', 'offline_miss',
                'unsupported_operation', 'unsupported_territory', 'rate_limited', 'quota_exhausted') else 'failed')
        await asyncio.to_thread(self.owner._record, self.review_id, self.name, 'complete', outcome, candidates,
                               dict(code=reply.code, retry_after=reply.retry_after), reply.cache_state)
        self.finished = True
        return reply

    async def unvisited(self, code):
        """Make a stopped plan's denominator explicit without starting an unused provider."""
        await asyncio.to_thread(self.owner._record, self.review_id, self.name, 'complete',
                               'not_executed', (), dict(code=code))
        self.finished = True
