"""One-origin Community pages, including private recovered worksheet seeds."""
import hashlib
import json
import os
from pathlib import Path
import re
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from .local import connect

router = APIRouter()
SHEETS = """FROM editorial.catalogue_archives WHERE archive LIKE 'browser/%%'
            AND payload->>'origin'='http://localhost:4331'
            AND payload->>'key' LIKE 'egi-community-ai-connected-v1%%'
            AND payload->>'key' NOT LIKE '%%/legacy'"""


def page(request, template, **context):
    """Render a workspace using the same top navigation."""
    return request.app.state.resources.templates.TemplateResponse(request=request,
        name='community/'+template+'.html',context=context,headers={'Cache-Control':'no-store'})


@router.get('/community/organizzazioni')
def organizations(request: Request, q: str=''):
    """Read-only organization profiles, with services grouped by the retained name."""
    with connect() as db:
        records = db.execute("""SELECT summary->>'organization',source_key,
            coalesce(h.draft#>>'{edits,name}',summary->>'name'),summary->>'address',summary->'sources'
            FROM editorial.catalogue_cards JOIN editorial.catalogue_heads h USING(source_key)
            WHERE nullif(summary->>'organization','') IS NOT NULL
            AND strpos(lower(summary->>'organization'),lower(%s))>0 ORDER BY 1,3""",(q.strip(),)).fetchall()
    profiles = {}
    for name,key,title,address,sources in records:
        profile = profiles.setdefault(name,dict(services=[],sources=set(),initials=''.join(
            word[0] for word in re.findall(r'[^\W_]+',name)[:2]).upper()))
        profile['services'].append((key,title,address))
        profile['sources'].update(str(s) for s in sources or [])
    return page(request,'organizations',profiles=profiles,q=q)


@router.get('/community/inserimento')
def entry(request: Request,tipo: str='singolo'):
    """List each current worksheet once, preserving older versions in history."""
    with connect() as db:
        sheets = db.execute("""SELECT DISTINCT ON (payload->>'key') payload->>'key',digest,
            coalesce(nullif(payload#>>'{document,platformTitle}',''),nullif(payload#>>'{document,filename}',''),
            nullif(payload#>>'{document,title}',''),'Foglio'),jsonb_array_length(payload#>'{document,rows}')
            """+SHEETS+" ORDER BY 1,imported_at DESC").fetchall()
        categories = db.execute("""SELECT DISTINCT summary#>>'{category,label}' FROM editorial.catalogue_cards
            WHERE summary#>>'{category,label}' IS NOT NULL ORDER BY 1""").fetchall()
        drafts = db.execute("""SELECT payload#>'{document,drafts}' FROM editorial.catalogue_archives
            WHERE archive LIKE 'browser/%' AND payload->>'key'='egi-community-platform-demo-v1'
            ORDER BY imported_at DESC LIMIT 1""").fetchone()
    return page(request,'entry',sheets=sheets,categories=categories,tipo=tipo,drafts=(drafts and drafts[0]) or [])


@router.get('/community/foglio')
def sheet(request: Request):
    """Keep the editor on the Map origin."""
    return page(request,'sheet')


@router.get('/community/fogli/{fingerprint}')
def seed(fingerprint: str):
    """Seed only a missing IndexedDB worksheet, including its organization registry."""
    with connect() as db:
        doc = db.execute("SELECT payload->>'key',payload->'document' "+SHEETS+" AND digest=%s",(fingerprint,)).fetchone()
        if not doc:
            raise HTTPException(404)
        key,preparation = doc
        organizations = db.execute("""SELECT payload->'document' FROM editorial.catalogue_archives
            WHERE archive LIKE 'browser/%%' AND payload->>'key'=%s ORDER BY imported_at DESC LIMIT 1""",
            (key.replace('connected-v1','connected-organizations-v1'),)).fetchone()
    return JSONResponse(dict(key=key,preparation=preparation,organizations=organizations and organizations[0]),
                        headers={'Cache-Control':'no-store'})


@router.get('/community/foglio/criteri-helpinet')
def helpinet_criteria():
    """Expose just the checked worksheet companions to the local workspace."""
    path = os.environ.get('EGI_HELPINET_SOURCE')
    if not path:
        raise HTTPException(404)
    try:
        raw = Path(path).read_bytes()
    except OSError as exc:
        raise HTTPException(404) from exc
    digest = hashlib.sha256(raw).hexdigest()
    if digest != 'e2791774a32e401f152b16ba295c9be5d713de8dbe4c49e418e696a0f08aea0b':
        raise HTTPException(409)
    records = [dict(external_key=item['external_key'],flags=item['raw_payload']['criteri_accesso'],
                    details=item['raw_payload']['criteri_accesso_dettaglio']) for item in json.loads(raw)]
    return JSONResponse(dict(source='Helpinet',sha256=digest,records=records),
                        headers={'Cache-Control':'private, no-store'})
