"""Keep private report acts separate from item recovery and publication writers."""
import json
from uuid import UUID
from urllib.parse import urlsplit

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from .catalogue_routes import CatalogueRoute
from .library import Library, LibraryFailure
from .preparation_history import field_heading
from .private_reports import BASE, PAGE

KINDS={'data':'Dati della scheda','location':'Posizione o indirizzo','hours':'Orari','contacts':'Contatti','other':'Altro'}
PRIORITIES={'low':'Bassa','normal':'Normale','high':'Alta'}
STATES={'received':'Da classificare','open':'Aperta','in_progress':'In carico','resolved':'Risolta','dismissed':'Archiviata'}
OPEN_STATES={'received','open','in_progress'}
ACTIONS={'classify':'Classifica o aggiorna priorità','take':'Prendi in carico','release':'Rilascia la presa in carico','resolve':'Risolvi','dismiss':'Archivia','reopen':'Riapri'}

MAP_KINDS={'card_error':'Errore nei dati della scheda','ceased':'Servizio cessato o sospeso','moved':'Sede trasferita',
           'duplicate':'Scheda duplicata','wrong_site':'Associazione con una sede errata','technical':'Problema tecnico della mappa'}
ENTRY_OUTCOMES={'pending':'Da valutare','accepted':'Proposta accolta','rejected':'Proposta non accolta','needs_information':'Informazioni da integrare'}
# Library's byte guard uses 512 KiB per 50 units. A grouped report has at most
# 32 entries/five recent acts plus the existing bounded overall history: cap4MiB.
CONTEXTUAL_DETAIL_UNITS=400


