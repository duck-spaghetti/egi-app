"""Read-only acquisition pages with fresh session checks and explicit local mounts.

No mount grants access by staff role. The operator's private configuration binds
retained roots to existing actors; every request rereads it before original access.
"""
from pathlib import Path
import re
from urllib.parse import parse_qs

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from .http import Failure, PreparationRoute, session, bounded_bytes
from .native_catalogue import Capture, Unavailable, decode, retained, json_page
from ..moderation.router import moderation

router = APIRouter(prefix='/moderazione/acquisizioni', route_class=PreparationRoute)


def mounts(path, actor):
    """Return only operator-mounted captures explicitly readable by this verified actor."""
    if path is None:
        return []
    path = Path(path)
    config = decode(retained(path.parent, path.name))
    if not isinstance(config, list) or len(config) > 100:
        raise Unavailable('invalid_mounts')
    result, keys = [], set()
    for row in config:
        if (not isinstance(row, dict) or set(row) != {'key', 'title', 'root', 'manifest', 'actors'}
                or not isinstance(row['key'], str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', row['key'])
                or row['key'] in keys or not isinstance(row['title'], str)
                or not isinstance(row['actors'], list) or not all(isinstance(a, str) for a in row['actors'])
                or not isinstance(row['root'], str) or not Path(row['root']).is_absolute()
                or not isinstance(row['manifest'], str)):
            raise Unavailable('invalid_mounts')
        keys.add(row['key'])
        if str(actor) in row['actors']:
            result.append(Capture(row['key'], row['title'], Path(row['root']), row['manifest']))
    return result


def inspect(request, digest, values):
    """Keep session verification, current mount authority and source reads in one operation."""
    module = moderation(request)
    with module.desk.acting(digest) as (_, person):
        try:
            captures = mounts(request.app.state.resources.configuration.native_catalogue, person['actor_id'])
        except (Unavailable, OSError, UnicodeError) as error:
            raise Failure(503, 'catalogue_unavailable') from error
        selected = next((c for c in captures if c.key == values.get('capture')), None)
        if values.get('capture') and selected is None:
            raise Failure(404, 'preparation_not_found')
        context = {'captures': captures, 'selected': selected, 'values': values, 'inventory': [],
                   'manifest_text': None, 'artifact': None, 'page': None, 'notice': None}
        if selected:
            try:
                doc, inventory = selected.inventory()
                # This is native metadata, not a normalized readiness/service projection.
                from .worksheet import exact_json
                context.update(inventory=inventory, manifest_text=exact_json({k: v for k, v in doc.items()
                    if k not in ('originals', 'resources')})[:25000])
                artifact = values.get('artifact')
                if artifact:
                    item, raw = selected.original(artifact)
                    context['artifact'] = item
                    if values.get('download'):
                        return person, context, raw
                    try:
                        context['page'] = json_page(raw, values.get('pointer', ''), values.get('search', ''),
                                                    int(values.get('offset', 0)))
                    except Unavailable as error:
                        if error.args[0] != 'unreadable_json':
                            raise
                        try:
                            text = raw.decode('utf-8-sig')
                        except UnicodeError as error:
                            raise Unavailable('unsupported_encoding') from error
                        offset = int(values.get('offset', 0))
                        context['page'] = {'rows': [], 'excerpt': text[offset:offset + 25000],
                            'excerpt_complete': offset + 25000 >= len(text), 'total': len(text),
                            'offset': offset, 'previous': max(0, offset - 25000) if offset else None,
                            'next': offset + 25000 if offset + 25000 < len(text) else None, 'parent': None}
                        context['notice'] = 'Testo originale; confini dei record non indicizzati. Ricerca strutturata non disponibile.'
            except (Unavailable, OSError, UnicodeError) as error:
                if values.get('download'):
                    raise Failure(404, 'edition_unavailable') from error
                notices = {'preview_capacity_exceeded': 'Originale oltre la capacità di lettura di 8 MiB: nessun troncamento o recupero live.',
                           'integrity_failure': 'Hash o dimensione diversi dal manifest: originale non mostrato e nessuna riparazione automatica.',
                           'invalid_pointer': 'Percorso strutturale non disponibile: torna al livello precedente.',
                           'missing_original': 'Originale conservato non disponibile. Nessun recupero live eseguito.',
                           'unsupported_encoding': 'Codifica non supportata per l’anteprima; i byte originali restano nel download.'}
                context['notice'] = notices.get(str(error), 'Materiale o manifest non disponibile. Nessun recupero live eseguito.')
        return person, context, None


@router.get('')
async def catalogue(request: Request):
    """Open an authenticated catalogue with no implicit source selection or access."""
    person, context, _ = await run_in_threadpool(inspect, request, session(request), {})
    return moderation(request).render(request, 'native_catalogue.html', person, **context)


@router.post('')
async def browse(request: Request):
    """Keep search terms in protected form bodies, using existing Origin/token checks."""
    module = moderation(request)
    raw = await bounded_bytes(request, 64 * 1024)
    try:
        values = {key: items[-1] for key, items in parse_qs(raw.decode('utf-8')).items()}
        module.check_post(request, values)
    except UnicodeError as error:
        raise Failure(422, 'invalid_request') from error
    except HTTPException as error:
        raise Failure(error.status_code, 'invalid_form_token') from error
    if (values.keys() - {'capture', 'artifact', 'pointer', 'offset', 'search', 'download', 'form_token'}
            or len(values.get('offset', '0')) > 8
            or not values.get('offset', '0').isdecimal() or int(values.get('offset', 0)) > 10000000
            or len(values.get('search', '')) > 500 or len(values.get('pointer', '')) > 4000):
        raise Failure(422, 'invalid_request')
    person, context, raw = await run_in_threadpool(inspect, request, session(request), values)
    if raw is not None:
        return Response(raw, media_type='application/octet-stream',
            headers={'Content-Disposition': 'attachment; filename="originale.bin"'})
    return module.render(request, 'native_catalogue.html', person, **context)
