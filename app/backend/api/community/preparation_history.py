"""Private B104 history transport with exact origins and one authorized writer.

History owns bounded gateway calls and display-only values. LocalSessions owns
identity/transactions; C owns history/recovery presentation. No schema, provider,
publication, inferred civic certainty or raw source dossier is introduced here.
"""
import json
from uuid import UUID

from fastapi import APIRouter, Query, Request
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from .library import Library, LibraryFailure
from .preparations import BASE, LibraryRoute
from .preparation_sites import display_facts


GEOGRAPHIC_TEXT = (('state','Stato della scelta'),('latitude','Latitudine'),
    ('longitude','Longitudine'),('precision','Precisione'),('method','Metodo'),
    ('directions','Indicazioni'),('banner','Avviso'),('decision_id','Scelta di origine'),
    ('review_id','Riesame di origine'),('verification_id','Verifica originaria: solo riferimento'))


def display_value(field, present, value):
    """Describe allowed field facts as text, keeping absence, null and empty distinct."""
    if not present:
        return 'Assente'
    if value is None:
        return 'Valore nullo'
    if value == []:
        return 'Elenco vuoto'
    if isinstance(value, bool):
        return 'Sì' if value else 'No'
    if isinstance(value, (str, int, float)):
        return str(value)
    if field.endswith('/geography') and isinstance(value, dict):
        if value.get('availability') != 'available':
            return 'Riferimenti geografici esatti non disponibili'
        lines=['Origine storica da riesaminare; nessuna verifica viene copiata.']
        lines.extend(label+': '+str(value[key]) for key,label in GEOGRAPHIC_TEXT
                     if value.get(key) is not None)
        return '\n'.join(lines)
    if isinstance(value,list) and all(isinstance(row,(str,int,float,bool)) for row in value):
        return '\n'.join(str(row) for row in value)
    kind=field.rsplit('/',1)[-1]
    safe=display_facts({kind:value}).get(kind)
    # Unknown structured data is not a route to editorial payloads or dossiers.
    if safe is None:
        return 'Dato strutturato non disponibile nella presentazione'
    if safe == []:
        return 'Elenco vuoto'
    return json.dumps(safe, ensure_ascii=False, indent=2)


def field_heading(label, site_label):
    """Remove only an exact already-rendered site suffix; never guess a site identity."""
    label=label or 'Campo'
    if site_label:
        for separator in (' · ', ': '):
            suffix=separator+site_label
            if label.endswith(suffix):
                return label[:-len(suffix)]
    return label


def fields_view(value):
    """Offer server-owned opaque keys and display text without transporting raw values."""
    fields=value['fields']
    labels={row['binding_id']:row.get('value','') for key,row in fields.items()
            if key.endswith('/address') and row.get('binding_id')}
    result={}
    for key,row in fields.items():
        geographic_unavailable=key.endswith('/geography') and (row.get('value') or {}).get('availability')!='available'
        recoverable=row.get('recoverable',True) is True and not geographic_unavailable
        result[key]={'key':key,'label':field_heading(row.get('label'),labels.get(row.get('binding_id'),'')),
            'site_label':labels.get(row.get('binding_id'),''),'present':row.get('present') is True,
            'text':display_value(key,row.get('present') is True,row.get('value')),
            'recoverable':recoverable,'reason':'' if recoverable else
                'Riferimenti geografici non disponibili' if geographic_unavailable else 'Campo non recuperabile separatamente',
            'dependencies':row.get('dependencies',[])}
    return result


