"""Find declared offerings in an imported service's original sources."""

import re
import unicodedata

from ...preview.taxonomy import public_vocabulary
from ..document_rows import ALIAS


OFFERINGS = {term["code"]: term["label"] for term in public_vocabulary()["offers"]}
OFFERINGS["inglese"] = "Corsi di inglese"
OFFERINGS["corso-patente"] = "Corso di preparazione alla patente"
OFFERINGS["teoria-patente"] = "Preparazione all’esame di teoria della patente"
ITALIAN = re.compile(
    r"\b(?:cors[oi]\s+(?:gratuit[oi]\s+)?(?:di\s+|d[’'])|scuola\s+(?:di\s+|d[’']))"
    r"(?:lingua\s+italian[ao]|italiano)\b", re.I
)
ENGLISH = re.compile(r"\b(?:cors[oi]|lezioni|laboratori[oi])\s+(?:di\s+|d[’'])(?:lingua\s+)?inglese\b", re.I)
ENGLISH_HOURS = re.compile(
    r"^\s*(?:[-•]\s*)?inglese\b\s*[,.:–-]\s*"
    r"(?:lun|mar|mer|gio|ven|sab|dom)[\wìí]*\b[^;\r\n]{0,80}\b(?:[01]?\d|2[0-3])[:.][0-5]\d\b", re.I
)
THEORY = re.compile(
    r"\b(?:(?:cors[oi]|lezioni)\s+(?:di\s+)?)?(?:preparazione\s+(?:(?:all[’']|per\s+l[’'])?esame\s+(?:di\s+)?)?|"
    r"(?:cors[oi]|lezioni)\s+(?:di\s+)?)"
    r"(?:teori[ac]\w*\b.{0,45}\bpatente\b|patente\b.{0,35}\bteoria\b)", re.I
)
DRIVING_COURSE = re.compile(
    r"\b(?:cors[oi]|lezioni)\s+(?:di\s+preparazione\s+all[ae]\s+|per\s+(?:(?:conseguire|prendere)\s+)?(?:la\s+)?)patente\b", re.I
)
NEGATION = re.compile(r"\b(?:non\s+(?:offriamo|organizziamo|eroghiamo|sono\s+previsti|si\s+tengono)"
                      r"|nessun\w*|non\s+previst\w*|non\s+disponibil\w*)\b", re.I)
REFERENCE = re.compile(r"\b(?:orientamento|rinvi[oa]|informazioni)\s+(?:ai|per\s+i|sui|sul)\s+corsi?\b", re.I)
AUDIENCE = re.compile(r"\bper\s+(?:sol[ie]\s+)?(?:donne|uomini|minori|adulti|bambini|ragazzi|migranti|rifugiati)\b", re.I)
PAGE_END = re.compile(r"(?m)^(?:©|Informativa (?:sintetica|privacy)|\{\s*\"prefetch\")")
CLAUSE = re.compile(r"[\r\n;]+|(?<=[.!?])\s+(?=[A-ZÀÈÉÌÒÙ])")
DECLARATION = re.compile(r"\b(?:offriamo|offre|organizziamo|organizza|eroga|prestazioni\s*:)\s+", re.I)
MARKUP = re.compile(r"<[^>]*>")
TAXONOMY_LABELS = {label.casefold(): code for code, label in OFFERINGS.items()
                   if code not in {"italiano", "inglese", "corso-patente", "teoria-patente"}}
TAXONOMY_LABEL = re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, sorted(TAXONOMY_LABELS, key=len, reverse=True))) + r")(?!\w)", re.I)


def folded(value):
    """Compare explicit written labels independent of punctuation and accents."""
    return re.sub(r"\W+", " ", unicodedata.normalize("NFKD", value or "").encode("ascii", "ignore").decode().casefold()).strip()


def existing_codes(labels):
    """Recognize current taxonomy offerings and earlier authored equivalents."""
    result = set()
    codes = {folded(label): code for code, label in OFFERINGS.items()}
    for label in labels:
        key = folded(label)
        if key in codes:
            result.add(codes[key])
        if key in {"italiano", "corso di italiano", "corsi di italiano", "corso di lingua italiana",
                   "corsi di lingua italiana"}:
            result.add("italiano")
        if key == "inglese" or ENGLISH.search(label):
            result.add("inglese")
        if key == "teoria patente" or THEORY.search(label):
            result.add("teoria-patente")
        elif DRIVING_COURSE.search(label):
            result.add("corso-patente")
    return result


def matching_declarations(field, passage):
    """Use exact taxonomy labels for explicit listings and wording-specific rules."""
    if match := ITALIAN.search(passage):
        yield "italiano", match
    if match := THEORY.search(passage):
        yield "teoria-patente", match
    elif match := DRIVING_COURSE.search(passage):
        yield "corso-patente", match
    if match := ENGLISH.search(passage) or ENGLISH_HOURS.search(passage):
        yield "inglese", match
    written = MARKUP.sub("", passage).strip(" \t:•–-.")
    heading = field.strip().casefold() in ALIAS["offer"] + ALIAS["name"]
    for match in TAXONOMY_LABEL.finditer(passage):
        if (heading and written.casefold() == match[0].casefold()) or DECLARATION.search(passage[:match.start()]):
            yield TAXONOMY_LABELS[match[0].casefold()], match


def declarations(sources):
    """Yield the exact original passages that explicitly declare each offering."""
    results = {}
    for field, raw in sources:
        text = PAGE_END.split(raw, maxsplit=1)[0]
        for passage in CLAUSE.split(text):
            if NEGATION.search(passage) or REFERENCE.search(passage):
                continue
            for code, match in matching_declarations(field, passage):
                context = tuple(sorted({folded(found[0]) for found in AUDIENCE.finditer(passage)}))
                start = max(0, match.start() - 70)
                end = min(len(passage), max(match.end() + 85, start + 210))
                evidence = {"field": field, "quote": passage[start:end].strip(), "context": list(context)}
                claims = results.setdefault(code, [])
                if evidence not in claims:
                    claims.append(evidence)
    return {code: claims[:4] for code, claims in results.items()}
