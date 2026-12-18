"""Join intentional catalogue searches to durable, authorized geographical evidence.

CatalogueGeocoder accepts B's already verified transaction and registry factories.
It holds no transaction across provider waits, claims each search once, retains
actual registry proof, and delegates every choice/version conflict to the DB.
"""
import asyncio
from collections.abc import Mapping
from dataclasses import asdict
import json
import hashlib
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

    def __init__(self, transactions, registry_factory=None, providers=(), *, scope, deadline=20, suggestions=None):
        """Bind trusted B factories, configured adapters and the server's quota scope."""
        from .registry import TransactionRegistry
        self.transactions = transactions
        self.registry_factory = registry_factory or (lambda resolved: TransactionRegistry(
            transactions,resolved['preparation_id'],resolved['item_id']))
        configured = tuple(providers)
        self.providers = {provider.name: provider for provider in configured}
        if (len(self.providers) != len(configured) or 'civic_registry' in self.providers or not scope
                or any(not isinstance(name, str) or not name.strip() or len(name)>100 for name in self.providers)):
            raise ValueError('invalid configured geographic providers or session scope')
        self.scope, self.deadline = scope, deadline
        self.suggestions = suggestions

    def _suggestion_providers(self,names):
        """Always put configured local ANNCSU before the explicitly selected providers."""
        from .anncsu import Anncsu
        if not isinstance(names,(list,tuple)) or len(names)>10 or any(not isinstance(name,str) or name not in self.providers for name in names) or len(set(names))!=len(names):
            raise ValueError('invalid autocomplete provider plan')
        local = [provider for provider in self.providers.values() if isinstance(getattr(provider,'adapter',provider),Anncsu)]
        return local+[self.providers[name] for name in names if self.providers[name] not in local]

    async def autocomplete(self,context,text,city,country,names,input_id,revision,external):
        """Authorize before/after typeahead; a suggestion never changes a geographic point."""
        from .policy import AutocompleteRequest
        request = AutocompleteRequest(text,city,country,input_revision=str(revision))
        providers = self._suggestion_providers(names)
        before = await asyncio.to_thread(self.item,context)
        self._validate_autocomplete(before,context)
        if self.suggestions is None:
            return dict(outcome='disabled',revision=revision,suggestions=[],attempts=[])
        result = await self.suggestions.suggest(self.scope,context,input_id,revision,request,providers,
                                               external=external,deadline=self.deadline,target=self._selection_target(context))
        after = await asyncio.to_thread(self.item,context)
        if before['context']!=after['context']:
            raise psycopg.errors.SerializationFailure('geographic input changed')
        return result

    def _selection_target(self,context):
        """Keep the historical item-only selection namespace when no site is owned."""
        return None

    def _validate_autocomplete(self,snapshot,context):
        """Reject typing work whose displayed item changed or still requires selection."""
        if str(snapshot['context']['item_version_id'])!=str(context['item_version_id']) or snapshot['details']['selection_required']:
            raise psycopg.errors.SerializationFailure('geographic input changed')

    def _captured_heads(self,snapshot):
        """Capture the historical univocal site's canonical or private fences."""
        resolved=snapshot['context']
        return {'item_version_id':resolved['item_version_id']} if resolved.get('target_kind')=='derived' else {
            'service_work':resolved['canonical_work_revision_id'],'service_public':resolved['canonical_public_revision_id'],
            'location_work':resolved['location_work_revision_id'],'location_public':resolved['location_public_revision_id']}

    def _start_review(self,db,context,subject,expected_heads,question,plan,request_key):
        """Delegate the historical research act to its reviewed database contract."""
        return self._value(db,'SELECT editorial.start_geographic_review(%s,%s,%s,%s,%s,%s,%s) AS value',
            (Jsonb(context),*subject,Jsonb(expected_heads),Jsonb(question),Jsonb(plan),request_key))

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
            descriptor = self._value(db,'SELECT editorial.preparation_descriptor(%s) AS value',
                                     (context['preparation_id'],))
            edits, original = owned.get('draft', {}).get('edits', {}), owned['original']
            address = (resolved.get('geographical_body') or {}).get('address') if private else None
            if address is None:
                original_place = original.get('place') or {}
                address = edits.get('address', original_place.get('address', '') if isinstance(original_place,dict) else '')
            details = self._value(db,'SELECT editorial.read_geographic_item_details(%s,%s,%s) AS value',
                (context['preparation_id'],context['item_id'],resolved['item_version_id']))
            selection_required = details['selection_required']
            if selection_required:
                value = {**value,'context':{**resolved,'location_id':None,'location_work_revision_id':None,
                    'location_public_revision_id':None},'geography':dict(state='to_verify',valid=False,
                    latitude=None,longitude=None,selection_required=True)}
            published = details['public_points'][0] if len(details['public_points'])==1 else None
            editable = bool(descriptor['capabilities']['edit']['available'] and owned.get('item_state','active')=='active')
            return {**value, 'editing':dict(available=editable,reason=None if editable else 'read_only_item'),
                'details': dict(name=edits.get('name', original.get('name', '')),
                address=address, addresses=details['addresses'], public_point=published,
                public_points=details['public_points'],places=details['places'],source_places=details['source_places'],
                selection_required=selection_required)}

    def _subject(self, context):
        """Resolve the requested frozen item version so a retry survives its own new head."""
        with self.transactions() as db:
            details = self._value(db,'SELECT editorial.read_geographic_item_details(%s,%s,%s) AS value',
                (context['preparation_id'],context['item_id'],context['item_version_id']))
            if details['selection_required']:
                raise ValueError('explicit geographic site selection required')
            return details['service_id'],details['location_id']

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
        reviewed = self.review(context, review_id)
        self._subject({**context,'item_version_id':reviewed['review']['item_version_id']})
        return self._query('SELECT editorial.decide_geographic_review(%s,%s,%s,%s,%s) AS value',
            (review_id, Jsonb(expected_heads), Jsonb(impact), Jsonb(decision), request_key))

    @staticmethod
    def _impact_digest(members):
        """Fingerprint the complete authoritative impact, independently of page size."""
        return hashlib.sha256(json.dumps(members,sort_keys=True,separators=(',',':')).encode()).hexdigest()

    def impact(self, context, review_id, offset=0, limit=50):
        """Page every affected service while retaining a digest of the complete preview."""
        if type(offset) is not int or offset<0 or type(limit) is not int or not 1<=limit<=200:
            raise ValueError('invalid geographic page')
        review = self.review(context,review_id)['review']
        members = [] if review['location_id'] is None else self._query(
            'SELECT editorial.site_impact(%s) AS value',(review['location_id'],))
        return dict(offset=offset,limit=limit,total=len(members),items=members[offset:offset+limit],
                    digest=self._impact_digest(members))

    def decide_preview(self, context, review_id, expected_heads, digest, decision, request_key):
        """Revalidate the whole displayed impact in the same transaction as the choice.

        A receipt retry uses its frozen impact so a successful single-site fork
        cannot invalidate its own lost-response replay. The DB owns replay hashes,
        actor checks and canonical/private optimistic concurrency.
        """
        reviewed = self.review(context,review_id)
        self._subject({**context,'item_version_id':reviewed['review']['item_version_id']})
        with self.transactions() as db:
            if reviewed.get('decision') and str(reviewed['decision']['request_key'])==str(request_key):
                members = reviewed['decision']['impact']
            else:
                location = reviewed['review']['location_id']
                members = [] if location is None else self._value(db,
                    'SELECT editorial.site_impact(%s) AS value',(location,))
            if self._impact_digest(members)!=digest:
                raise psycopg.errors.SerializationFailure('geographic impact changed')
            return self._value(db,'SELECT editorial.decide_geographic_review(%s,%s,%s,%s,%s) AS value',
                (review_id,Jsonb(expected_heads),Jsonb(members),Jsonb(decision),request_key))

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

    async def search(self, context, expected_heads, address, provider_names, request_key, selection=None):
        """Run one intentional plan; retries observe progress and never restart an attempt."""
        names = tuple(provider_names)
        if len(set(names)) != len(names) or len(names) > 10 or any(name not in self.providers for name in names):
            raise ValueError('unconfigured or duplicate geographic provider')
        selected = [self.providers[name] for name in names]
        normalized = Geocoder(None).normalize(address)
        literal = normalized.original if isinstance(normalized.original, str) else json.dumps(normalized.original, ensure_ascii=False, sort_keys=True)
        question = dict(literal=literal, normalized=asdict(normalized), country=normalized.country,
                        municipality=normalized.municipality)
        if selection is not None:
            question['normalized']['metadata'] = {**question['normalized'].get('metadata',{}),
                'autocomplete_selection':selection}
        snapshot = await asyncio.to_thread(self.item, context)
        if snapshot['details']['selection_required']:
            raise ValueError('explicit geographic site selection required')
        resolved = snapshot['context']
        captured_heads = self._captured_heads(snapshot)
        reexamine = context['mode'] in ('reexamine', 'compare')
        policy = Geocoder(None, selected, comparison=True, reexamine=reexamine,
                          scope=self.scope, deadline=self.deadline)
        plan = dict(providers=['civic_registry', *names], policy_version=policy.configuration_id)
        service_id, location_id = await asyncio.to_thread(self._subject, context)

        def start():
            """Validate new selection work atomically; retained receipt replay survives expiry."""
            with self.transactions() as db:
                value = self._start_review(db,context,(service_id,location_id),expected_heads,question,plan,request_key)
                if selection is not None:
                    progress = self._value(db,'SELECT editorial.'+('read_geographic_site_review' if self._selection_target(context) else 'read_geographic_review')+'(%s,0,1) AS value',(value['review_id'],))
                    if not progress['observations'] and not progress.get('decision'):
                        if self.suggestions is None:
                            raise ValueError('autocomplete selection unavailable')
                        self.suggestions.selected(self.scope,context,selection,address,self._suggestion_providers(names),self.deadline,
                                                  target=self._selection_target(context))
                return value

        started = await asyncio.to_thread(start)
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

    async def reconfirm(self, context, expected_heads, source_review, request_key):
        """Explicitly reopen retained evidence at new heads without any provider call."""
        source = await asyncio.to_thread(self.review, context, source_review)
        service, location = await asyncio.to_thread(self._subject, context)
        plan = dict(providers=source['review']['plan']['providers'],
                    policy_version='retained-review/1:' + str(source_review))
        def reopen():
            """Freeze a new authorized context through the same start seam as research."""
            with self.transactions() as db:
                return self._start_review(db,context,(service,location),expected_heads,source['review']['question'],plan,request_key)
        started = await asyncio.to_thread(reopen)
        review_id = started['review_id']
        existing = await asyncio.to_thread(self.review, context, review_id)
        if existing.get('decision') or existing['observations']:
            return existing
        if not await asyncio.to_thread(self._claim, review_id, plan['providers']):
            return await asyncio.to_thread(self.review, context, review_id)
        # Research details are paged. Retrieve every source observation before
        # selecting its completed/interrupted result; no hidden first-page limit.
        observations = list(source['observations'])
        while len(observations) < source['total']:
            page = await asyncio.to_thread(self.review, context, source_review, len(observations), 50)
            if not page['observations']:
                raise ValueError('incomplete source observation page')
            observations.extend(page['observations'])
        for provider in plan['providers']:
            observed = [row for row in observations if row['provider'] == provider and row['stage'] != 'attempt']
            if not observed:
                await asyncio.to_thread(self._record, review_id, provider, 'complete', 'not_executed', (),
                    dict(code='source_research_incomplete', source_review_id=str(source_review)))
                continue
            original = observed[-1]
            candidates = []
            for candidate in original['payload']['candidates']:
                # The original immutable observation owns the full proof. Keep a
                # reference instead of duplicating a provider response/raw dossier.
                candidates.append({**candidate, 'method':'retained_observation:' + candidate['method'],
                    'source_ref':dict(original_review_id=str(source_review), original_observation_id=original['observation_id'],
                        original_candidate_id=candidate['id'], original_observed_at=original['created_at'],
                        requires_revalidation=True)})
            await asyncio.to_thread(self._record, review_id, provider, original['stage'], original['outcome'], candidates,
                dict(code='retained_review_replay', source_review_id=str(source_review),
                     source_observation_id=original['observation_id'], provider_called=False), 'review_replay')
        view = await asyncio.to_thread(self.review, context, review_id)
        return {**view, 'replayed_from':str(source_review), 'provider_calls':0}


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
