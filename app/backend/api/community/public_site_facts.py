"""Project published canonical facts into C's common/specific site view model.

Only the protected canonical detail/card and published binding specifics enter;
there are no connections, sessions, work heads, source archives or journal reads.
"""
from collections import defaultdict

FIELDS=('schedules','prestations','contacts','conditions','costs','directions')


def canonical_common(detail,card):
    """Retain weekly validity/uncertainty without using it as current opening state."""
    grouped={}
    notes=defaultdict(set)
    for row in detail.get('weekly_hours',[]):
        if row['scope_code']!='service':
            continue
        key=row['schedule_id']
        value=grouped.setdefault(key,{'scope':'service','timezone':row['timezone_name'],
            'valid_from':row.get('valid_from'),'valid_to':row.get('valid_until'),'intervals':[]})
        if row.get('opens_at') is not None:
            value['intervals'].append({'weekday':row['iso_weekday'],'start':row['opens_at'][:5],
                'end':row['closes_at'][:5],'overnight':bool(row.get('end_day_offset'))})
        if row.get('day_state') in ('unknown','closed'):
            notes[key].add(f"Giorno {row['iso_weekday']}: "+('da verificare' if row['day_state']=='unknown' else 'chiuso'))
        if row.get('completeness')!='complete' or row.get('day_completeness')!='complete':
            notes[key].add('Orario settimanale parziale')
    for key,value in grouped.items():
        value['text']=' · '.join(sorted(notes[key]))
    conditions=[{'type':row.get('kind','other'),
        'text':row.get('text','')+(' · da verificare' if row.get('state')=='unknown' else ''),'scope':'service'}
        for row in card.get('conditions',[])]
    return {'schedules':list(grouped.values()),'prestations':[{'code':row.get('code'),'label':row.get('label'),
        'category':row.get('need')} for row in card.get('offers',[])],
        'contacts':[{'owner':'service','channel':'website' if row['type']=='web' else row['type'],
            'value':row['value'],'display':row.get('label') or row['value']} for row in card.get('contacts',[])],
        'conditions':conditions,'costs':[{'scope':'service','state':card.get('cost_tag','unknown'),
            'text':card.get('cost_note') or ''}],'directions':''}


def published_site_context(row,detail,card,specifics):
    """Apply explicit empty overrides only from this published service revision."""
    from .preparation_sites import display_facts
    common=canonical_common(detail,card)
    sites=[]
    for place in row['places']:
        raw=specifics.get(place['binding_id'],{})
        specific=display_facts(raw)
        specific={key:specific[key] for key in FIELDS if key in raw and key in specific}
        if 'prestations' in specific:
            specific['prestations']=display_facts({'prestations':place.get('filter_facts',{}).get('prestations',specific['prestations'])})['prestations']
        sites.append({**place,'specific':specific,'effective':common|specific,
            'inherited_keys':[key for key in FIELDS if key not in specific]})
    return {'schema_version':1,'target_kind':'published','service_id':row['service_id'],
        'item_version_id':row['service_revision_id'],'common':common,'sites':sites,
        'selection_required':bool(sites),'geography_available':False}
