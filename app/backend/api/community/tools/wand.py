"""Deterministic proposals from a versioned Community worksheet column."""

from dataclasses import dataclass
from html.parser import HTMLParser
import json
import re

from ..document_mapping import address_parts
from ..document_review import ADDRESS_KEYS


FIELDS = {
    "name": "Nome servizio", "organization": "Ente", "address": "Indirizzo",
    "offer": "Prestazioni", "hours": "Orari", "description": "Descrizione",
    "contacts": "Contatti", "access": "Accesso", "street": "Via", "number": "Civico",
    "city": "Comune", "postal_code": "CAP",
    "course_levels": "Livelli dei corsi",
}


def address_of(values):
    """Read either the combined address or the initial split import."""
    return values.get("address") or " ".join(filter(None, (values.get(k) for k in ADDRESS_KEYS)))


def civic_display(street):
    """Render uppercase catalogue words with Italian contractions and numerals intact."""
    particles = {"di", "de", "del", "della", "delle", "dei", "degli", "dello", "da", "dal", "al", "alla", "d"}

    def word(match):
        """Preserve intentional mixed case and Roman numerals."""
        token = match[0]
        if not token.isupper() or re.fullmatch(r"[IVXLCDM]{2,}", token):
            return token
        if match.start() and token.lower() in particles:
            return token.lower()
        return token.capitalize()

    return re.sub(r"[^\W\d_]+", word, street)



def formatted_address(parts):
    """Display civic and town separately without guessing missing components."""
    street = " ".join(filter(None, (parts.get("street"), parts.get("number"))))
    town = " ".join(filter(None, (parts.get("postal_code"), parts.get("city"))))
    return ", ".join(filter(None, (street, town)))


@dataclass(frozen=True)
class Proposal:
    """Keep the original value alongside an optional conservative replacement."""

    original: str
    value: str
    status: str
    parsed: tuple[dict, ...] = ()


PHONE = re.compile(r"(?<![\w@])(?:\+\d{1,3}[ .-]?)?(?:\(?\d+\)?[ .-]?){2,}(?![\w@])")
EMAIL = re.compile(r"[\w.+%-]+@[\w.-]+\.[a-z]{2,}", re.I)
WEB = re.compile(r"(?:https?://|www\.)[^\s;,<>]+", re.I)
PREFIX = re.compile(r"^(?:tel(?:efono)?|cell(?:ulare)?|mail|e-mail|email|sito)\s*[.:]?\s*", re.I)
DAY = r"(?:lun(?:edì)?|mar(?:tedì)?|mer(?:coledì)?|gio(?:vedì)?|ven(?:erdì)?|sab(?:ato)?|dom(?:enica)?)"
CLOCK = r"([01]?\d|2[0-3])(?:[:.]([0-5]\d))?"
SLOT = re.compile(rf"^(?:(?P<scope>.+?)\s*[·:]\s*)?(?P<days>{DAY}(?:\s*(?:[,/]|[-–]|e|da|a)\s*{DAY})*)\s+{CLOCK}\s*[-–]\s*{CLOCK}$", re.I)
DAY_NAMES = {"lun":"Lun", "mar":"Mar", "mer":"Mer", "gio":"Gio", "ven":"Ven", "sab":"Sab", "dom":"Dom"}

LEVEL = re.compile(r"(?<!\w)(?:pre[\s-]*a1|a[012]|[bc][12]|alfa(?:betizzazione)?|analfabeti|base|avanzato)(?!\w)", re.I)
LEVELS = {"prea1": "Pre A1", "alfa": "Alfa", "alfabetizzazione": "Alfa", "analfabeti": "Alfa",
          "base": "Base", "avanzato": "Avanzato"}
LEVEL_ORDER = ("Alfa", "Pre A1", "A0", "Base", "A1", "A2", "B1", "B2", "C1", "C2", "Avanzato")


def course_levels(offer, hours_text, current):
    """Propose explicit course levels with their working source fields attached."""
    sources = {}
    excerpts = []
    for label, value in (("Prestazioni", offer), ("Orari", hours_text)):
        if value:
            excerpts.append(f"{label}\n{value}")
        for match in LEVEL.finditer(value):
            key = re.sub(r"[\s-]", "", match[0].casefold())
            sources.setdefault(LEVELS.get(key, key.upper()), set()).add(label)
    known = list(filter(sources.__contains__, LEVEL_ORDER))
    parsed = tuple({"label": "Livello", "value": level,
                    "note": " · ".join(label for label in ("Prestazioni", "Orari") if label in sources[level])}
                   for level in known)
    retained = [value for value in current.split("; ") if value and value not in sources]
    proposed = "; ".join([*known, *retained])
    status = ("changed" if proposed != current else "unchanged") if known else ("review" if excerpts else "missing")
    return Proposal("\n\n".join(excerpts), proposed, status, parsed)


def contacts(original):
    """Recognize labelled or standalone contacts and retain surrounding text."""
    formatted, fields = [], []
    for line in original.splitlines():
        content = PREFIX.sub("", line.strip())
        match = EMAIL.match(content) or WEB.match(content) or PHONE.match(content)
        if not match:
            formatted.append(line)
            if line.strip():
                fields.append({"label": "Nota o referente", "value": line.strip()})
            continue
        token = match.group().strip()
        tail = content[match.end():].strip()
        if EMAIL.fullmatch(token):
            local, host = token.rsplit("@", 1)
            label, value = "Email", f"{local}@{host.lower()}"
        elif WEB.fullmatch(token):
            label, value = "Sito", token.rstrip(".,)")
            tail = (token[len(value):] + " " + tail).strip()
        else:
            value = re.sub(r"[^+0-9]", "", token)
            if not 6 <= len(value.lstrip("+")) <= 15:
                formatted.append(line)
                fields.append({"label": "Nota o referente", "value": line.strip()})
                continue
            label = "Telefono"
        fields.append({"label": label, "value": value, "note": tail})
        formatted.append(f"{label}: {value}" + (f" {tail}" if tail else ""))
    return "\n".join(formatted), tuple(fields) if any(f["label"] != "Nota o referente" for f in fields) else ()


