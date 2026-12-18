"""Validate exact local review decisions and write native governance revisions."""
import hashlib
import json
from datetime import datetime, timezone
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb as J

from .catalogue import RUN, archive
from .local import connect
from .citations import retained
from .library import database_failure
from .structured import SECTIONS, broken_prestation_links, normalize_edits, phone_values, validate_section

router = APIRouter()


def baseline(row):
    """Match the displayed service fields without copying unrelated source notes."""
    detail = row.get('r2_detail',{})
    return dict(name=row['name'],description=detail.get('description') or row.get('description') or '',
                operational_status=row.get('operational_status','unknown'),address=row.get('place',{}).get('address',''),
                phones=phone_values(detail.get('contacts',[])),**{k:detail.get(k,[]) for k in SECTIONS})


def validate(before, values, concepts):
    """Preserve native legacy rows but validate every replacement and its references."""
    if set(values)!=set(before) or not values['name'].strip() or not isinstance(values['address'],str):
        raise ValueError('invalid_fields')
    edits = normalize_edits(before,values)
    for field in SECTIONS:
        if validate_section(field,edits[field],before[field]):
            raise ValueError('invalid_structured_'+field)
    terms = {(c['category'],c['label']) for c in concepts}
    for term in edits['prestations']:
        if term not in before['prestations'] and (term['category'],term['label']) not in terms:
            raise ValueError('invalid_structured_prestations')
    if broken_prestation_links(before,edits):
        raise ValueError('invalid_prestation_links')
    return edits


def check_decisions(db,key,decisions,before,edits,token,when):
    """Only attach citations when an exact proposal still matches its service."""
    if not decisions:
        return []
    pending = {fid:(f,d) for fid,f,d in db.execute(
        'SELECT finding,payload,decision FROM editorial.catalogue_queue WHERE source_key=%s',(key,))}
    links = []
    run = archive(db,RUN)
    for fid,decision in decisions.items():
        proposal,old = pending[fid]
        if old==decision:
            continue
        action = decision['action']
        if action not in ('accepted','amended','rejected','deferred','pending','resolved'):
            raise ValueError('invalid_decision')
        if action in ('amended','deferred','resolved') and not decision.get('note','').strip():
            raise ValueError('decision_note_required')
        if action not in ('accepted','amended'):
            continue
        if any(before.get(k)!=v for k,v in proposal['dependencies'].items()):
            raise ValueError('proposal_is_stale')
        option = next((o for o in proposal['options'] if o['option_id']==decision['option_id']),None)
        if not option:
            raise ValueError('unknown_option')
        for field,value in option['changes'].items():
            if edits[field]!=value and action=='accepted':
                raise ValueError('accepted_value_mismatch')
            for assertion in run['assertions'].values():
                ref = assertion['proposal']
                if (ref['id'],ref['option_id'],assertion['field'])==(fid,option['option_id'],field):
                    if edits[field]!=value and not retained(assertion,{**before,**option['changes']},edits):
                        continue
                    links.append(dict(assertion=assertion,assertion_id=assertion['assertion_id'],finding_id=fid,
                                      option_id=option['option_id'],decision_receipt=str(token),accepted_at=when,
                                      action=action,subject_service_id=key,active=True,status='accepted_value',integrity='verified'))
    return links


