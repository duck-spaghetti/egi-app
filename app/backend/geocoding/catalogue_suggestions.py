"""Keep expiring address selections on the server, apart from durable review proof.

CatalogueSuggestions orders revisions, coalesces retries and cancels superseded
work per authorized item/input. It prefers local ANNCSU suggestions; external
actual autocomplete requires explicit context enablement and configured capability.
No selection moves a point or starts full geocoding.
"""
import asyncio
from collections import OrderedDict
from dataclasses import asdict
import hashlib
import json
import secrets
import time
from uuid import UUID

from .geocoder import Geocoder
from .policy import AutocompleteRequest


def address_fields(address):
    """Retain the complete common address identity, without provider request parameters."""
    return {name:getattr(address,name,None) for name in ('street','civic','city','province','zip','country')}


class CatalogueSuggestions:
    """Own bounded, short-lived selection state for one local application instance."""

    def __init__(self, *, capacity=128, ttl=300, clock=time.monotonic):
        """Use the existing selection lifetime; expire no journal or provider cache."""
        self.capacity,self.ttl,self.clock = capacity,ttl,clock
        self.entries = OrderedDict()

    @staticmethod
    def key(scope,context,input_id,target=None):
        """Bind selections to a trusted target without changing the provider quota scope."""
        if target is not None and (not isinstance(target,str) or not target.strip() or len(target)>256):
            raise ValueError('invalid geographic selection target')
        return (scope,str(UUID(str(context['preparation_id']))),str(UUID(str(context['item_id']))),str(UUID(str(input_id))),target)

    async def suggest(self,scope,context,input_id,revision,request,providers,*,external=False,deadline=20,target=None):
        """Cancel older revisions, prefer local suggestions and retain opaque selections."""
        if type(revision) is not int or not 1<=revision<=2**53 or type(external) is not bool:
            raise ValueError('invalid autocomplete revision/intent')
        key = self.key(scope,context,input_id,target)
        module = Geocoder(None,providers,scope=scope,deadline=deadline)
        body = dict(request=asdict(request),external=external,configuration=module.configuration_id,
                    item_version_id=context['item_version_id'])
        fingerprint = hashlib.sha256(json.dumps(body,sort_keys=True).encode()).hexdigest()
        entry = self.entries.get(key)
        if entry and self.clock()-entry['created']>self.ttl and entry['task'].done():
            del self.entries[key]
            entry = None
        if entry:
            if revision<entry['revision']:
                return dict(outcome='cancelled',revision=revision,suggestions=[],attempts=[])
            if revision==entry['revision']:
                if fingerprint!=entry['fingerprint']:
                    raise ValueError('autocomplete revision reused')
                if entry['task'].cancelled():
                    return dict(outcome='cancelled',revision=revision,suggestions=[],attempts=[])
                if entry['task'].done():
                    return entry['task'].result()
                return await asyncio.shield(entry['task'])
            previous = entry['task']
            entry['revision'] = revision
            entry['selections'] = {}
            previous.cancel()
            try:
                await previous
            except asyncio.CancelledError:
                if asyncio.current_task().cancelling():
                    raise
            except Exception:
                pass  # A new explicit question must not inherit the previous task's failure.
            if entry['revision']!=revision:
                return dict(outcome='cancelled',revision=revision,suggestions=[],attempts=[])
        else:
            for old_key,old in list(self.entries.items()):
                if old['task'].done() and (self.clock()-old['created']>self.ttl or len(self.entries)>=self.capacity):
                    del self.entries[old_key]
            if len(self.entries)>=self.capacity:
                return dict(outcome='deferred',revision=revision,suggestions=[],attempts=[dict(code='selection_capacity')])
            entry = {}
            self.entries[key] = entry
        entry.update(revision=revision,fingerprint=fingerprint,configuration=module.configuration_id,
                     created=self.clock(),context_version=str(context['item_version_id']),selections={})
        self.entries.move_to_end(key)

        async def collect():
            """Retain allowlisted address facts; technical failures remain distinct from no match."""
            from .anncsu import Anncsu
            attempts,rows,outcome = [],[],'disabled'
            if sum(character.isalnum() for character in request.text)<3:
                return dict(outcome='missing',revision=revision,suggestions=[],attempts=[dict(code='query_too_short')])
            local = next((getattr(provider,'adapter',provider) for provider in providers
                          if getattr(provider,'configured',True) and isinstance(getattr(provider,'adapter',provider),Anncsu)),None)
            if local and request.country.upper()=='IT' and request.city.strip().casefold()=='roma' and len(request.text.strip())>=3:
                try:
                    result = await local._read(local.catalogue.suggest,time.monotonic()+deadline,
                        query=request.text,allow_approximate_coordinates=False,input_revision=str(revision))
                    attempts.append(dict(provider=local.name,code='succeeded'))
                    outcome = 'missing'
                    for source in result.get('suggestions',())[:5]:
                        if source.get('kind')=='street_type':
                            continue
                        if source.get('snapshot_id')!=result.get('snapshot_id'):
                            raise ValueError('local suggestion snapshot mismatch')
                        address = Geocoder(None).normalize({name:source['address'].get(name)
                            for name in ('street','civic','city','province','zip','country')})
                        rows.append(dict(address=address_fields(address),label=address.formatted_address or address.line1,
                            source=local.name,attribution=local.attribution,local=dict(street_id=source['street_id'],snapshot_id=source['snapshot_id'],
                                                        civic=source['address'].get('civic'))))
                except TimeoutError:
                    attempts.append(dict(provider=local.name,code='timeout'))
                    outcome = 'failed'
                except Exception as error:
                    from ..http import Failure
                    if not isinstance(error,Failure):
                        raise
                    attempts.append(dict(provider=local.name,code=error.code))
                    outcome = 'failed'
            if not rows and external and outcome!='failed':
                eligible = [provider for provider in providers if getattr(provider,'configured',True)
                            and 'autocomplete' in getattr(provider,'capabilities',())]
                external_module = Geocoder(None,eligible,scope=scope,deadline=deadline)
                result = await external_module.autocomplete(request)
                outcome = result.outcome
                attempts.extend(result.attempts)
                for suggestion in result.suggestions:
                    rows.append(dict(address=address_fields(suggestion.address),label=suggestion.address.formatted_address,
                        source=result.attempts[-1]['provider'],attribution=suggestion.point.attribution,proof=dict(object_id=suggestion.point.object_id,
                            response_digest=suggestion.point.response_digest,retrieved_at=suggestion.point.retrieved_at)))
            if entry['revision']!=revision:
                return dict(outcome='cancelled',revision=revision,suggestions=[],attempts=attempts)
            for row in rows:
                row['id'] = secrets.token_urlsafe(24)
                entry['selections'][row['id']] = row
            return dict(outcome='found' if rows else outcome,revision=revision,suggestions=rows,attempts=attempts,
                        external_enabled=external,local_first=True,expires_in_seconds=self.ttl)

        entry['task'] = asyncio.create_task(collect())
        try:
            return await entry['task']
        except asyncio.CancelledError:
            if asyncio.current_task().cancelling():
                raise
            return dict(outcome='cancelled',revision=revision,suggestions=[],attempts=[])

    def selected(self,scope,context,selection,address,providers,deadline,*,target=None):
        """Reject expiry or a foreign item/target/version/question/configuration."""
        if not isinstance(selection,dict) or set(selection)!= {'input_id','revision','id'}:
            raise ValueError('invalid autocomplete selection')
        entry = self.entries.get(self.key(scope,context,selection['input_id'],target))
        configuration = Geocoder(None,providers,scope=scope,deadline=deadline).configuration_id
        if not entry or self.clock()-entry['created']>self.ttl or entry['revision']!=selection['revision'] or entry['configuration']!=configuration or entry['context_version']!=str(context['item_version_id']):
            raise ValueError('invalid or expired autocomplete selection')
        chosen = entry['selections'].get(selection['id'])
        if not chosen or address_fields(Geocoder(None).normalize(address))!=chosen['address']:
            raise ValueError('autocomplete question changed')
        return chosen
