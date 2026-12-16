"""Validate structured draft fields against the retained EGI field shapes.

Unchanged native rows retain their historical proof; changed rows must use the
canonical field vocabulary and cannot bring caller-created evidence into a draft.
Only the subset of schema keywords used by these structured inline item schemas is needed.
"""
import copy
import math
import json
import re
from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

SECTIONS = {'schedules', 'conditions', 'contacts', 'costs', 'prestations'}
SHAPES = json.loads(Path(__file__).with_name('shapes.json').read_text())

def shape_errors(value, shape, path=''):
    """Return structural errors for the actual inline canonical schema keyword subset."""
    errors = []
    types = {'object': lambda v: isinstance(v, dict), 'array': lambda v: isinstance(v, list),
             'string': lambda v: isinstance(v, str), 'boolean': lambda v: type(v) is bool,
             'integer': lambda v: type(v) is int, 'number': lambda v: type(v) in (int, float)}
    if 'type' in shape and not types[shape['type']](value):
        return [path + ':type']
    if 'enum' in shape and value not in shape['enum']:
        errors.append(path + ':enum')
    if 'const' in shape and value != shape['const']:
        errors.append(path + ':const')
    if isinstance(value, dict):
        if not set(shape.get('required', [])) <= value.keys():
            errors.append(path + ':required')
        if shape.get('additionalProperties') is False and not value.keys() <= shape.get('properties', {}).keys():
            errors.append(path + ':unknown_key')
        for key, child in value.items():
            if key in shape.get('properties', {}):
                errors.extend(shape_errors(child, shape['properties'][key], path + '/' + key))
    elif isinstance(value, list):
        if len(value) < shape.get('minItems', 0):
            errors.append(path + ':minItems')
        for index, child in enumerate(value):
            errors.extend(shape_errors(child, shape.get('items', {}), path + '/' + str(index)))
    elif isinstance(value, str):
        if 'pattern' in shape and not re.search(shape['pattern'], value):
            errors.append(path + ':pattern')
        if shape.get('format') == 'date':
            try:
                date.fromisoformat(value)
            except ValueError:
                errors.append(path + ':date')
    elif type(value) in (int, float):
        if value < shape.get('minimum', float('-inf')) or value > shape.get('maximum', float('inf')):
            errors.append(path + ':range')
    return errors


def validate_section(field, value, baseline):
    """Check changed rows while leaving unchanged source rows and their proof intact."""
    if not isinstance(baseline, list) or not isinstance(value, list) or len(value) > 250:
        return ['invalid_list']
    errors = []
    if field == 'prestations':
        ids=[row.get('prestation_id') for row in value if isinstance(row,dict)]
        if len(ids)!=len(set(ids)):errors.append('duplicate_prestation_id')
    for index, row in enumerate(value):
        if row in baseline:
            continue
        errors.extend(shape_errors(row, SHAPES[field]['items'], '/' + str(index)))
        if isinstance(row, dict):
            for key in ('value', 'text', 'prestation_id', 'code', 'label'):
                if key in row and not str(row[key]).strip():
                    errors.append('empty_' + key)
            if 'amount' in row and (type(row['amount']) not in (int, float) or not math.isfinite(row['amount']) or row['amount'] < 0):
                errors.append('amount')
        if field == 'schedules' and isinstance(row, dict):
            if row.get('timezone'):
                try:
                    ZoneInfo(row['timezone'])
                except (ZoneInfoNotFoundError, ValueError, TypeError):
                    errors.append('timezone')
            if not isinstance(row.get('intervals', []), list):
                continue
            for interval in row.get('intervals', []):
                if isinstance(interval, dict) and isinstance(interval.get('start'), str) and isinstance(interval.get('end'), str):
                    if interval['start'] == interval['end'] or bool(interval.get('overnight')) != (interval['end'] < interval['start']):
                        errors.append('clock_boundary')
    return errors


def phone_values(contacts):
    """Derive the editable phone projection from the authoritative draft contact list."""
    return list(dict.fromkeys(c['value'] for c in contacts if c.get('channel') == 'phone'))


def normalize_edits(before, incoming):
    """Keep contacts and their phone projection coherent without dropping other fields."""
    result = copy.deepcopy({**before, **incoming})
    contacts_changed = result['contacts'] != before['contacts']
    phones_changed = result['phones'] != before['phones']
    if contacts_changed:
        projected = phone_values(result['contacts'])
        if phones_changed and result['phones'] != projected:
            raise ValueError('conflicting_phone_projection')
        result['phones'] = projected
    elif phones_changed:
        result['contacts'] = [c for c in result['contacts'] if c.get('channel') != 'phone'] + [
            {'channel': 'phone', 'value': value, 'display': value, 'owner': 'service',
             'purpose': 'Recapito interpretato nella bozza'} for value in result['phones']]
    return result


def option_changes(finding, option):
    """Unify legacy one-field values and new atomic structured corrections."""
    return option.get('changes', {finding['target']: option.get('value')})


def broken_prestation_links(before, edits):
    """Reject removed/new prestation references while preserving unchanged legacy gaps."""
    prior={p['prestation_id'] for p in before['prestations']}
    current={p['prestation_id'] for p in edits['prestations']}
    removed=prior-current
    for field in ('schedules','conditions','contacts','costs'):
        for row in edits[field]:
            refs=list(row.get('prestation_refs',[]))
            if row.get('scope')=='prestation' and row.get('scope_ref'):refs.append(row['scope_ref'])
            if any(ref in removed or row not in before[field] and ref not in current for ref in refs):return True
    return False
