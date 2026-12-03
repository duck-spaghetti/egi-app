"""Interpret bounded Italian address text without claiming postal validation."""
from copy import deepcopy
from dataclasses import asdict, dataclass, field
import re
import unicodedata


@dataclass(frozen=True)
class AddressNormalization:
    """Common address facts with original input and explicit interpretation evidence."""

    original: str | dict
    street: str | None = None
    civic: str | None = None
    city: str | None = None
    province: str | None = None
    zip: str | None = None
    country: str | None = None
    formatted_address: str = ''
    status: str = 'partial'
    transformations: tuple[str, ...] = ()
    diagnoses: tuple[str, ...] = ()
    provenance: dict = field(default_factory=dict)
    metadata: dict = field(default_factory=dict)
    alternatives: tuple[dict, ...] = ()

    @property
    def municipality(self):
        """Adapt the common city field to the existing authorized registry seam."""
        return self.city or ''

    @property
    def line1(self):
        """Render the civic part for existing matching/provider adapters."""
        return ' '.join(p for p in (self.street, self.civic) if p)

    @property
    def complete(self):
        """Permit civic matching only when all required facts are unambiguous."""
        return bool(self.street and self.civic and self.city and self.country == 'IT'
                    and not self.diagnoses)

    def to_dict(self):
        """Serialize the common schema without exposing compatibility properties."""
        return asdict(self)


PREFIXES = {'v.': 'Via', 'via': 'Via', 'v.le': 'Viale', 'viale': 'Viale',
            'p.za': 'Piazza', 'p.zza': 'Piazza', 'pzza': 'Piazza', 'piazza': 'Piazza',
            'p.le': 'Piazzale', 'piazzale': 'Piazzale', 'c.so': 'Corso', 'corso': 'Corso',
            'l.go': 'Largo', 'largo': 'Largo', 'vicolo': 'Vicolo', 'strada': 'Strada',
            'lungotevere': 'Lungotevere', 'contrada': 'Contrada', 'località': 'Località'}
START = r'(?:' + '|'.join(re.escape(p) for p in sorted(PREFIXES, key=len, reverse=True)) + r')(?=\s)'
FIELDS = ('street', 'civic', 'city', 'province', 'zip', 'country')
ALLOWED = set(FIELDS) | {'text', 'original', 'line1', 'municipality'}


def clean(value):
    """Normalize Unicode, whitespace and conservative lower-to-upper word joins."""
    return ' '.join(re.sub(r'(?<=[a-zà-ÿ])(?=[A-ZÀ-Þ])', ' ',
                         unicodedata.normalize('NFC', value)).split())


def display(value):
    """Render a display spelling while preserving particles and Roman numerals."""
    particles = {'di', 'del', 'della', 'dei', 'degli', 'delle', 'da', 'de', 'e'}
    return ' '.join(word.lower() if word.lower() in particles else word.upper()
                    if len(word) > 1 and re.fullmatch('[IVXLCDM]+', word, re.I) else word.title()
                    for word in value.split())


def street_display(value):
    """Expand only the explicit street-type dictionary, never guessed person names."""
    first, _, rest = value.partition(' ')
    return ' '.join(p for p in (PREFIXES.get(first.casefold(), display(first)), display(rest)) if p)


def parse_text(text):
    """Recognize supported comma-separated and CAP-separated Italian layouts."""
    text = clean(text)
    parts = [p.strip() for p in re.split('[,;\n]+', text) if p.strip()]
    facts, metadata = {}, {}
    for part in parts[:]:
        if part.casefold() in ('italia', 'italy', 'it'):
            facts['country'] = 'IT'
            parts.remove(part)
    remaining = ', '.join(parts)
    postcode = re.search(r'\b(\d{5})\b', remaining)
    if postcode:
        facts['zip'] = postcode[1]
        remaining = remaining[:postcode.start()] + remaining[postcode.end():]
    province = re.search(r'\(([A-Za-z]{2})\)|\b([A-Z]{2})\s*$', remaining)
    if province:
        metadata['province_code'] = (province[1] or province[2]).upper()
        remaining = remaining[:province.start()] + remaining[province.end():]
    parts = [p.strip() for p in remaining.split(',') if p.strip()]
    street_index = next((i for i, p in enumerate(parts) if re.match(START, p, re.I)), None)
    if street_index is not None:
        line = parts.pop(street_index)
        civic_token = r'\d+(?:\s*/?\s*[A-Za-z](?=\s|$)|\s*-[A-Za-z](?=\s|$)|\s+bis)?'
        civic = re.fullmatch(r'(.+?)\s+(' + civic_token + r')(?:\s+(.+))?', line, re.I)
        components = civic.groups() if civic and len(civic[1].split()) > 1 else None
        # A street comma may separate its civic, not introduce a municipality.
        # Reuse the same civic token and consume only the immediately following part.
        if components is None and street_index < len(parts) and len(line.split()) > 1:
            following = re.fullmatch('(' + civic_token + r')(?:\s+(.+))?', parts[street_index], re.I)
            if following:
                components = (line, following[1], following[2])
                parts.pop(street_index)
        if components:
            facts['street'], facts['civic'] = components[:2]
            if components[2]:
                parts.append(components[2])
        else:
            facts['street'] = line
    if len(parts) == 1:
        facts['city'] = parts[0]
    elif parts:
        metadata['unparsed'] = parts
    return facts, metadata