def changes_view(changes, site_labels=None):
    """Strip comparison values to plain display text; only the kernel computes changes."""
    site_labels=site_labels or {}
    def site_label(row):
        """Use B's owned key namespace to name only the exact authorized binding."""
        return site_labels.get(row['key'].split('/')[1],'') if row['key'].startswith('site/') else ''
    return [{'key':row['key'],'label':field_heading(row.get('label'),site_label(row)),
        'site_label':site_label(row),
        'before':{'present':row['before'].get('present') is True,
                  'text':display_value(row['key'],row['before'].get('present') is True,row['before'].get('value'))},
        'after':{'present':row['after'].get('present') is True,
                 'text':display_value(row['key'],row['after'].get('present') is True,row['after'].get('value'))},
        'geographic_reassessment_required':row.get('geographic_reassessment_required') is True}
        for row in changes]


def preview_view(value):
    """Keep the authoritative preview IDs, expiry and permitted origin references."""
    return {**{key:value[key] for key in ('schema_version','preview_id','digest',
        'current_version_id','valid','expires_at','message')},
        'changes':changes_view(value['changes']),
        'origins':value['origins'],
        'dependencies':[{'code':row['code'],'message':row.get('message','')}
                        for row in value['dependencies']]}


class History(Library):
    """Use exactly one verified transaction for each bounded history operation."""

    @staticmethod
    def installed(db):
        """Missing104 is unavailable, never an empty fabricated version list."""
        return db.execute("SELECT to_regprocedure('editorial.list_preparation_item_versions(uuid,uuid,integer,integer)') IS NOT NULL").fetchone()[0]

    def checked(self, action, limit=50):
        """Fail closed before invoking any missing history operation."""
        def execute(db):
            if not self.installed(db):
                raise LibraryFailure(503, 'history_unavailable')
            return self.bounded(action(db),limit)
        return self.run(execute)

    def versions(self, preparation, item, offset=0, limit=50):
        """Read the current fence, first history page and current keys in the same RR."""
        offset,limit=self.page(offset,limit)
        def read(db):
            """Keep exact current keys and bounded metadata in one verified snapshot."""
            value=db.execute('SELECT editorial.list_preparation_item_versions(%s,%s,%s,%s)',
                (preparation,item,offset,limit)).fetchone()[0]
            current=db.execute('SELECT editorial.read_preparation_item(%s,%s,NULL)',(preparation,item)).fetchone()[0]
            descriptor=db.execute('SELECT editorial.preparation_descriptor(%s)',(preparation,)).fetchone()[0]
            fields=db.execute('SELECT editorial.preparation_version_fields(%s,%s,%s)',
                (preparation,item,value['current_version_id'])).fetchone()[0]
            caps=descriptor['capabilities']
            return {**value,'fields':fields_view(fields),'recovery_available':
                current.get('item_state','active')=='active' and descriptor['state']=='working'
                and caps['edit']['available'] and caps['restore']['granted']}
        return self.checked(read,limit)

    def version(self, preparation, item, version):
        """Read only an exact same-item version, its allowed fields and authorized lineage."""
        def read(db):
            """Resolve the same exact source before every display/provenance read."""
            snapshot=db.execute('SELECT editorial.read_preparation_item(%s,%s,%s)',(preparation,item,version)).fetchone()[0]
            fields=db.execute('SELECT editorial.preparation_version_fields(%s,%s,%s)',(preparation,item,version)).fetchone()[0]
            lineage=db.execute('SELECT editorial.read_preparation_item_lineage(%s,%s,%s)',(preparation,item,version)).fetchone()[0]
            origins=db.execute('SELECT editorial.read_preparation_recovery_origins(%s,%s,%s)',(preparation,item,version)).fetchone()[0]
            return {'schema_version':1,'version_id':snapshot['item_version_id'],
                'version':snapshot['version'],'fields':fields_view(fields),'lineage':lineage,'origins':origins}
        return self.checked(read)

    def compare(self, preparation, item, left, right):
        """Return the kernel diff for two exact authorized versions, not a client diff."""
        def read(db):
            """Compare only kernel-authorized same-item fields."""
            value=db.execute('SELECT editorial.compare_preparation_item_versions(%s,%s,%s,%s)',
                (preparation,item,left,right)).fetchone()[0]
            labels={}
            if any(row['key'].startswith('site/') for row in value['changes']):
                for version in (left,right):
                    sites=db.execute('SELECT editorial.read_preparation_sites(%s,%s,%s)',
                        (preparation,item,version)).fetchone()[0]
                    labels.update({row['binding_id']:row.get('address') or '' for row in sites['sites']})
            return {**value,'changes':changes_view(value['changes'],labels)}
        return self.checked(read)

    @staticmethod
    def detachment_available(db):
        """Let B118 own current-impact validation and replay of older durable receipts."""
        return db.execute("SELECT to_regprocedure('editorial.recovery_detachment_current(uuid,uuid,uuid,jsonb,jsonb,jsonb)') IS NOT NULL").fetchone()[0]

    @staticmethod
    def guarded_preview(db, preparation, item, value):
        """Keep the known G06 root detachment gap unavailable rather than infer consent."""
        view=preview_view(value)
        geographic=any(origin['key'].endswith(('/address','/geography')) for origin in value['origins'])
        geographic=geographic or any(row['key'].endswith('/included') and
            row['before'].get('present') is not True and row['after'].get('present') is True for row in value['changes'])
        if geographic and not History.detachment_available(db):
            snapshot=db.execute('SELECT editorial.read_preparation_item(%s,%s,%s)',
                (preparation,item,value['current_version_id'])).fetchone()[0]
            if snapshot.get('source_key') is not None and not any(row['code']=='root_geographic_detachment' for row in value['dependencies']):
                view['valid']=False
                view['message']='Il recupero geografico originale richiede un’anteprima esplicita del distacco, non ancora disponibile.'
                view['dependencies'].append({'code':'geographic_detachment_preview_unavailable','message':view['message']})
        return view

    def prepare(self, preparation, item, current, selection, request_key):
        """Retain one explicit server preview; this POST does not save a work version."""
        return self.checked(lambda db:self.guarded_preview(db,preparation,item,db.execute(
            'SELECT editorial.prepare_preparation_recovery(%s,%s,%s,%s,%s)',
            (preparation,item,current,Jsonb(selection),request_key)).fetchone()[0]))

    def preview(self, preparation, item, preview):
        """Read the same retained preview with current capability, head and expiry guards."""
        return self.checked(lambda db:self.guarded_preview(db,preparation,item,db.execute(
            'SELECT editorial.read_preparation_recovery_preview(%s,%s,%s)',
            (preparation,item,preview)).fetchone()[0]))

    def confirm(self, preparation, item, current, preview, digest, reason, request_key):
        """Call the sole kernel writer once; durable receipt replay precedes new commits."""
        def write(db):
            """Reject the known unavailable root path before any writer invocation."""
            if self.detachment_available(db):
                return db.execute('SELECT editorial.confirm_preparation_recovery(%s,%s,%s,%s,%s,%s,%s)',
                    (preparation,item,current,preview,digest,reason,request_key)).fetchone()[0]
            raw=db.execute('SELECT editorial.read_preparation_recovery_preview(%s,%s,%s)',
                (preparation,item,preview)).fetchone()[0]
            view=self.guarded_preview(db,preparation,item,raw)
            if any(row['code']=='geographic_detachment_preview_unavailable' for row in view['dependencies']):
                raise LibraryFailure(503,'context_unavailable')
            return db.execute('SELECT editorial.confirm_preparation_recovery(%s,%s,%s,%s,%s,%s,%s)',
                (preparation,item,current,preview,digest,reason,request_key)).fetchone()[0]
        return self.checked(write)


