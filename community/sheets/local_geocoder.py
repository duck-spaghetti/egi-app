"""Local-only ANNCSU adapter for the retained EGI Geocoder; no native DB/network."""
from __future__ import annotations
import asyncio
import hashlib
import json
import math
import os
import re
import sqlite3
import subprocess
from functools import lru_cache
from dataclasses import dataclass, field
from contextlib import closing
from pathlib import Path
from app.backend.geocoding import Geocoder, ResolutionRequest
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.suggestions import StructuredCandidate
from app.backend.geocoding.normalization import normalize_address

ATTRIBUTION = 'ANNCSU / Agenzia delle Entrate / Istat · CC BY 4.0'

def fold(value):
    return ' '.join((value or '').casefold().split())

def civic(value):
    return re.sub(r'[ /]', '', value or '').upper()

class CandidateMatcher:
    """Never promote catalogue observations to verified EGI registry points."""
    async def lookup(self, address):
        return {'status': 'missing', 'points': []}
    async def match(self, address, candidates):
        return [c for c in candidates if c.country == address.country and
                fold(c.municipality) == fold(address.municipality) and
                fold(c.address_fields.get('street')) == fold(address.street) and
                civic(c.address_fields.get('civic')) == civic(address.civic)]

@dataclass(frozen=True)
class LocalCivicCandidate(StructuredCandidate):
    catalogue_evidence: dict = field(default_factory=dict)

class LocalAnncsu:
    name = 'anncsu-local'
    public = False
    def __init__(self, path):
        self.path = Path(path).resolve()
        with closing(self.connect()) as db:
            self.metadata = dict(db.execute('SELECT key,value FROM metadata'))
        self.configuration_id = 'rome-anncsu:' + self.metadata['snapshot']
    def connect(self):
        return sqlite3.connect(self.path.as_uri()+'?mode=ro&immutable=1', uri=True)
    @lru_cache(maxsize=4096)
    def get(self, street, number):
        with closing(self.connect()) as db:
            rows = db.execute('SELECT s.id,s.name,a.id,a.lat,a.lon,a.method FROM streets s JOIN accesses a ON a.street_id=s.id WHERE s.key=? AND a.civic=? ORDER BY s.id,a.id', (fold(street), civic(number))).fetchall()
        if not rows:return ()
        # Same coordinate transformation as the prior documentary trial; no network.
        coords = ''.join(f'{r[3]} {r[4]}\n' for r in rows)
        result = subprocess.run(['cs2cs','-f','%.8f','EPSG:6706','EPSG:4326'], input=coords, text=True, capture_output=True, check=True, timeout=5, env={**os.environ,'PROJ_NETWORK':'OFF'})
        points=[]
        for row, line in zip(rows,result.stdout.splitlines(),strict=True):
            lat,lon=map(float,line.split()[:2])
            if not (math.isfinite(lat) and math.isfinite(lon) and 41.655<=lat<=42.141 and 12.234<=lon<=12.856):continue
            sid,name,aid,original_lat,original_lon,method=row
            points.append(LocalCivicCandidate('anncsu:'+aid,lat,lon,'Roma',f'{name} {number}','IT','building',self.name,ATTRIBUTION,aid,self.metadata['release'],self.metadata['snapshot'],address_fields={'street':name,'civic':number,'city':'Roma','country':'IT'},catalogue_evidence={'original_crs':'EPSG:6706','original_latitude':original_lat,'original_longitude':original_lon,'street_id':sid,'method':method}))
        return tuple(points)
    async def search(self, address, deadline, scope):
        if address.country!='IT' or fold(address.municipality)!='roma':return ProviderReply(code='unsupported_territory')
        if not address.complete:return ProviderReply(code='succeeded')
        try:return ProviderReply(await asyncio.to_thread(self.get,address.street,address.civic))
        except (OSError,ValueError,sqlite3.Error,subprocess.SubprocessError):return ProviderReply(code='registry_unavailable')

@lru_cache(maxsize=4)
def provider(path):return LocalAnncsu(path)

def resolve_local(values, head):
    path=os.environ.get('EGI_LAB_ANNCSU_INDEX')
    if not path:return None,[]
    # The caller separately displays original/source coordinates; independent
    # resolution must not short-circuit when those coordinates already exist.
    a={'street':values.get('street',''),'civic':values.get('number',''),'city':values.get('city',''),'country':values.get('country') or 'IT'}
    if not fold(a['city']):return {'outcome':'missing','reasons':['missing_city'],'input_revision':head},[]
    if fold(a['city'])!='roma':return {'outcome':'out_of_coverage','reasons':['anncsu_rome_only'],'input_revision':head},[]
    try:
        geo=Geocoder(CandidateMatcher(),[provider(path)],mode='batch',scope='isolated-community',deadline=8)
        r=asyncio.run(geo.resolve(ResolutionRequest(a,input_revision=head)))
    except (OSError,ValueError,sqlite3.Error,KeyError):return {'outcome':'failed','reasons':['registry_unavailable'],'input_revision':head},[]
    result=r.to_dict();items=[]
    for c in r.candidates:
        items.append({'id':c.id,'point':[c.latitude,c.longitude],'precision':'exact' if c.precision=='building' and r.assessment=='reliable_candidate' else 'estimated' if c.precision!='building' else 'unknown','match':'civic' if c.precision=='building' and r.address.complete else 'street','attribution':c.attribution,'address':f'{c.line1}, {c.municipality}','evidence':f'Osservazione civica, edizione {c.retrieved_at}, accesso {c.object_id}; non ingresso o servizio verificato. EPSG:6706→4326','source':c.origin,'catalogue_evidence':c.catalogue_evidence})
    return result,items
