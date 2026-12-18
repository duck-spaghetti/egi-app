"""Read context.v1 and bounded live catalogue data in one verified RR operation.

CatalogueReads owns context resolution, SQL snapshot/error boundaries and safe
row actions. It accepts a session transaction callback; it owns no connection,
identity, publication policy, presentation, or persistent browser state.
"""
from copy import deepcopy
from urllib.parse import quote
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from .library import Library, LibraryFailure


class CatalogueReads:
    """Keep every response coherent without holding transactions between requests."""

    def __init__(self, transactions, default_preparation, *, reports=False):
        """Use only the composition's already verified RR transaction callback."""
        self.transactions = transactions
        self.reports = reports
        self.default_preparation = UUID(str(default_preparation))

    def run(self, action):
        """Translate fixed read failures without leaking SQL or retained inputs."""
        try:
            with self.transactions() as db:
                return action(db)
        except LibraryFailure:
            raise
        except psycopg.Error as problem:
            if problem.sqlstate in ('40001', '23505', '55P03', '40P01'):
                raise LibraryFailure(409, 'catalogue_changed') from None
            if problem.sqlstate == 'P0002':
                raise LibraryFailure(404, 'context_not_found') from None
            if problem.sqlstate == '42501':
                code = problem.diag.message_primary
                if code in ('local_session_invalid', 'local_session_required', 'local_operator_required', 'library_actor_inactive'):
                    raise LibraryFailure(401, 'session_invalid') from None
                raise LibraryFailure(403, 'permission_denied') from None
            if problem.sqlstate in ('22023', '22P02', '23514'):
                raise LibraryFailure(422, 'invalid_request') from None
            if problem.sqlstate == '54000':
                raise LibraryFailure(413, 'page_too_large') from None
            raise LibraryFailure(503, 'context_unavailable') from None

    @staticmethod
    def vocabulary(mode, value):
        """Keep term identities usable on every axis and preserve typed CM namespaces."""
        result=deepcopy(value)
        for axis in ('categories','concepts','access','audiences','meal_times','course_levels'):
            for row in result.get(axis, []):
                if not isinstance(row.get('code'),str) and isinstance(row.get('term_id'),str):
                    row['code']=row['term_id']
                if axis=='concepts' and not row.get('key'):
                    row['key']=row.get('code')
                if mode=='trial' and axis=='access' and str(row.get('code','')).startswith('cm-condition/'):
                    aliases=row.get('original_codes',[])
                    raw_type=row['code'][len('cm-condition/'):]
                    safe_aliases=[item for item in aliases if isinstance(item,str)] if isinstance(aliases,list) else []
                    row['original_codes']=list(dict.fromkeys([*safe_aliases,raw_type]))
        return result

    @staticmethod
    def resolve(key):
        """Parse a registry context identity; the subsequent DB ACL grants access."""
        if key == 'published':
            return 'published', None
        if not isinstance(key, str):
            raise LibraryFailure(422, 'invalid_context')
        parts = key.split('/')
        if len(parts) != 2 or parts[0] not in ('trial', 'published'):
            raise LibraryFailure(422, 'invalid_context')
        try:
            preparation = UUID(parts[1])
        except (ValueError, TypeError, AttributeError):
            raise LibraryFailure(422, 'invalid_context') from None
        if parts[1] != str(preparation):
            raise LibraryFailure(422, 'invalid_context')
        return parts[0], preparation

    @staticmethod
    def action(mode, preparation, item=None, key=None):
        """Return a real authorized Community destination without inferring an owner."""
        href = '/community/preparazioni'
        label = 'Apri la biblioteca in Community'
        if preparation is not None:
            href += '/' + str(preparation)
            label = 'Apri la preparazione in Community'
            if mode == 'trial' and item is not None:
                href += '?item=' + str(UUID(str(item)))
                label = 'Apri in Community'
        if key is not None:
            href += ('&' if '?' in href else '?') + 'catalogue=' + quote(key, safe='')
        return {'key': 'open_community', 'available': True, 'href': href, 'label': label}

    @classmethod
    def snapshot(cls, db, key):
        """Resolve only current working map-capable registry entries, never archives."""
        mode, preparation = cls.resolve(key)
        if preparation is not None:
            descriptor = db.execute('SELECT editorial.preparation_descriptor(%s)', (preparation,)).fetchone()[0]
            if descriptor['state'] != 'working' or descriptor['binding_kind'] not in ('cm_catalogue', 'derived'):
                raise LibraryFailure(422, 'invalid_context')
        return db.execute('SELECT editorial.catalogue_snapshot(%s,%s)', (mode, preparation)).fetchone()[0]

    def contexts(self):
        """Offer authorized trial/public contexts and one separate archive-library list."""
        def read(db):
            preparations, offset = [], 0
            while True:
                page = db.execute('SELECT editorial.list_preparations(%s,200)', (offset,)).fetchone()[0]
                preparations.extend(page['items'])
                offset += len(page['items'])
                if offset >= page['total']:
                    break
                if not page['items']:
                    raise LibraryFailure(503, 'context_unavailable')
                Library.bounded(preparations)
            items, archives = [], []
            candidates = [('published', 'Catalogo pubblicato', None)]
            for descriptor in preparations:
                pid = descriptor['preparation_id']
                if descriptor['state'] != 'working' or descriptor['binding_kind'] not in ('cm_catalogue', 'derived'):
                    archives.append({'preparation_id': pid, 'label': descriptor['title'],
                                     'href': '/community/preparazioni/' + str(pid)})
                    continue
                candidates.extend([(f'trial/{pid}', 'Prova · ' + descriptor['title'], descriptor),
                                   (f'published/{pid}', 'Pubblicato · ' + descriptor['title'], descriptor)])
            for key, label, descriptor in candidates:
                current = self.snapshot(db, key)
                mode, pid = self.resolve(key)
                page = db.execute('SELECT editorial.catalogue_page(%s,%s,%s,\'{}\',0,1)',
                                  (mode, pid, Jsonb(current))).fetchone()[0]
                items.append({**current, 'available': True, 'label': label,
                    'scope_counts': page['result_counts'], 'scope_counts_revision': current['catalogue_revision'],
                    'capabilities': descriptor['capabilities'] if descriptor else {},
                    'actions': [self.action(mode, pid, key=key)]})
            default = 'trial/' + str(self.default_preparation)
            if not any(item['context_key'] == default for item in items):
                raise LibraryFailure(503, 'context_unavailable')
            return Library.bounded({'schema_version': 1, 'protocol': 'context.v1', 'items': items,
                'default_context_key': default, 'library_only_entries': archives})
        return self.run(read)

    @classmethod
    def row(cls, row, current):
        """Carry factual fields and a server-authorized action without raw evidence."""
        result = {**row, 'access_scope': 'local', 'catalogue_revision': current['catalogue_revision'],
                  'actions': [cls.action(current['mode'], current['preparation_id'], row['item_id'], current['context_key'])]}
        place = row.get('place') or {}
        result['places'] = row.get('places', [{**place, 'geography': row.get('geography')}] if place.get('id') else [])
        if current['mode']=='trial':
            for site in result['places']:
                action=cls.action('trial',current['preparation_id'],row['item_id'],current['context_key'])
                action['href']+='&binding='+str(UUID(str(site['binding_id'])))
                site['actions']=[action]
        return result

    def report_actions(self,db,rows,current):
        """Offer a real private report destination only when its scoped provider exists."""
        if not self.reports or current['mode']!='trial':return
        installed=db.execute("SELECT to_regprocedure('editorial.submit_private_item_report(uuid,uuid,uuid,text,uuid)') IS NOT NULL").fetchone()[0]
        if not installed:return
        descriptor=db.execute('SELECT editorial.preparation_descriptor(%s)',(current['preparation_id'],)).fetchone()[0]
        if not descriptor['capabilities']['edit']['available']:return
        for row in rows:
            href='/community/preparazioni/'+str(current['preparation_id'])+'/segnalazioni/nuova?item='+str(row['item_id'])+'&version='+str(row['item_version_id'])+'&catalogue='+quote(current['context_key'],safe='')
            row['actions'].append({'key':'report_error','available':True,'label':'Segnala un errore','href':href})

    @staticmethod
    def display_details(value):
        """Keep Map display components separate from the retained evidence dossier."""
        result = {key:value[key] for key in ('name','description','address','operational_status') if key in value}
        allowed = {'contacts': {'channel','value','display','owner','purpose','scope_ref'},
                   'prestations': {'label','category','code','prestation_id'},
                   'conditions': {'type','text','scope','scope_ref','combination','scope_uncertain'},
                   'costs': {'state','amount','currency','scope','scope_ref','text'},
                   'schedules': {'timezone','scope','text','scope_ref','prestation_refs','calendar_state','intervals','appointment_required','all_day','valid_from','valid_to','review_state'}}
        for key, keys in allowed.items():
            rows = value.get(key, [])
            if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                raise LibraryFailure(503, 'context_unavailable')
            result[key] = [{name:item for name,item in row.items() if name in keys} for row in rows]
        for schedule in result['schedules']:
            schedule['intervals'] = [{name:item for name,item in interval.items() if name in ('start','end','weekday','overnight')}
                                     for interval in schedule.get('intervals') or []]
        return result

    def evidence(self, key, expected, entry, viewed, binding=None, reference=None, language='it'):
        """Return compact exact-card source associations or one separately authorized fragment."""
        try:
            item, version = UUID(str(entry)), UUID(str(viewed))
            selected_binding = UUID(str(binding)) if binding is not None else None
        except (ValueError, TypeError, AttributeError):
            raise LibraryFailure(422, 'invalid_request') from None
        if not isinstance(expected, dict) or (reference is not None and (not isinstance(reference, str) or len(reference) != 64)):
            raise LibraryFailure(422, 'invalid_request')

        def select(db):
            """Keep installation, current ACL and viewed snapshot checks in the same RR."""
            current = self.snapshot(db, key)
            if not db.execute("SELECT to_regprocedure('editorial.catalogue_field_evidence(text,uuid,uuid,uuid,uuid,jsonb,text,text)') IS NOT NULL").fetchone()[0]:
                raise LibraryFailure(503, 'field_evidence_unavailable')
            mode, pid = self.resolve(key)
            value = db.execute('SELECT editorial.catalogue_field_evidence(%s,%s,%s,%s,%s,%s,%s,%s)',
                (mode, pid, item, version, selected_binding, Jsonb(expected), language, reference)).fetchone()[0]
            return Library.bounded({**current, **value})
        return self.run(select)

    def read(self, kind, key, expected, *, filters=None, offset=0, limit=50, language='it', entry=None):
        """Read one page/secondary result with an exact expected snapshot in this RR."""
        if kind not in ('page', 'detail', 'taxonomy', 'facets') or not isinstance(expected, dict) or (filters is not None and not isinstance(filters, dict)):
            raise LibraryFailure(422, 'invalid_request')
        Library.page(offset, limit)
        def select(db):
            current = self.snapshot(db, key)
            mode, pid = self.resolve(key)
            if kind == 'page':
                result = db.execute('SELECT editorial.catalogue_page(%s,%s,%s,%s,%s,%s,%s)',
                                    (mode, pid, Jsonb(expected), Jsonb(filters or {}), offset, limit, language)).fetchone()[0]
                result['items'] = [self.row(row, current) for row in result['items']]
                self.report_actions(db,result['items'],current)
            elif kind == 'detail':
                try:
                    identity = UUID(str(entry))
                except (ValueError, TypeError, AttributeError):
                    raise LibraryFailure(422, 'invalid_request') from None
                result = db.execute('SELECT editorial.catalogue_detail(%s,%s,%s,%s,%s)',
                                    (mode, pid, identity, Jsonb(expected), language)).fetchone()[0]
                result['item'] = self.row(result['item'], current)
                self.report_actions(db,[result['item']],current)
                if mode=='published':
                    from ..directory.projection import cards
                    terms=db.execute("SELECT coalesce(jsonb_agg(jsonb_build_object('term_id',term_id,'axis_code',axis_code,'presentation',presentation_metadata,'name',api.resolve_text(name_content_id,%s))),'[]') FROM api.public_taxonomy",(language,)).fetchone()[0]
                    instant=db.execute('SELECT statement_timestamp()::text').fetchone()[0]
                    result['canonical_display']=cards({'taxonomy':terms,'services':[{**result['details'],'place':None}], 'evaluated_at':instant})[0]
                    specifics=result.pop('published_site_specifics',None)
                    if specifics is not None:
                        from .public_site_facts import published_site_context
                        result['site_context']=published_site_context(result['item'],result['details'],result['canonical_display'],specifics)
                if mode=='trial':
                    result['details'] = self.display_details(result['details'])
                    if 'site_count' in result['item']:
                        from .preparation_sites import read_sites
                        result['site_context']=read_sites(db,pid,identity)
                        if result['site_context']['item_version_id'] != result['item']['item_version_id']:
                            raise LibraryFailure(409,'catalogue_changed')
            elif kind == 'taxonomy':
                result = db.execute('SELECT editorial.catalogue_taxonomy(%s,%s,%s,%s)',
                                    (mode, pid, Jsonb(expected), language)).fetchone()[0]
                result['vocabulary']=self.vocabulary(mode,result['vocabulary'])
            else:
                result = db.execute('SELECT editorial.catalogue_facets(%s,%s,%s,%s,%s)',
                                    (mode, pid, Jsonb(expected), Jsonb(filters or {}), language)).fetchone()[0]
            return Library.bounded(result, limit if kind == 'page' else 50)
        return self.run(select)
