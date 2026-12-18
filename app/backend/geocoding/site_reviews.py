"""Bind the Geocoder's intentional workflow to B115's explicit owned-site model.

SiteCatalogueGeocoder owns the view model and A095 operation selection. B retains
identities, capabilities and writes; the base workflow retains provider execution,
proof claims, cancellation and reconfirmation without transactions across waits.
"""
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from .reviews import CatalogueGeocoder
from .sites import SiteTarget


class SiteCatalogueGeocoder(CatalogueGeocoder):
    """Use explicit site contracts when installed, preserving older isolated compositions."""

    def item(self,context):
        """Return a controlled chooser or the one authorized explicitly selected site."""
        with self.transactions() as db:
            available=self._value(db,"SELECT to_regprocedure('editorial.read_preparation_sites(uuid,uuid,uuid)') IS NOT NULL AS value",())
            if available:
                return self._site_item(db,context)
        if context.get('binding_id') is not None:
            raise psycopg.errors.ObjectNotInPrerequisiteState('geographic site provider unavailable')
        return super().item(context)

    def _site_item(self,db,context):
        """Adapt B facts without deriving a principal binding or accepting a cached point."""
        ids=(context['preparation_id'],context['item_id'])
        sites=self._value(db,'SELECT editorial.read_preparation_sites(%s,%s) AS value',ids)
        owned=self._value(db,'SELECT editorial.read_preparation_item(%s,%s,%s) AS value',(*ids,sites['item_version_id']))
        descriptor=self._value(db,'SELECT editorial.preparation_descriptor(%s) AS value',(ids[0],))
        legacy=self._value(db,'SELECT editorial.read_geographic_item_details(%s,%s,%s) AS value',(*ids,sites['item_version_id']))
        binding=context.get('binding_id')
        selected=None
        if binding is not None:
            binding=str(UUID(str(binding)))
            result=self._value(db,'SELECT editorial.read_geographic_site(%s,%s,%s) AS value',(*ids,binding))
            resolved=result['context']
            selected=resolved['site']
            result['context']={**resolved,'geographical_body':resolved['context']['geographical_body']}
            body=resolved['context']['geographical_body']
        else:
            resolved=self._value(db,'SELECT editorial.resolve_preparation_item(%s,%s,NULL) AS value',ids)
            result=dict(context={**resolved,'location_id':None,'location_work_revision_id':None,'location_public_revision_id':None},
                        geography=dict(state='missing',valid=False,latitude=None,longitude=None),expected_heads=None)
            body={}
        captured=next((site for site in sites['sites'] if site['binding_id']==binding),None) if binding else None
        if str(resolved['item_version_id'])!=str(sites['item_version_id']) or str(legacy['item_version_id'])!=str(sites['item_version_id']) or (
            binding and (captured is None or captured['site_version_id']!=resolved['site_version_id'] or captured['binding_version_id']!=resolved['binding_version_id'])):
            raise psycopg.errors.SerializationFailure('geographic site snapshot changed')
        edits=owned.get('draft',{}).get('edits',{})
        original=owned['original']
        editable=bool(descriptor['capabilities']['edit']['available'] and owned.get('item_state','active')=='active')
        physical=selected is None or sites['target_kind']=='derived' or selected.get('location_id') is not None
        addresses=[dict(address_id=row['address_id'],formatted=row.get('formatted'),line1=row.get('line1'),
                        municipality=row.get('locality'),country=row.get('country_code'),location_id=resolved.get('site_id'),
                        location_revision_id=resolved.get('site_version_id')) for row in body.get('addresses',[])]
        published=self._public_points(legacy['public_points'],sites['sites'],selected)
        selected_public=[point for point in published if point['site_relation']=='selected_site']
        return {**result,'site_context':sites,'selected_binding_id':binding,
            'editing':dict(available=editable and physical,reason='physical_site_required' if not physical else None if editable else 'read_only_item'),
            'details':dict(name=edits.get('name',original.get('name','')),address=body.get('address',''),addresses=addresses,
                public_point=selected_public[0] if len(selected_public)==1 else None,
                public_points=published,places=sites['sites'],source_places=legacy['source_places'],
                selection_required=selected is None,selected_site=selected,common=sites['common'])}

    @staticmethod
    def _public_points(points,sites,selected):
        """Label service publications without assigning another site's point to this binding."""
        result=[]
        for point in points:
            aliases=[site.get('label') or site.get('address') for site in sites if site['site_id']==point['location_id']]
            label=' / '.join(dict.fromkeys(value for value in aliases if value))
            relation='unselected' if selected is None else 'selected_site' if selected['site_id']==point['location_id'] else 'other_or_previous_site'
            result.append({**point,'site_relation':relation,'site_label':label or 'sede precedente o altra sede'})
        return result

    def _selection_target(self,context):
        """Partition receipts by the explicit binding/site versions, leaving quotas shared."""
        return SiteTarget.from_context(context).selection_target if context.get('binding_id') is not None else None

    def _validate_autocomplete(self,snapshot,context):
        """Check every expected target version before and after intentional typing work."""
        super()._validate_autocomplete(snapshot,context)
        if context.get('binding_id') is not None and SiteTarget.from_context(context)!=SiteTarget.from_context(snapshot['context']):
            raise psycopg.errors.SerializationFailure('geographic site input changed')

    def _captured_heads(self,snapshot):
        """Keep A095's public/site fences in addition to the three version UUIDs."""
        return snapshot['expected_heads'] if snapshot.get('selected_binding_id') else super()._captured_heads(snapshot)

    def _subject(self,context):
        """Site identity is resolved only by B/A095, never by the old location selector."""
        if context.get('binding_id') is not None:
            UUID(str(context['binding_id']))
            return None,None
        if self._query("SELECT to_regprocedure('editorial.read_preparation_sites(uuid,uuid,uuid)') IS NOT NULL AS value",()):
            raise ValueError('explicit geographic site context required')
        return super()._subject(context)

    def _start_review(self,db,context,subject,expected_heads,question,plan,request_key):
        """Dispatch the durable act; no binding can enter the historical body.place writer."""
        if context.get('binding_id') is None:
            return super()._start_review(db,context,subject,expected_heads,question,plan,request_key)
        SiteTarget.from_context(context)
        return self._value(db,'SELECT editorial.start_geographic_site_review(%s,%s,%s,%s,%s) AS value',
                           (Jsonb(context),Jsonb(expected_heads),Jsonb(question),Jsonb(plan),request_key))

    def history(self,context,offset=0,limit=50):
        """Keep current binding history separate from item-level legacy evidence."""
        if context.get('binding_id') is None:
            return super().history(context,offset,limit)
        result=self._query('SELECT editorial.list_geographic_site_reviews(%s,%s,%s,%s,%s) AS value',
                          (context['preparation_id'],context['item_id'],context['binding_id'],offset,limit))
        result['items']=[{**row,'question_preview':row['question']['literal'][:200],
                          'question_truncated':len(row['question']['literal'])>200,'action':row['decision']} for row in result['items']]
        return result

    def review(self,context,review_id,offset=0,limit=50):
        """Refuse cross-binding evidence even when the other site is independently readable."""
        if context.get('binding_id') is None:
            value=super().review(context,review_id,offset,limit)
            if value['review'].get('binding_id') is not None:
                raise ValueError('explicit geographic site context required')
            return value
        value=self._query('SELECT editorial.read_geographic_site_review(%s,%s,%s) AS value',(review_id,offset,limit))
        for key in ('preparation_id','item_id','binding_id'):
            if UUID(str(context[key]))!=UUID(str(value['review'][key])):
                raise ValueError('geographic site review context mismatch')
        return value

    def _site_impact(self,db,review,scope):
        """Read the complete B envelope, without silently truncating its target set."""
        return self._value(db,'SELECT editorial.read_preparation_site_impact(%s,%s,%s,%s,%s,%s,%s) AS value',
            tuple(review[key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id'))+(scope,))

    def impact(self,context,review_id,offset=0,limit=50,scope='single'):
        """Page presentation only; the digest covers B's entire scoped preview."""
        if context.get('binding_id') is None:
            return super().impact(context,review_id,offset,limit)
        if type(offset) is not int or offset<0 or type(limit) is not int or not 1<=limit<=200 or scope not in ('single','shared'):
            raise ValueError('invalid geographic impact page')
        reviewed=self.review(context,review_id)
        with self.transactions() as db:
            if reviewed.get('decision'):
                full=reviewed['site_impact']
            else:
                full=self._site_impact(db,reviewed['review'],scope)
            members=full['targets']
            rows=[]
            for member in members[offset:offset+limit]:
                owned=self._value(db,'SELECT editorial.read_preparation_item(%s,%s,%s) AS value',
                    (member['preparation_id'],member['item_id'],member['item_version_id']))
                label=owned.get('draft',{}).get('edits',{}).get('name',owned['original'].get('name',''))
                site=next((site for site in owned['site_context']['sites'] if site['binding_id']==member['binding_id']),{})
                rows.append({**member,'label':label or 'Servizio senza denominazione','address':site.get('address','')})
        return dict(offset=offset,limit=limit,total=len(members),services_total=len({(row['preparation_id'],row['item_id']) for row in members}),items=rows,
                    digest=self._impact_digest(full),scope=full['scope'],requires_detachment=full.get('requires_detachment',False))

    def decide(self,context,review_id,expected_heads,impact,decision,request_key):
        """Apply a complete explicitly scoped B preview, preserving the legacy path."""
        if context.get('binding_id') is None:
            return super().decide(context,review_id,expected_heads,impact,decision,request_key)
        self.review(context,review_id)
        return self._query('SELECT editorial.decide_geographic_site_review(%s,%s,%s,%s,%s) AS value',
                           (review_id,Jsonb(expected_heads),Jsonb(impact),Jsonb(decision),request_key))

    def decide_preview(self,context,review_id,expected_heads,digest,decision,request_key):
        """Recheck the scoped envelope atomically; replay uses the immutable original."""
        if context.get('binding_id') is None:
            return super().decide_preview(context,review_id,expected_heads,digest,decision,request_key)
        reviewed=self.review(context,review_id)
        with self.transactions() as db:
            if reviewed.get('decision') and str(reviewed['decision']['request_key'])==str(request_key):
                full=reviewed['site_impact']
            else:
                full=self._site_impact(db,reviewed['review'],decision.get('scope'))
            if self._impact_digest(full)!=digest:
                raise psycopg.errors.SerializationFailure('geographic site impact changed')
            return self._value(db,'SELECT editorial.decide_geographic_site_review(%s,%s,%s,%s,%s) AS value',
                              (review_id,Jsonb(expected_heads),Jsonb(full),Jsonb(decision),request_key))
