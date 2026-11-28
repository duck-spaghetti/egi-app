"""Transfer one explicitly confirmed worksheet passage to canonical offering intervals."""
from uuid import uuid5

from psycopg.types.json import Jsonb

from ..moderation.hours import TIMEZONE, clock, seconds
from .http import Failure, identifier


def confirmed_intervals(choice):
    """Validate the moderator's explicit weekday interval selection."""
    days = choice['weekdays']
    if (not isinstance(days,list) or not 1 <= len(days) <= 7 or
            any(type(day) is not int or not 1 <= day <= 7 for day in days) or len(set(days)) != len(days)):
        raise Failure(422,'invalid_request')
    bounds = [choice[k] for k in ('opens','closes')]
    if not all(isinstance(v,str) and clock(v) is not None for v in bounds):
        raise Failure(422,'invalid_request')
    opens, closes = map(clock,bounds)
    return sorted(days),opens,closes


def adopt(connection, row, choice):
    """Attach only the displayed interpretation, its exact span and its confirmed intervals."""
    proposal = identifier(choice['proposal_id'])
    reason = choice['reason']
    if not isinstance(reason,str) or not 1 <= len(reason.strip()) <= 1000 or type(choice['permit_excerpt']) is not bool:
        raise Failure(422,'invalid_request')
    days,opens,closes = confirmed_intervals(choice)
    cell = row['cells'].get('schedules',{})
    values = cell.get('value')
    values = values if isinstance(values,list) else [values]
    evidence = next((item for item in cell.get('evidence',[]) if item.get('proposal_id')==str(proposal)
                     and item.get('role')=='supporting' and item.get('accepted_value') in values),None)
    if not evidence or not isinstance(evidence.get('accepted_value'),dict) or not evidence.get('citation'):
        raise Failure(409,'review_changed')
    value,span = evidence['accepted_value'],evidence['citation']
    fact = connection.execute('SELECT preparation.read_edition_fact(%s) AS source',
                              (evidence['locator_id'],)).fetchone()['source']
    original = fact['original_value']
    if not isinstance(original,str) or original[span['start']:span['end']] != span['quote']:
        raise Failure(422,'original_passage_changed')
    uncertain = choice.get('uncertain',False)
    if type(uncertain) is not bool or (uncertain and value.get('scope')=='office'):
        raise Failure(422,'invalid_request')
    binding = 'unresolved' if uncertain else value.get('scope')
    if binding not in ('service','course','activity','audience','office','unresolved'):
        raise Failure(422,'hours_evidence_required')
    neutral_labels = {'service':'Orario del servizio','office':'Segreteria','unresolved':'Associazione al corso incerta'}
    label = neutral_labels.get(binding) or value.get('course') or value.get(binding)
    if not isinstance(label,str) or not label.strip():
        raise Failure(422,'hours_evidence_required')
    candidate = connection.execute('SELECT editorial.revision_body(%s) AS body',
                                   (row['revision_id'],)).fetchone()['body']
    definition = f"{row['service_id']}/{proposal}/{opens}/{closes}"
    relation,existing = choice['relation'],choice['existing']
    if relation not in ('supporting','contradicting','contextual') or not isinstance(existing,dict) or set(existing)-{str(d) for d in days}:
        raise Failure(422,'invalid_request')
    scope = 'intake' if binding=='office' else 'service'
    known = {i['component_id']:(s['scope'],day['weekday'],clock(i['opens']),clock(i['closes']))
             for s in candidate.get('schedules',[]) for day in s.get('days',[]) for i in day.get('intervals',[])}
    existing_facts = {f['fact_id'] for f in candidate.get('offering_facts',[])}
    day_rows, facts = [], []
    for day in days:
        reference = existing.get(str(day))
        if reference:
            interval = identifier(reference)
            if known.get(reference) != (scope,day,opens,closes):
                raise Failure(409,'review_changed')
        else:
            if relation != 'supporting':
                raise Failure(422,'hours_evidence_required')
            interval = uuid5(proposal,f'{definition}/{day}')
            day_rows.append({'weekday':day,'state':'intervals','intervals':[{'component_id':str(interval),
                'opens':opens,'closes':closes,'end_day_offset':int(seconds(closes)<=seconds(opens))}]})
        fact = str(uuid5(proposal,str(interval)))
        if fact in existing_facts:
            raise Failure(409,'interval_already_adopted')
        facts.append({'fact_id':fact,'interval_id':str(interval),'kind':'interval','label':label,
                      'binding':binding,'relation':relation})
    citation = connection.execute('SELECT editorial.disclose_offering_citation(%s,%s,%s,%s,%s,%s) AS id',
                                  (row['service_id'],evidence['locator_id'],span['start'],span['end'],
                                   choice['permit_excerpt'],reason)).fetchone()['id']
    for fact in facts:
        fact['citation_id'] = str(citation)
    schedules = [{'scope':scope,'timezone':TIMEZONE,'completeness':'partial','days':day_rows}] if day_rows else []
    public = connection.execute('SELECT revision_id FROM governance.published_heads WHERE entity_id=%s',
                                (row['service_id'],)).fetchone()
    revision = connection.execute("""SELECT governance.save_revision('service',%s,%s,%s,body||jsonb_build_object(
        'schedules',coalesce(body->'schedules','[]')||%s::jsonb,
        'offering_facts',coalesce(body->'offering_facts','[]')||%s::jsonb),%s) AS id
        FROM editorial.revision_body(%s) body""",
        (row['service_id'],row['revision_id'],public and public['revision_id'],Jsonb(schedules),Jsonb(facts),
         reason,row['revision_id'])).fetchone()['id']
    return revision, [f['interval_id'] for f in facts if binding=='unresolved']
