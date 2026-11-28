"""Bind selected provider evidence to explicit existing editorial confirmation."""
import json
from dataclasses import asdict
from ..moderation import auth
from ..moderation.desk import Refused


def signed_proposal(moderation, session_digest, result):
    """Return a per-session receipt for the selected unmodified candidate only."""
    selected = next((c for c in result.candidates if c.id == result.selected), None)
    # Scoped worksheet results must be consumed under their own revision guards,
    # never replayed later through an unscoped new-location form.
    if selected is None or result.input_revision is not None:
        return None
    return auth.sign(moderation.secret, {'purpose': 'geocoder-proposal-v1', 'session': session_digest,
        'address': asdict(result.address), 'candidate': asdict(selected), 'assessment': result.assessment,
        'rule': 'egi-geocoder/1', 'configuration_id': result.configuration_id,
        'input_revision': result.input_revision, 'reasons': result.reasons})


def confirmation(secret, session_digest, form):
    """Validate posted point/address against the signed proposal before retaining evidence."""
    form.pop('_geocoder_evidence', None)
    token = form.get('location_geocoder_proposal')
    if not token:
        return
    data = auth.unsign(secret, token, 3600)
    if not data or data.get('purpose') != 'geocoder-proposal-v1' or data.get('session') != session_digest:
        raise Refused('invalid_position_verification')
    address, candidate = data['address'], data['candidate']
    try:
        same = (float(form.get('location_latitude', '').replace(',', '.')) == candidate['latitude']
                and float(form.get('location_longitude', '').replace(',', '.')) == candidate['longitude']
                and ' '.join(form.get('location_street', '').split()) == address['line1']
                and ' '.join(form.get('location_locality', '').split()) == address['municipality'])
    except (TypeError, ValueError):
        same = False
    if not same:
        raise Refused('invalid_position_verification')
    # This is a snapshot in governance evidence, independent of technical cache TTL.
    data.pop('session', None)
    form['_geocoder_evidence'] = json.dumps(data, ensure_ascii=False, sort_keys=True)
