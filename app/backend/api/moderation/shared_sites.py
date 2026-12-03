"""Preview affected offers and explicitly correct a shared site's address and pin."""
from hashlib import sha256
import json
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from . import places
from .desk import Refused
from .router import moderation, signed_in
from .service import Moderation, PATH

router = APIRouter()


def snapshot(connection, site):
    """Load site heads, complete current address body and stable affected service identities."""
    heads = places.heads(connection, str(site))
    body = connection.execute('SELECT editorial.revision_body(%s) AS body', (heads['working'],)).fetchone()['body']
    impact = connection.execute('SELECT editorial.site_impact(%s) AS impact', (site,)).fetchone()['impact']
    digest = sha256(json.dumps([heads, impact], sort_keys=True).encode()).hexdigest()
    return heads, body, impact, digest


@router.get('/sedi/{site}/correggi')
def preview(request: Request, site: UUID, module: Moderation = Depends(moderation)):
    """Show current addresses and the working or published offers affected at release."""
    signed_in(request, module)
    with module.desk.acting(module.session_hash(request)) as (connection, person):
        _, body, impact, digest = snapshot(connection, site)
        names = connection.execute(
            """SELECT s.entity_id::text AS id,n.original_text AS name FROM data.service_revisions s
            LEFT JOIN i18n.content_units n ON n.content_id=s.name_content_id
            WHERE s.revision_id=ANY(%s::uuid[])""",
            ([offer['working_revision'] or offer['public_revision'] for offer in impact],)).fetchall()
        return module.render(request, 'shared_site.html', person, site=site, body=body, names=names, digest=digest)


@router.post('/sedi/{site}/correggi')
async def correct(request: Request, site: UUID, module: Moderation = Depends(moderation)):
    """Recheck the exact preview before saving the revised site and explicit pin precision."""
    form = await module.form(request)
    module.check_post(request, form)

    def operation():
        """Write the site correction and its verification in one verified transaction."""
        if form.get('scope') != 'shared':
            raise HTTPException(422, 'site_scope_required')
        try:
            with module.desk.acting(module.session_hash(request)) as (connection, _):
                heads, body, impact, digest = snapshot(connection, site)
                if digest != form.get('preview'):
                    raise HTTPException(409, 'site_impact_changed')
                fields = places.location_values(form)
                if not all(k in fields for k in ('street', 'locality', 'latitude', 'longitude')):
                    raise HTTPException(422, 'address_and_point_required')
                precision = form.get('location_precision')
                if precision not in ('approximate', 'civic'):
                    raise HTTPException(422, 'invalid_position_verification')
                addresses = body.get('addresses', [])
                selected = next((a for a in addresses if a['component_id'] == form.get('address')), None)
                if selected is None:
                    if addresses:
                        raise HTTPException(422, 'address_required')
                    selected = {'address_kind': 'physical'}
                    addresses.append(selected)
                town = ' '.join(filter(None, (selected.get('postal_code'), fields['locality'])))
                selected.update(formatted=f"{fields['street']}, {town}", line1=fields['street'],
                                locality=fields['locality'], normalization_state='raw')
                selected.setdefault('country_code', 'IT')
                changes = {'addresses': addresses, 'latitude': fields['latitude'], 'longitude': fields['longitude'],
                           'coordinate_state': 'known' if precision == 'civic' else 'uncertain'}
                reason = form.get('reason', '').strip()
                if not 1 <= len(reason) <= 1000:
                    raise HTTPException(422, 'reason_required')
                revision = connection.execute(
                    'SELECT editorial.correct_shared_site(%s,%s,%s,%s,%s,%s) AS revision',
                    (site, heads['working'], heads['public'], Jsonb(impact), Jsonb(changes), reason)).fetchone()['revision']
                connection.execute(
                    '''SELECT editorial.verify_position(revision_id,component_id,%s,'manual',%s)
                       FROM data.addresses WHERE revision_id=%s AND (%s::uuid IS NULL OR component_id=%s)''',
                    (precision, reason, revision, selected.get('component_id'), selected.get('component_id')))
        except Refused as error:
            raise HTTPException(409 if error.code in ('stale_base', 'site_impact_changed') else 422, error.code) from None
        return RedirectResponse(f'{PATH}/sedi/{site}/correggi?salvata=1', status_code=303)

    return await run_in_threadpool(operation)