async def history_body(request, keys):
    """Bound and close private payloads without reflecting malformed values."""
    raw=bytearray()
    async for part in request.stream():
        raw.extend(part)
        if len(raw)>524288:
            raise LibraryFailure(413,'page_too_large')
    try:value=json.loads(raw)
    except (ValueError,UnicodeDecodeError):raise LibraryFailure(422,'invalid_request') from None
    if not isinstance(value,dict) or set(value)!=set(keys):
        raise LibraryFailure(422,'invalid_request')
    return value


def mount_history(application, sessions):
    """Opt in to the approved private version namespace on the existing local owner."""
    if callable(getattr(application.state,'preparation_history_bootstrap',None)):
        raise ValueError('history routes already mounted')
    router=APIRouter(route_class=LibraryRoute)
    prefix=BASE+'/{preparation}/schede/{item}/versioni'
    def provider(request, preparation, item, mutation=False):
        """Reuse B101 for this exact private history operation and scope."""
        return History(sessions.transactions(request,mutation=mutation,preparation_id=preparation,
            item_id=item,purpose='library',repeatable_read=not mutation))
    def bootstrap(request, preparation, item, version=None):
        """Advertise only a real mounted schema; no operation runs on page opening."""
        def read(db):
            """Read availability and the current fence within the verified RR."""
            if not History.installed(db):return {'available':False,'reason':'history_unavailable'}
            current=db.execute('SELECT editorial.read_preparation_item(%s,%s,NULL)',(preparation,item)).fetchone()[0]
            return {'available':True,'preparation_id':str(preparation),'item_id':str(item),
                'current_version_id':current['item_version_id'],'selected_version_id':str(version) if version else None,
                'base_url':f'{BASE}/{preparation}/schede/{item}/versioni'}
        return provider(request,preparation,item).run(read)

    @router.get(prefix)
    def versions(request:Request,preparation:UUID,item:UUID,offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=200)):
        """List one bounded authorized history page and current recovery keys."""
        return provider(request,preparation,item).versions(preparation,item,offset,limit)

    @router.get(prefix+'/confronto')
    def compare(request:Request,preparation:UUID,item:UUID,left:UUID,right:UUID):
        """Compare only two explicit same-item origins in a read transaction."""
        return provider(request,preparation,item).compare(preparation,item,left,right)

    @router.post(prefix+'/anteprima')
    async def prepare(request:Request,preparation:UUID,item:UUID):
        """Create one explicit immutable preview, never a work version."""
        data=await history_body(request,('current_version_id','selection','request_key'))
        if not isinstance(data['selection'],dict):raise LibraryFailure(422,'invalid_request')
        current,key=Library.identifier(data['current_version_id']),Library.identifier(data['request_key'])
        return await run_in_threadpool(provider(request,preparation,item,True).prepare,
            preparation,item,current,data['selection'],key)

    @router.get(prefix+'/anteprima/{preview}')
    def preview(request:Request,preparation:UUID,item:UUID,preview:UUID):
        """Read the retained preview without renewing expiry or creating another."""
        return provider(request,preparation,item).preview(preparation,item,preview)

    @router.post(prefix+'/conferma')
    async def confirm(request:Request,preparation:UUID,item:UUID):
        """Validate the closed confirmation before the single kernel writer."""
        data=await history_body(request,('current_version_id','preview_id','digest','reason','request_key'))
        if not isinstance(data['reason'],str) or not 1<=len(data['reason'].strip())<=1000:
            raise LibraryFailure(422,'invalid_request')
        if not isinstance(data['digest'],str) or len(data['digest'])!=64 or any(c not in '0123456789abcdef' for c in data['digest']):
            raise LibraryFailure(422,'invalid_request')
        current,preview,key=(Library.identifier(data[k]) for k in ('current_version_id','preview_id','request_key'))
        return await run_in_threadpool(provider(request,preparation,item,True).confirm,
            preparation,item,current,preview,data['digest'],data['reason'],key)

    @router.get(prefix+'/{version}')
    def version(request:Request,preparation:UUID,item:UUID,version:UUID):
        """Fetch exact historical display values, lineage and recovery origins."""
        return provider(request,preparation,item).version(preparation,item,version)

    application.state.preparation_history_bootstrap=bootstrap
    application.include_router(router)
