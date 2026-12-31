"""Adapt intentional Rome catalogue reads without promoting them to civic verification.

Anncsu.search binds every map point to the suggested snapshot and keeps original
coordinates separate from their EPSG:4326 projection. Approximation is opt-in.
"""
import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import math
import time

from ..http import Failure
from .models import ProviderReply
from .suggestions import StructuredCandidate


@dataclass(frozen=True)
class AnncsuCandidate(StructuredCandidate):
    """Keep catalogue/build/source-coordinate evidence alongside the common point."""

    catalogue_evidence: dict = field(default_factory=dict)


class Anncsu:
    """Search the configured local Rome catalogue using the existing restricted reader."""

    name = 'anncsu'
    public = False
    capabilities = ('search',)
    attribution = 'ANNCSU / Agenzia delle Entrate / Istat, CC BY 4.0'

    def __init__(self, catalogue, *, allow_approximate_coordinates=False):
        """Bind the server-selected reader and explicit approximation policy."""
        self.catalogue = catalogue
        self.allow_approximate_coordinates = allow_approximate_coordinates
        self.configuration_id = 'anncsu/1:approximation=' + str(bool(allow_approximate_coordinates)).lower()

    async def _read(self, method, deadline, **values):
        """Keep blocking local reads off the event loop within the shared deadline."""
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('ANNCSU deadline exceeded')
        # AddressCatalog additionally bounds connect/query work to three seconds;
        # it owns and closes each read-only connection even after caller timeout.
        return await asyncio.wait_for(asyncio.to_thread(method, **values), remaining)

    async def search(self, address, deadline, scope):
        """Return attributed source/opt-in estimated points, never editorial certainty."""
        if address.country != 'IT' or ' '.join(address.municipality.split()).casefold() != 'roma':
            return ProviderReply(code='unsupported_territory')
        if not address.line1:
            return ProviderReply(code='succeeded')
        try:
            found = await self._read(self.catalogue.suggest, deadline, query=address.line1,
                                     allow_approximate_coordinates=False)
            candidates = []
            seen = set()
            for item in found.get('suggestions', ())[:10]:
                if item.get('kind') == 'street_type':
                    continue
                if item.get('snapshot_id') != found.get('snapshot_id'):
                    return ProviderReply(code='snapshot_changed')
                result = await self._read(self.catalogue.map_point, deadline,
                    street_id=item['street_id'], snapshot_id=item['snapshot_id'],
                    civic=item.get('address', {}).get('civic'),
                    allow_approximate_coordinates=self.allow_approximate_coordinates)
                point = result.get('map_point')
                if result.get('snapshot_id') != found.get('snapshot_id'):
                    return ProviderReply(code='snapshot_changed')
                if not point:
                    continue
                if point.get('crs') != 'EPSG:4326' or any(
                        not isinstance(point.get(key), (int, float)) or isinstance(point.get(key), bool)
                        or not math.isfinite(point[key]) or not low <= point[key] <= high
                        for key, low, high in (('latitude', -90, 90), ('longitude', -180, 180))):
                    return ProviderReply(code='invalid_response')
                kind = result.get('point_kind')
                precision = {'source_civic': 'entrance', 'interpolated_civic': 'civic_estimate',
                             'street_representative': 'street'}.get(kind)
                if precision is None or (kind != 'source_civic' and not self.allow_approximate_coordinates):
                    continue
                fields = result['address']
                identity = (result['snapshot_id'], result['street_id'], fields.get('civic'), kind)
                if identity in seen:
                    continue
                seen.add(identity)
                digest = hashlib.sha256(json.dumps(result, sort_keys=True, ensure_ascii=False,
                                                   allow_nan=False).encode()).hexdigest()
                evidence = {key: result.get(key) for key in ('snapshot_id', 'street_id', 'access_id',
                            'point_kind', 'membership', 'point', 'map_point', 'catalogue', 'source_fields', 'diagnoses')}
                candidates.append(AnncsuCandidate(
                    id='anncsu:' + digest, latitude=point['latitude'], longitude=point['longitude'],
                    municipality=fields.get('city', ''), line1=' '.join(filter(None,
                        (fields.get('street'), fields.get('civic')))), country=fields.get('country', ''),
                    precision=precision, origin=self.name, attribution=self.attribution,
                    object_id=result.get('id'), retrieved_at=datetime.now(timezone.utc).isoformat(),
                    response_digest=digest, address_fields={'street': fields.get('street'),
                        'civic': fields.get('civic'), 'city': fields.get('city'), 'country': fields.get('country'),
                        'zip': fields.get('zip')},
                    catalogue_evidence=evidence))
            return ProviderReply(tuple(candidates))
        except TimeoutError:
            return ProviderReply(code='timeout')
        except Failure as error:
            return ProviderReply(code=error.code)
