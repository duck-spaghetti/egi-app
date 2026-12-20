"""Keep private map transitions bounded, short-lived and bound to the B101 scope."""
from collections import OrderedDict
from copy import deepcopy
import math
import re
import secrets
from threading import RLock
import time

from .library import LibraryFailure


class CatalogueTransitions:
    """Store opaque receipts rather than putting private filters/search in URLs."""

    def __init__(self, maximum=128, ttl=300, clock=time.monotonic):
        """Bound this application's transient receipt memory and validity."""
        self.maximum, self.ttl, self.clock = maximum, ttl, clock
        self.entries = OrderedDict()
        self.lock = RLock()

    def put(self, scope, target, payload):
        """Bind a validated transition to the current server identity/instance epoch."""
        with self.lock:
            now = self.clock()
            for key in list(self.entries):
                if self.entries[key][0] <= now:
                    del self.entries[key]
            while len(self.entries) >= self.maximum:
                self.entries.popitem(last=False)
            receipt = secrets.token_urlsafe(32)
            self.entries[receipt] = (now+self.ttl, scope, target, deepcopy(payload))
            return receipt

    def get(self, receipt, scope, target):
        """Recheck expiry/scope/target on every read, including browser back navigation."""
        with self.lock:
            entry = self.entries.get(receipt)
            if entry is None or entry[0] <= self.clock():
                raise LibraryFailure(409, 'transition_expired')
            if entry[1] != scope or entry[2] != target:
                raise LibraryFailure(403, 'permission_denied')
            return deepcopy(entry[3])


def semantic_filter_code(value, axis, vocabulary, source):
    """Use explicit identities/aliases within one axis and mapped need; never labels."""
    def code(row):
        candidate=row.get('key') or row.get('code')
        return candidate if isinstance(candidate,str) and candidate else None

    def identities(row):
        aliases=row.get('original_codes', [])
        return {item for item in [code(row), row.get('term_id'), *(aliases if isinstance(aliases,list) else [])]
                if isinstance(item, str) and item}

    targets=vocabulary.get(axis, [])
    if source is None:
        return (value, None) if any(code(row)==value for row in targets) else (None, 'target_vocabulary_unavailable')
    origins=[row for row in source.get(axis, []) if value==code(row) or value==row.get('term_id')]
    if len(origins)!=1:
        return None, 'ambiguous_target_semantics' if origins else 'source_vocabulary_unavailable'
    origin=origins[0]
    if axis=='concepts' and (origin.get('category') or origin.get('need')):
        need,reason=semantic_filter_code(origin.get('category') or origin.get('need'), 'categories', vocabulary, source)
        if reason:
            return None, reason
        targets=[row for row in targets if (row.get('category') or row.get('need'))==need]
    matches=[row for row in targets if identities(origin) & identities(row)]
    if len(matches)!=1:
        return None, 'ambiguous_target_semantics' if matches else 'target_vocabulary_unavailable'
    mapped=code(matches[0])
    return (mapped,None) if mapped is not None else (None,'target_vocabulary_unavailable')


def transition_requires_vocabulary(state):
    """Detect mapping codes only; strict shape validation stays in the normalizer."""
    filters = state.get('filters', {}) if isinstance(state, dict) else {}
    return isinstance(filters, dict) and any(filters.get(key) for key in
        ('cats','offersOff','offersSelected','access','audience','meal','level'))


def normalize_refinement(value):
    """Validate bounded extra-filter preferences without assigning new meanings."""
    axes = {'audiences', 'costs', 'access', 'levels', 'meals'}
    if not isinstance(value, dict) or not value.keys() <= axes | {'unknown', 'openNow', 'at'}:
        raise LibraryFailure(422, 'invalid_request')
    for key, choices in value.items():
        if key in axes:
            if not isinstance(choices, list) or len(choices) > 200 or any(not isinstance(item, str) or not item or len(item) > 1000 for item in choices):
                raise LibraryFailure(422, 'invalid_request')
        elif key == 'unknown':
            if not isinstance(choices, dict) or not choices.keys() <= axes | {'opening'} or any(type(item) is not bool for item in choices.values()):
                raise LibraryFailure(422, 'invalid_request')
        elif key == 'openNow' and type(choices) is not bool:
            raise LibraryFailure(422, 'invalid_request')
        elif key == 'at' and choices is not None:
            from datetime import datetime
            try:
                if not isinstance(choices, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}', choices):
                    raise ValueError()
                datetime.fromisoformat(choices)
            except (ValueError, TypeError):
                raise LibraryFailure(422, 'invalid_request') from None
    if value.get('openNow') and value.get('at'):
        raise LibraryFailure(422, 'invalid_request')
    return deepcopy(value)