def hours(original, day_dash=None):
    """Read day/time bands while keeping course labels and ambiguous day notation."""
    formatted, fields = [], []
    recognized = False
    for line in original.splitlines():
        hit = SLOT.fullmatch(line.strip())
        if not hit:
            formatted.append(line)
            if line.strip():
                fields.append({"label": "Da verificare", "value": line.strip()})
            continue
        recognized = True
        scope, day_text, start_h, start_m, end_h, end_m = hit.groups()
        days = re.sub(DAY, lambda match: DAY_NAMES[match.group()[:3].lower()], day_text, flags=re.I)
        start = f"{int(start_h):02d}:{start_m or '00'}"
        end = f"{int(end_h):02d}:{end_m or '00'}"
        if start == end:
            formatted.append(line)
            fields.append({"label": "Da verificare", "value": line.strip()})
            continue
        if not scope and re.fullmatch(DAY, day_text, flags=re.I) and len(day_text) > 3:
            days = day_text.capitalize()
        span = f"{start}-{end}"
        ambiguous = bool(re.search(r"[-–]", days))
        if ambiguous and day_dash:
            ordered = list(DAY_NAMES.values())
            normalized = []
            for part in re.split(r"\s*[,/]\s*|\s+e\s+", days):
                ends = re.split(r"\s*[-–]\s*", part)
                if len(ends) == 1:
                    normalized.append(part)
                elif len(ends) == 2 and all(end in ordered for end in ends):
                    first, last = map(ordered.index, ends)
                    if day_dash == "list":
                        normalized.extend(ends)
                    else:
                        normalized.extend(ordered[index % 7] for index in range(first, last+(8 if last<first else 1)))
                else:
                    normalized.append(part)
            days = ", ".join(dict.fromkeys(normalized))
        fields.append({"label": scope or "Fascia oraria", "value": f"{days} {span}",
                       "ambiguous": ambiguous,
                       "note": "Verifica quali giorni indica il trattino." if re.search(r"[-–]", days) else ""})
        formatted.append(f"{scope} · {days} {span}" if scope else f"{days} {span}")
    return "\n".join(formatted), tuple(fields) if recognized else ()



class DescriptionText(HTMLParser):
    """Keep written text and sentence breaks while dropping non-text HTML blocks."""

    hidden_tags = {"script", "style", "noscript", "svg", "template", "iframe"}
    breaks = {"address", "article", "br", "div", "h1", "h2", "h3", "h4", "li", "p", "section", "tr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hidden = []
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag in self.hidden_tags:
            self.hidden.append(tag)
        elif not self.hidden and tag in self.breaks:
            self.text.append("\n")

    def handle_endtag(self, tag):
        if self.hidden and self.hidden[-1] == tag:
            self.hidden.pop()
        elif not self.hidden and tag in self.breaks:
            self.text.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.text.append(data)


HTML = re.compile(r"</?(?:p|br|div|script|style|noscript|article|section|h[1-6]|span|a|ul|ol|li|strong|em|iframe|svg|template|img)\b", re.I)
BOILERPLATE = re.compile(
    r"(?im)(?:^|(?<=\s))©\s*20\d{2}\s+scuole\s*migranti\b"
    r"|(?im:^\s*informativa sintetica sul trattamento dei dati personali per l['’]utilizzo dei cookie\b)"
)
WEB_JSON = re.compile(r'(?m)^\s*(?=\{\s*"(?:prefetch|prerender)"\s*:)')


def description_text(original):
    """Remove page artifacts while preserving the original working text if unsure."""
    text = original
    if HTML.search(text):
        parser = DescriptionText()
        parser.feed(text)
        parser.close()
        if parser.hidden:  # An unclosed block has an unknown boundary.
            return original
        text = "".join(parser.text)
    footer = BOILERPLATE.search(text)
    if footer:
        text = text[:footer.start()]
    for marker in reversed(list(WEB_JSON.finditer(text))):
        start = marker.end()
        try:
            _, length = json.JSONDecoder().raw_decode(text[start:])
        except (ValueError, RecursionError):
            continue
        text = text[:marker.start()] + "\n" + text[start+length:]
    if text == original:
        return original
    normalized = re.sub(r"\n{3,}", "\n\n", text).strip()
    return normalized or original



def propose(field, original, day_dash=None):
    """Use only known formatting rules and keep unsupported text visible for review."""
    if not original:
        return Proposal(original, original, "missing")
    value = original
    if field == "address":
        parts = address_parts(original.strip())
        if not parts.get("street") or not parts.get("city"):
            return Proposal(original, original, "review")
        value = formatted_address(parts)
    elif field in {"hours", "contacts"}:
        value, fields = hours(original, day_dash) if field == "hours" else contacts(original)
        if not fields:
            return Proposal(original, original, "review")
        if field == "hours" and any(part.get("note") for part in fields):
            return Proposal(original, original, "ambiguous", fields)
        return Proposal(original, value, "changed" if value != original else "unchanged", fields)
    elif field == "offer" and ";" in original:
        value = "; ".join(part.strip() for part in original.split(";") if part.strip())
    elif field == "description":
        value = description_text(original)
    return Proposal(original, value, "changed" if value and value != original else "unchanged")