def normalize_address(value):
    """Return attributed common fields; unsupported or conflicting facts stay visible."""
    if not isinstance(value, (str, dict)):
        raise ValueError('Address must be text or structured fields')
    original = deepcopy(value)
    supplied = {'text': value} if isinstance(value, str) else dict(value)
    if set(supplied) - ALLOWED:
        raise ValueError('Unknown address field')
    if any(v is not None and (not isinstance(v, str) or len(v) > 2000) for v in supplied.values()):
        raise ValueError('Address values must be bounded strings or null')
    text = supplied.get('text') or supplied.get('line1') or ''
    facts, metadata = parse_text(text)
    diagnoses, alternatives, transformations = [], [], []
    provenance = {k: 'parsed_text' for k in facts}
    if text != clean(text):
        transformations.append('unicode_whitespace_or_word_boundaries')
    if supplied.get('municipality') and not supplied.get('city'):
        supplied['city'] = supplied['municipality']

    def comparable(key, part):
        """Compare only the already approved presentation/civic equivalences."""
        part = clean(part)
        if key == 'civic' and re.fullmatch(r'\d+(?:\s*/?\s*[A-Za-z])?', part):
            return re.sub(r'[\s/]', '', part).casefold()
        if key == 'street':
            return street_display(part).casefold()
        if key == 'country' and part.casefold() in ('italia', 'italy', 'it'):
            return 'it'
        return part.casefold()

    for key in FIELDS:
        explicit = supplied.get(key)
        if explicit:
            before = explicit
            explicit = clean(explicit)
            if before != explicit:
                transformations.append(key + '_unicode_whitespace_or_word_boundaries')
            if key == 'province' and re.fullmatch('[A-Za-z]{2}', explicit):
                if metadata.get('province_code') and metadata['province_code'] != explicit.upper():
                    diagnoses.append('conflicting_province')
                    alternatives.append({'field': 'province_code', 'value': metadata['province_code'], 'source': 'parsed_text'})
                metadata['province_code'] = explicit.upper()
                provenance['province_code'] = 'explicit_field'
                continue
            if facts.get(key) and comparable(key, facts[key]) != comparable(key, explicit):
                diagnoses.append('conflicting_' + key)
                alternatives.append({'field': key, 'value': facts[key], 'source': 'parsed_text'})
            facts[key], provenance[key] = explicit, 'explicit_field'
    if facts.get('street'):
        before = facts['street']
        facts['street'] = street_display(before)
        if before != facts['street']:
            transformations.append('street_display_or_abbreviation')
    if facts.get('civic'):
        before = facts['civic']
        if re.fullmatch(r'\d+(?:\s*/?\s*[A-Za-z])?', before):
            facts['civic'] = re.sub(r'[\s/]', '', before).upper()
        else:
            diagnoses.append('ambiguous_civic')
        if before != facts['civic']:
            transformations.append('supported_civic_suffix')
    for key in ('city', 'province'):
        if facts.get(key):
            facts[key] = display(facts[key])
    country = facts.get('country')
    if country:
        facts['country'] = 'IT' if country.casefold() in ('italia', 'italy', 'it') else country.upper()
        if not re.fullmatch('[A-Z]{2}', facts['country']):
            diagnoses.append('unsupported_country')
    else:
        diagnoses.append('missing_country')
    if metadata.get('unparsed'):
        diagnoses.append('unparsed_components')
    for key in ('street', 'civic', 'city'):
        if not facts.get(key):
            diagnoses.append('missing_' + key)
    if facts.get('zip') and not re.fullmatch(r'\d{5}', facts['zip']) and facts.get('country') == 'IT':
        diagnoses.append('invalid_zip')
    if not text and not any(supplied.get(k) for k in ('street', 'civic', 'city')):
        diagnoses.append('missing_address')
    if facts.get('street') and re.search(r'\b(?:interno|scala|ingresso|snc|km)\b', facts['street'], re.I):
        diagnoses.append('civic_requires_review')
    line = ' '.join(facts[k] for k in ('street', 'civic') if facts.get(k))
    formatted = ', '.join(p for p in (line, facts.get('city')) if p)
    return AddressNormalization(original, **{k: facts.get(k) or None for k in FIELDS},
        formatted_address=formatted, status='ambiguous' if alternatives else 'partial' if diagnoses else 'parsed',
        transformations=tuple(transformations), diagnoses=tuple(dict.fromkeys(diagnoses)),
        provenance=provenance, metadata=metadata, alternatives=tuple(alternatives))
