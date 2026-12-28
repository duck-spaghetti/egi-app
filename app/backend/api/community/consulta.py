"""Read-only Consulta of the current catalogue: services, entities and places.

Entity names come from the retained cards and are repaired where a source split them;
offices and branches are grouped by name, a heuristic the page labels as such. Stops
near each place reuse the map's nearby-transport ranking. Nothing here writes.
"""
from collections import defaultdict
import re
import unicodedata

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from .local import connect
from .workspace import page
from ..transport.nearby import summary as transit_summary

router = APIRouter()
SPLIT = re.compile(r'\s+[-–]\s*|\s*[-–]\s+|\s+\+\s+')
LINE_FIELDS = ('route_id', 'mode', 'code', 'display_code', 'color', 'night', 'untimed')


@router.get('/community/consulta')
def consulta_page(request: Request):
    """Serve the Consulta shell; the data arrives from the read below."""
    return page(request, 'consulta')


@router.get('/api/community/consulta')
def consulta(request: Request):
    """Return compact services, places and grouped entities of the current catalogue."""
    with connect() as db:
        # Only the cards of the verified preparation the request is bound to.
        rows = db.execute("""SELECT c.summary, h.draft#>>'{edits,name}' FROM editorial.catalogue_cards c
            JOIN editorial.preparation_members m ON m.source_key=c.source_key AND m.preparation_id=%s
            LEFT JOIN editorial.catalogue_heads h ON h.source_key=c.source_key ORDER BY c.source_key""",
            (request.state.preparation_id,)).fetchall()
        categories = db.execute("SELECT payload->'categories' FROM editorial.catalogue_archives WHERE archive='metadata'").fetchone()[0]
    result = assemble([dict(summary, name=name or summary['name']) for summary, name in rows])
    points = result.pop('points')
    result['categories'] = categories
    result['transit'] = nearby_stops(request, points)
    return JSONResponse(result, headers={'Cache-Control': 'no-store'})


def assemble(cards):
    """Project cards into services, the places they share and the entity tree."""
    services, places, points = [], {}, {}
    for card in cards:
        keys = []
        for place in card.get('places') or []:
            key = place.get('key')
            if not key:
                continue
            entry = places.setdefault(key, {'name': None, 'address': place.get('address') or ''})
            entry['name'] = entry['name'] or place.get('name')
            if place.get('latitude') is not None and place.get('longitude') is not None:
                points[key] = (place['longitude'], place['latitude'])
            if key not in keys:
                keys.append(key)
        services.append({'id': card['id'], 'name': card['name'], 'organization': organization(card),
            'category': (card.get('category') or {}).get('label'), 'prestations': card.get('offers') or [],
            'address': card.get('address') or '', 'places': keys, 'sources': card.get('sources') or []})
    return {'services': services, 'places': places, 'organizations': organization_tree(services), 'points': points}


def organization(card):
    """Entity name, rejoining values a source split ("a Monte Mario", URLs, emails)."""
    head = card['name'].split(' — ', 1)[1] if ' — ' in card['name'] else card['name']
    value = (card.get('organization') or '').strip().rstrip(',')
    if not value or re.match(r'https?://|\S+@\S+$', value):
        return head
    if value[0] in '(-' or value[0].islower():
        return f'{head} {value}'
    return value


def normal(name):
    """Comparison key that ignores case, apostrophes and short particles."""
    text = name.lower().replace('’', "'").replace('`', "'")
    text = re.sub(r'\b(di|del|della|dei)\b', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


def sort_key(name):
    """Alphabetical key that ignores accents and punctuation."""
    folded = unicodedata.normalize('NFD', name.lower())
    return re.sub(r'[^a-z0-9 ]', '', folded).strip()


def organization_tree(services):
    """Group entity names into parents with offices or branches, by name only."""
    ids, variants = defaultdict(list), defaultdict(set)
    for service in services:
        key = normal(service['organization'])
        ids[key].append(service['id'])
        variants[key].add(service['organization'])
    # The most complete spelling among variants ("Comunità di Sant'Egidio" over "Comunità Sant'Egidio").
    label = {key: max(values, key=lambda v: (len(v), v)) for key, values in variants.items()}
    heads = defaultdict(list)
    for key in ids:
        parts = SPLIT.split(label[key], maxsplit=1)
        if len(parts) == 2 and parts[0].strip():
            heads[normal(parts[0])].append(key)
    # Names extending a standalone entity ("… Sant'Egidio Acap") join it too.
    for key in ids:
        for root in ids:
            if root != key and len(root) > 12 and key.startswith(root + ' ') and key not in heads[root]:
                heads[root].append(key)
    tree, used = [], set()
    for root, members in heads.items():
        members = [m for m in members if m != root and m not in used]
        if len(members) + (root in ids) < 2:
            continue
        used.update(members)
        used.add(root)
        children = [{'name': branch(label[m], root), 'services': ids[m]} for m in members]
        children.sort(key=lambda c: sort_key(c['name']))
        name = label.get(root) or SPLIT.split(label[members[0]], maxsplit=1)[0].strip()
        tree.append({'name': name, 'services': ids.get(root, []), 'children': children})
    tree += [{'name': label[key], 'services': value, 'children': []} for key, value in ids.items() if key not in used]
    tree.sort(key=lambda o: sort_key(o['name']))
    return tree


def branch(name, root):
    """Child label: the part after the separator or after the parent's last word."""
    parts = SPLIT.split(name, maxsplit=1)
    if len(parts) == 2 and normal(parts[0]) == root:
        return parts[1].strip()
    words, last = name.split(), root.split()[-1]
    at = next((i for i, word in enumerate(words) if normal(word) == last), None)
    child = ' '.join(words[at + 1:]).strip(' -–+') if at is not None else ''
    return child or name


def nearby_stops(request, points):
    """Nearest stop per mode for each place, as the map list badges rank them."""
    # Missing or out-of-calendar networks come back as an explicit availability, not an error.
    result = request.app.state.resources.transport_for(None).nearby_transit(points)
    stop_lines = result.get('stop_lines', {})
    places = {}
    for key, rows in result.get('places', {}).items():
        groups = transit_summary(rows, stop_lines.get(key))['mode_groups']
        places[key] = [{'mode': g['mode'], 'stop_name': g['stop_name'], 'distance_m': g['distance_m'],
                        'lines': [{k: line.get(k) for k in LINE_FIELDS} for line in g['lines']]} for g in groups]
    return {'availability': result.get('availability', 'unavailable'), 'places': places}