class ReportManagement(Library):
    """Use the existing B101 transaction; no new identity, permission or item writer."""
    @staticmethod
    def installed(db):
        """Absence of119 preserves the independent114 path and its own receipts."""
        return db.execute("SELECT to_regprocedure('editorial.manage_private_report(uuid,uuid,integer,text,jsonb,uuid,text,uuid)') IS NOT NULL").fetchone()[0]

    def checked(self, action, limit=50):
        """Refuse explicit management operations if their provider is missing."""
        def execute(db):
            """Keep installation and operation in the same verified transaction."""
            if not self.installed(db):raise LibraryFailure(503,'report_management_unavailable')
            value=action(db)
            return Library.bounded(value,CONTEXTUAL_DETAIL_UNITS if value.get('contextual') is not None else limit)
        return self.run(execute)

    @staticmethod
    def targets_in(db, preparation, item, viewed):
        """Offer only labels/opaque keys and bindings belonging to the viewed version."""
        fields=db.execute('SELECT editorial.preparation_version_fields(%s,%s,%s)',(preparation,item,viewed)).fetchone()[0]['fields']
        sites=db.execute('SELECT editorial.read_preparation_sites(%s,%s,%s)',(preparation,item,viewed)).fetchone()[0]['sites']
        labels={site['binding_id']:site.get('address') or '' for site in sites}
        return {'fields':[{'key':'item','label':'Scheda intera','binding_id':None,'site_label':''}]+[
            {'key':key,'label':field_heading(row.get('label'),labels.get(row.get('binding_id'),'')),
             'binding_id':row.get('binding_id'),'site_label':labels.get(row.get('binding_id'),'')} for key,row in fields.items()],
            'sites':[{'binding_id':site['binding_id'],'label':site.get('label') or site.get('address') or 'Sede','address':site.get('address') or ''} for site in sites],
            'kinds':KINDS,'priorities':PRIORITIES}

    def targets(self, preparation, item, viewed):
        """Read exact field/site choices without creating a report or event."""
        return self.checked(lambda db:self.targets_in(db,preparation,item,viewed))

    def submit(self, preparation, item, viewed, message, classification, key):
        """Retain original text plus its explicit initial classification once."""
        return self.checked(lambda db:db.execute('SELECT editorial.submit_classified_private_report(%s,%s,%s,%s,%s,%s)',
            (preparation,item,viewed,message,Jsonb(classification),key)).fetchone()[0])

    @staticmethod
    def contextual_installed(db):
        """Detect the optional additive contract without installing it on older targets."""
        return db.execute("SELECT to_regprocedure('editorial.submit_contextual_private_report(uuid,uuid,uuid,jsonb,uuid)') IS NOT NULL").fetchone()[0]

    def contextual(self, action, limit=50):
        """Keep optional installation and the operation within one existing verified scope."""
        def execute(db):
            """An absent124 never silently falls back to single-field submission."""
            if not self.contextual_installed(db):raise LibraryFailure(503,'contextual_reports_unavailable')
            return action(db)
        return self.checked(execute,limit)

    def map_targets(self, preparation, item, viewed, binding):
        """Read exact effective fields and current send capability without a write."""
        def read(db):
            """Keep target revision and capability assessment in the same transaction."""
            value=db.execute('SELECT editorial.map_report_targets(%s,%s,%s,%s)',(preparation,item,viewed,binding)).fetchone()[0]
            descriptor=db.execute('SELECT editorial.preparation_descriptor(%s)',(preparation,)).fetchone()[0]
            return {**value,'can_submit':descriptor['state']=='working' and descriptor['capabilities']['edit']['available'],'kinds':MAP_KINDS}
        return self.contextual(read)

    def submit_contextual(self, preparation, item, viewed, payload, key):
        """Create exactly one original queue item and its coherent multi-field receipt."""
        return self.contextual(lambda db:db.execute('SELECT editorial.submit_contextual_private_report(%s,%s,%s,%s,%s)',
            (preparation,item,viewed,Jsonb(payload),key)).fetchone()[0])

    def detail(self, preparation, report, offset=0, limit=50):
        """Return old/new originals and bounded report/entry history from the same queue."""
        def read(db):
            """Select only the reviewed optional reader, preserving119 when absent."""
            function='read_contextual_private_report' if self.contextual_installed(db) else 'read_private_report_management'
            value=db.execute(f'SELECT editorial.{function}(%s,%s,%s,%s)',(preparation,report,offset,limit)).fetchone()[0]
            if value.get('contextual'):
                value['contextual']['kind_label']=MAP_KINDS.get(value['contextual']['kind'],'Segnalazione sulla scheda')
                for entry in value['contextual']['entries']:
                    url=entry.get('source_url','')
                    try:
                        parsed=urlsplit(url)
                        entry['source_href']=url if parsed.scheme in ('http','https') and parsed.hostname and not parsed.username and not parsed.password else None
                    except ValueError:entry['source_href']=None
                    entry['current']['outcome_label']=ENTRY_OUTCOMES.get(entry['current']['outcome'],'Da valutare')
                    for event in entry.get('history',[]):event['outcome_label']=ENTRY_OUTCOMES.get(event['outcome'],'Da valutare')
            return value
        return self.checked(read,limit)

    def entry_history(self, preparation, report, entry, offset, limit):
        """Page one authorized immutable entry history without loading every other entry."""
        def read(db):
            """Keep readable labels with the exact returned acts."""
            value=db.execute('SELECT editorial.list_private_report_entry_events(%s,%s,%s,%s,%s)',(preparation,report,entry,offset,limit)).fetchone()[0]
            for row in value['items']:row['outcome_label']=ENTRY_OUTCOMES.get(row['outcome'],'Da valutare')
            return value
        return self.contextual(read,limit)

    def decide_entry(self, preparation, report, entry, expected, outcome, reason, key):
        """Append an entry-local moderation act; do not call any service/public writer."""
        return self.contextual(lambda db:db.execute('SELECT editorial.decide_private_report_entry(%s,%s,%s,%s,%s,%s,%s)',
            (preparation,report,entry,expected,outcome,reason,key)).fetchone()[0])

    def listing(self, preparation, item=None, offset=0, limit=50):
        """Add current workflow to114 summaries while preserving the original row."""
        def read(db):
            """Use the existing scoped queue and only the report's own latest state."""
            function='list_contextual_private_reports' if self.contextual_installed(db) else 'list_managed_private_reports'
            value=db.execute(f'SELECT editorial.{function}(%s,%s,%s,%s)',(preparation,item,offset,limit)).fetchone()[0]
            for row in value['items']:
                row['current']['state_label']=STATES.get(row['current']['state'],'Stato non disponibile')
                if row.get('contextual'):row['contextual']['kind_label']=MAP_KINDS.get(row['contextual']['kind'],'Segnalazione sulla scheda')
                row['management_href']=f'/community/preparazioni/{preparation}/segnalazioni/'+row['report_id']
            return value
        return self.checked(read,limit)

    def summary(self, preparation):
        """Open (received, open, in progress) and total reports, read through the scoped queue."""
        def read(db):
            total, open_, offset = 0, 0, 0
            while True:
                page = db.execute('SELECT editorial.list_managed_private_reports(%s,%s,%s,%s)', (preparation, None, offset, 200)).fetchone()[0]
                items = page['items']
                total += len(items)
                open_ += sum(row['current']['state'] in OPEN_STATES for row in items)
                offset += len(items)
                if not items or offset >= page.get('total', offset):
                    return {'open': open_, 'total': total}
        return self.checked(read)

    def manage(self, preparation, report, expected, action, classification, resolution, reason, key):
        """Call only the append-only report-event writer; never an item or public writer."""
        return self.checked(lambda db:db.execute('SELECT editorial.manage_private_report(%s,%s,%s,%s,%s,%s,%s,%s)',
            (preparation,report,expected,action,Jsonb(classification),resolution,reason,key)).fetchone()[0])