def normalize_transition(state, vocabulary, mode, source_vocabulary=None, same_context=False):
    """Keep compatible preferences while explicitly reporting unsupported filters."""
    if not isinstance(state, dict) or not state.keys() <= {'filters','userLoc','center','zoom','view','language','city_id'}:
        raise LibraryFailure(422, 'invalid_request')
    filters = state.get('filters', {})
    allowed = {'refinement','cats','offersOff','offersSelected','q','source','sourcePresence','issue','access','audience','meal','level','section','order','openNow','favoritesOnly','savedCollection'}
    if not isinstance(filters, dict) or not filters.keys() <= allowed:
        raise LibraryFailure(422, 'invalid_request')
    result, removed = {}, []
    for key, value in filters.items():
        if key == 'refinement':
            clean_refinement = normalize_refinement(value)
            active = any(clean_refinement.get(axis) for axis in ('audiences', 'costs', 'access', 'levels', 'meals', 'openNow', 'at'))
            result[key] = clean_refinement if same_context else {}
            if active and not same_context:
                removed.append({'code': key, 'label': 'Filtri aggiuntivi', 'reason_code': 'target_context_changed'})
        elif key in ('cats','offersOff','offersSelected'):
            if not isinstance(value, list) or len(value)>200 or any(not isinstance(item,str) or len(item)>200 for item in value):
                raise LibraryFailure(422, 'invalid_request')
            result[key]=[]
            for item in value:
                mapped,reason=semantic_filter_code(item, 'categories' if key=='cats' else 'concepts', vocabulary, source_vocabulary)
                if reason:
                    removed.append({'code':key,'value':item,'label':item,'reason_code':reason})
                elif mapped not in result[key]:
                    result[key].append(mapped)
        elif key in ('openNow','favoritesOnly'):
            if type(value) is not bool:
                raise LibraryFailure(422, 'invalid_request')
            compatible = key=='favoritesOnly'
            result[key] = value if compatible else False
            if value and not compatible:
                removed.append({'code':key,'label':'Aperti ora' if key=='openNow' else 'Preferiti','reason_code':'target_capability_unavailable'})
        elif key=='savedCollection':
            result[key] = None
            if value is not None:
                removed.append({'code':key,'label':'Lista salvata','reason_code':'target_context_changed'})
        else:
            if not isinstance(value,str) or len(value)>200:
                raise LibraryFailure(422, 'invalid_request')
            axes={'access':'access','audience':'audiences','meal':'meal_times','level':'course_levels'}
            permitted={row.get('code') for row in vocabulary.get(axes.get(key,''),[])}
            if key in axes and value:
                mapped,reason=semantic_filter_code(value, axes[key], vocabulary, source_vocabulary)
                result[key]=mapped or ''
                if reason:
                    removed.append({'code':key,'label':value,'reason_code':reason})
            elif key in ('source','sourcePresence','issue') and value and value not in permitted:
                removed.append({'code':key,'label':value,'reason_code':'target_vocabulary_unavailable'})
                result[key] = ''
            else:
                if key=='section' and value not in ('all','directory','services','needs_position') or key=='order' and value not in ('name','distance'):
                    raise LibraryFailure(422, 'invalid_request')
                result[key] = value
    clean = {'filters':result}
    for key in ('userLoc','center'):
        if key not in state or state[key] is None:
            continue
        point = state[key]
        if key=='userLoc':
            if not isinstance(point,dict) or not point.keys()<={'lat','lng','label'}:
                raise LibraryFailure(422, 'invalid_request')
            coords = [point.get('lng'),point.get('lat')]
            label = point.get('label','')
            if not isinstance(label,str) or len(label)>500:
                raise LibraryFailure(422, 'invalid_request')
        else:
            coords = point
        if not isinstance(coords,list) or len(coords)!=2 or any(type(value) not in (int,float) or not math.isfinite(value) for value in coords) or not -180<=coords[0]<=180 or not -90<=coords[1]<=90:
            raise LibraryFailure(422, 'invalid_request')
        clean[key] = deepcopy(point)
    if 'zoom' in state:
        if type(state['zoom']) not in (int,float) or not math.isfinite(state['zoom']) or not 0<=state['zoom']<=24:
            raise LibraryFailure(422, 'invalid_request')
        clean['zoom']=state['zoom']
    if 'view' in state:
        if state['view'] not in ('2d','3d'):
            raise LibraryFailure(422, 'invalid_request')
        clean['view']=state['view']
    if 'language' in state:
        if not isinstance(state['language'],str) or not re.fullmatch(r'[a-z]{2}(?:-[A-Z]{2})?',state['language']):
            raise LibraryFailure(422, 'invalid_request')
        clean['language']=state['language']
    if 'city_id' in state:
        if state['city_id']!=1:
            raise LibraryFailure(422, 'invalid_request')
        clean['city_id']=1
    reasons={'source_vocabulary_unavailable':'Filtro non presente nel vocabolario della versione di provenienza.',
             'ambiguous_target_semantics':'Corrispondenza ambigua: filtro rimosso per evitare una selezione diversa.',
             'target_vocabulary_unavailable':'Filtro non disponibile nel vocabolario del catalogo scelto.',
             'target_capability_unavailable':'Funzione non disponibile nel catalogo scelto.',
             'target_context_changed':'La selezione appartiene al catalogo precedente.'}
    for item in removed:
        item['reason_label']=reasons[item['reason_code']]
    return {'state':clean,'removed_filters':removed,'reason_code':'filters_removed' if removed else 'context_selected'}