def save(db, data, *, recovered=None):
    """Lock the selected card, reject stale input, and keep retries idempotent."""
    key,token = data['service_id'],UUID(data['request_key'])
    reason = data.get('reason','Revisione Community')
    if not isinstance(reason,str) or not 1 <= len(reason.strip()) <= 2000:
        raise ValueError('invalid_reason')
    digest = hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()
    found = db.execute('SELECT service_id,original FROM editorial.catalogue_cards WHERE source_key=%s FOR UPDATE',(key,)).fetchone()
    if not found:
        raise HTTPException(404)
    sid,row = found
    replay = db.execute('SELECT version,request_hash FROM editorial.catalogue_versions WHERE receipt=%s',(token,)).fetchone()
    if replay:
        if replay[1]!=digest:
            raise ValueError('request_key_conflict')
        return dict(version=replay[0],receipt=token,service_id=key)
    version,prior,rev,published = db.execute("""SELECT h.version,h.draft,h.revision_id,p.revision_id
        FROM editorial.catalogue_heads h LEFT JOIN governance.published_heads p ON p.entity_id=%s
        WHERE h.source_key=%s""",(sid,key)).fetchone()
    if version!=data['expected_version']:
        raise ValueError('draft_version_conflict')
    before = {**baseline(row),**prior.get('edits',{})}
    edits = validate(before,data['edits'],archive(db,'metadata')['concepts'])
    when = datetime.now(timezone.utc).isoformat()
    decisions = {k:v for k,v in data['decisions'].items() if v['action']!='pending' or v.get('note') or
                 db.execute("SELECT 1 FROM editorial.catalogue_queue WHERE source_key=%s AND finding=%s AND decision->>'action'='deferred'",(key,k)).fetchone()}
    links = check_decisions(db,key,decisions,before,edits,token,when)
    links += [{**link,'active':link['active'] and retained(link['assertion'],before,edits)}
              for link in prior.get('provenance_links',[])]
    body = db.execute('SELECT editorial.revision_body(%s)',(rev,)).fetchone()[0]
    body.update({k:edits[k] for k in ('name','description','operational_status')})
    projected = db.execute('SELECT editorial.catalogue_fields(%s)',(J(edits),)).fetchone()[0]
    for field in ('contacts','schedules','costs'):
        if edits[field]!=before[field]:
            target = 'cost_state' if field=='costs' else field
            body[target]=projected[target]
    if edits['address']!=before['address']:
        if len(row.get('preview_places',[]))>1:
            raise ValueError('select_location')
        loc = db.execute('SELECT editorial.fork_address(%s,%s,%s)',(key,version,edits['address'])).fetchone()[0]
        body.pop('place',None)
        if loc:
            body['place']=dict(location_id=str(loc))
    new_rev = db.execute("SELECT governance.save_revision('service',%s,%s,%s,%s,%s)",
                         (sid,rev,published,J(body),reason)).fetchone()[0]
    event = dict(label='Bozza salvata · '+data['review'],time=when,receipt=str(token),reason=reason,
                 changes={k:dict(before=v,after=edits[k]) for k,v in before.items() if v!=edits[k]})
    draft = dict(edits=edits,review=data['review'],history=[*prior.get('history',[]),event],provenance_links=links)
    if recovered:
        draft['recovery_archive'] = recovered['archive']
        draft['history'] = [dict(e,label='Prototipo · '+e['label']) for e in recovered['history']] + [event]
        event['label'] = 'Bozza recuperata · pubblicazione da rivalutare'
    job = db.execute("SELECT j.location_id FROM editorial.catalogue_jobs j JOIN data.service_places sp USING(location_id) WHERE j.source_key=%s AND sp.revision_id=%s",(key,new_rev)).fetchone()
    if job:
        draft['address_id']=str(job[0])
    number = db.execute('SELECT editorial.catalogue_record(%s,%s,%s,%s,%s,%s,%s)',
                        (key,version,new_rev,J(draft),token,digest,J(decisions))).fetchone()[0]
    return dict(version=number,service_id=key,receipt=token)


@router.post('/api/queue/draft')
def draft(data: dict):
    """Keep the original draft intact on validation or concurrency failure."""
    try:
        with connect() as db:
            return save(db,data)
    except ValueError as exc:
        known = {'request_key_conflict','draft_version_conflict','proposal_is_stale','decision_note_required',
            'invalid_fields','invalid_decision','unknown_option','accepted_value_mismatch','select_location',
            'invalid_reason','invalid_prestation_links','conflicting_phone_projection',
            *('invalid_structured_'+section for section in SECTIONS)}
        code = str(exc) if str(exc) in known else 'invalid_request'
        status = 409 if code in ('request_key_conflict','draft_version_conflict','proposal_is_stale') else 422
        return JSONResponse({'error':code},status_code=status)
    except psycopg.Error as error:
        failure = database_failure(error)
        return JSONResponse({'error':failure.code},status_code=failure.status)
    except (TypeError,KeyError,AttributeError):
        return JSONResponse({'error':'invalid_request'},status_code=422)