def classification_view(value):
    """Label retained classification facts without reinterpreting their viewed scope."""
    if not value:
        return None
    return {**value,'display_label':field_heading(value.get('field_label'),value.get('site_address','')),
            'kind_label':KINDS.get(value.get('kind'),'Tipologia non disponibile'),
            'priority_label':PRIORITIES.get(value.get('priority'),'Priorità non disponibile')}


async def report_body(request, keys, maximum=16384):
    """Bound each approved report protocol and close input keys before selecting a writer."""
    raw=bytearray()
    async for chunk in request.stream():
        if len(raw)+len(chunk)>maximum:raise LibraryFailure(413,'request_too_large')
        raw.extend(chunk)
    try:value=json.loads(raw)
    except (ValueError,TypeError):raise LibraryFailure(422,'invalid_request') from None
    if not isinstance(value,dict) or set(value)!=set(keys):raise LibraryFailure(422,'invalid_request')
    return value


def identifier(value):
    """Normalize an explicit UUID; no context or version fallback is permitted."""
    try:return UUID(str(value))
    except (ValueError,TypeError,AttributeError):raise LibraryFailure(422,'invalid_request') from None


def mount_report_management(application,sessions):
    """Opt in to119 transport and existing114 shell hooks, never auto-deploy a schema."""
    if not callable(getattr(application.state,'private_reports_render',None)):
        from .private_reports import mount_private_reports
        mount_private_reports(application,sessions)
    routes=APIRouter(route_class=CatalogueRoute)
    def provider(request,preparation,item=None,mutation=False):
        """Bind the exact request scope through B101; moderation adds its DB capability."""
        return ReportManagement(sessions.transactions(request,mutation=mutation,preparation_id=preparation,item_id=item,purpose='library'))
    def response(value):
        """Keep private messages, classifications, event history and receipts uncached."""
        return JSONResponse(value,headers={'Cache-Control':'no-store','X-EGI-Data-Status':'private-report-management'})
    def targets_hook(request,preparation,item,viewed):
        """Keep the old114 form when119 is absent; otherwise require exact targets."""
        current=provider(request,preparation,item)
        if not current.run(ReportManagement.installed):return None
        return current.targets(preparation,item,viewed)
    def list_hook(request,preparation,item,offset,limit):
        """Keep114's independent queue readable on older compositions."""
        current=provider(request,preparation,item)
        if not current.run(ReportManagement.installed):return None
        return current.listing(preparation,item,offset,limit)
    application.state.private_reports_targets=targets_hook
    application.state.private_reports_listing=list_hook

    @routes.get(BASE+'/campi-mappa')
    def map_targets(request:Request,preparation:UUID,item:UUID,version:UUID,binding:UUID|None=None):
        """Offer present/missing fields for exactly the selected Map card."""
        return response(provider(request,preparation,item).map_targets(preparation,item,version,binding))

    @routes.post(BASE+'/contestuali')
    async def contextual_submit(request:Request,preparation:UUID):
        """Preserve one explicit multi-field intent rather than fan out old submissions."""
        data=await report_body(request,('item_id','viewed_version_id','payload','request_key'),131072)
        if not isinstance(data['payload'],dict):raise LibraryFailure(422,'invalid_request')
        item,viewed,key=(identifier(data[name]) for name in ('item_id','viewed_version_id','request_key'))
        result=await run_in_threadpool(provider(request,preparation,item,True).submit_contextual,preparation,item,viewed,data['payload'],key)
        return response({**result,'management_href':f'/community/preparazioni/{preparation}/segnalazioni/'+result['report_id']})

    @routes.get(BASE+'/{report}/voci/{entry}/eventi')
    def entry_history(request:Request,preparation:UUID,report:UUID,entry:int,offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=100)):
        """Read one bounded entry history through the existing report permission boundary."""
        return response(provider(request,preparation).entry_history(preparation,report,entry,offset,limit))

    @routes.post(BASE+'/{report}/voci/{entry}/eventi')
    async def entry_decision(request:Request,preparation:UUID,report:UUID,entry:int):
        """Record an independent outcome without closing or editing the underlying card."""
        data=await report_body(request,('expected_event_seq','outcome','reason','request_key'))
        if type(data['expected_event_seq']) is not int or not 0<=data['expected_event_seq']<2147483647 or not isinstance(data['outcome'],str) or data['outcome'] not in ENTRY_OUTCOMES or not isinstance(data['reason'],str) or not 1<=len(data['reason'].strip())<=1000:
            raise LibraryFailure(422,'invalid_request')
        result=await run_in_threadpool(provider(request,preparation,mutation=True).decide_entry,preparation,report,entry,data['expected_event_seq'],data['outcome'],data['reason'],identifier(data['request_key']))
        return response(result)

    @routes.post(BASE+'/classificate')
    async def submit(request:Request,preparation:UUID):
        """Require explicit field/site, kind and priority with the actual viewed version."""
        data=await report_body(request,('item_id','viewed_version_id','message','classification','request_key'))
        if not isinstance(data['message'],str) or not 1<=len(data['message'].strip())<=2000 or not isinstance(data['classification'],dict):raise LibraryFailure(422,'invalid_request')
        item,viewed,key=(identifier(data[name]) for name in ('item_id','viewed_version_id','request_key'))
        result=await run_in_threadpool(provider(request,preparation,item,True).submit,preparation,item,viewed,data['message'],data['classification'],key)
        return response({**result,'management_href':f'/community/preparazioni/{preparation}/segnalazioni/'+result['report_id']})

    @routes.get(BASE+'/riepilogo')
    def summary(request:Request,preparation:UUID):
        """Count open and all reports of one preparation; declared before the report route."""
        return response(provider(request,preparation).summary(preparation))

    @routes.get(BASE+'/{report}')
    def detail(request:Request,preparation:UUID,report:UUID,offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=200)):
        """Expose only an authorized original and its own bounded report events."""
        return response(provider(request,preparation).detail(preparation,report,offset,limit))

    @routes.post(BASE+'/{report}/eventi')
    async def manage(request:Request,preparation:UUID,report:UUID):
        """Register one deliberate editorial act with report-local CAS and durable retry."""
        data=await report_body(request,('expected_event_seq','action','classification','resolution_version_id','reason','request_key'))
        if type(data['expected_event_seq']) is not int or not 0<=data['expected_event_seq']<2147483647 or not isinstance(data['action'],str) or data['action'] not in ACTIONS or not isinstance(data['classification'],dict) or not isinstance(data['reason'],str) or not 1<=len(data['reason'].strip())<=1000:raise LibraryFailure(422,'invalid_request')
        resolution=identifier(data['resolution_version_id']) if data['resolution_version_id'] is not None else None
        result=await run_in_threadpool(provider(request,preparation,mutation=True).manage,preparation,report,data['expected_event_seq'],data['action'],data['classification'],resolution,data['reason'],identifier(data['request_key']))
        return response(result)

    @routes.get(PAGE+'/{report}')
    def page(request:Request,preparation:UUID,report:UUID,offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=200)):
        """Render exact viewed targets and report decisions without an implicit action."""
        current=provider(request,preparation);value=current.detail(preparation,report,offset,limit)
        item=identifier(value['item_id']);viewed=identifier(value['viewed_version_id']);targets=current.targets(preparation,item,viewed)
        descriptor=current.descriptor(preparation);caps=descriptor['capabilities']
        can_manage=descriptor['state']=='working' and caps['edit']['available'] and caps['moderate']['available']
        from .preparation_history import History
        versions=History(sessions.transactions(request,preparation_id=preparation,item_id=item,purpose='library')).versions(preparation,item)
        for event in value['events']:
            event['state_label']=STATES[event['state']];event['action_label']=ACTIONS[event['action']]
            event['classification']=classification_view(event.get('classification'))
        value['current']['state_label']=STATES.get(value['current']['state'],'Stato non disponibile')
        value['current']['classification']=classification_view(value['current'].get('classification'))
        value['submitted_classification']=classification_view(value.get('submitted_classification'))
        render=application.state.private_reports_render
        return render(request,preparation,template='community/private-report-management.html',descriptor=descriptor,title=descriptor['title'],report=value,
            bootstrap={'preparation_id':str(preparation),'report_id':str(report),'item_id':str(item),'viewed_version_id':str(viewed),
              'event_seq':value['current']['event_seq'],'current':value['current'],'targets':targets,'actions':ACTIONS,'can_manage':can_manage,
              'entry_outcomes':ENTRY_OUTCOMES,'entry_path':f'/api/community/preparazioni/{preparation}/segnalazioni/{report}/voci',
              'event_path':f'/api/community/preparazioni/{preparation}/segnalazioni/{report}/eventi',
              'versions_path':f'/api/community/preparazioni/{preparation}/schede/{item}/versioni'},versions=versions,can_manage=can_manage)
    application.include_router(routes)
    return routes
