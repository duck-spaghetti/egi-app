"""Conservative Italian display parsing; canonical identity remains in PostgreSQL."""
import re
from .models import AddressInput, NormalizedAddress


def normalize(address: AddressInput) -> NormalizedAddress:
    """Recognize a full trailing civic, preserving unsupported or missing facts."""
    line = ' '.join(address.line1.split())
    town = ' '.join(address.municipality.split())
    diagnoses = []
    street = civic = ''
    match = re.fullmatch(r'(.+?)[ ,]+([0-9]+)(?: */? *([a-z]))?', line, re.I)
    if not line:
        diagnoses.append('missing_address')
    elif match and re.search(r'[^\W\d_]', match[1]) and not re.search(r'[,;/-]$', match[1]):
        street, civic = match[1], match[2] + (match[3] or '').upper()
        if len(match[2]) == 5 or re.search(r'\b(?:ingresso|scala|interno|cancello|padiglione)\b', street, re.I):
            diagnoses.append('civic_requires_review')
    else:
        diagnoses.append('ambiguous_civic' if re.search(r'\d|\bs\.?n\.?c\b', line, re.I) else 'missing_civic')
    if not town:
        diagnoses.append('missing_municipality')
    if address.municipality_inferred:
        diagnoses.append('inferred_municipality')
    if address.country.upper() != 'IT':
        diagnoses.append('unsupported_country')
    return NormalizedAddress(address.original or address.line1, line, town, address.country.upper(),
                             street, civic, tuple(diagnoses),
                             ('whitespace',) if line != address.line1 or town != address.municipality else (),
                             address.evidence)
