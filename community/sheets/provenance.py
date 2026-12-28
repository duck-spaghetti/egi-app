"""Field evidence for one retained sheet row or one immutable catalogue version."""

import json
import re
from functools import lru_cache

from .intake import digest, records, flat, address_fields
from .positions import LAYER

ADDRESS = ("street", "number", "postal", "city", "province", "country")
CONTACTS = ("phone", "email", "site")
STALE = "La scheda è cambiata. Riaprila per consultare le fonti della nuova versione."


@lru_cache(maxsize=6)
def verified(sha, payload):
    if digest(payload) != sha:
        raise ValueError("Il file originale non corrisponde alla versione conservata.")
    return records(payload)


def original(db, sha):
    row = db.execute("select bytes from originals where sha=%s", (sha,)).fetchone()
    if not row:
        raise ValueError("Originale non disponibile per questa versione.")
    return verified(sha, row[0])


def line_for(text, value, kind):
    """Quote a contact's own line, never another number from the same directory."""
    if kind == "email":
        pattern = r"(?<![\w.+-])" + re.escape(value) + r"(?![\w.-])"
    else:
        digits = re.sub(r"\D", "", value)
        if len(digits) < 6:
            return
        pattern = r"(?<!\d)" + r"[\s()./–-]*".join(digits) + r"(?!\d)"
    match = re.search(pattern, text, re.I)
    if match:
        return text[
            text.rfind("\n", 0, match.start())
            + 1 : (text.find("\n", match.end()) if "\n" in text[match.end() :] else len(text))
        ]


class Evidence:
    def __init__(self, card):
        self.card = card
        self.sources = []
        self.fields = {}
        self.safe = card.get("mode") == "onsite" and not (
            card.get("protected") or card.get("restrictedSite")
        )

    def source(self, name, edition="", row=None):
        meta = dict(name=name, edition=edition, row=row)
        if meta not in self.sources:
            self.sources.append(meta)
        return self.sources.index(meta) + 1

    def add(self, k, s, path, quote, *, compare=False):
        if quote is None or quote == "" or quote == [] or quote == {}:
            return
        item = dict(source=s, path=path, quote=quote, compare=compare)
        entries = self.fields.setdefault(k, [])
        if item not in entries:
            entries.append(item)

    def collect(self, db, p, r, base):
        c = self.card
        n = r["row"]
        raw = original(db, p["id"])[n - 1]
        school = p["recipe"] == "course_directory"
        service = p["recipe"] == "service_directory"
        safe = self.safe and not (r.get("protected") or r.get("restrictedSite") or base.get("protected"))
        s = self.source(p["source"] + (" · Mappa" if school else ""), p["edition"], n)

        def put(k, path, quote, match=True, src=s):
            self.add(k, src, path, quote, compare=not match)

        def same(k):
            return c.get(k) == base.get(k)

        def literal(k, path, quote, src=s):
            if c.get(k):
                put(k, path, quote, same(k), src)

        address_ok = all((c.get(k) or "") == (base.get(k) or "") for k in ADDRESS)
        if safe:
            if service:
                put("address", "Posizione › indirizzo", raw["posizione"]["indirizzo"], address_ok)
                if raw.get("citta"):
                    put("address", "Città", raw["citta"], same("city"))
            elif school:
                put("address", "Indirizzo", raw.get("address"), address_ok)
            else:
                for k in ("address", *ADDRESS):
                    col = p["mapping"].get(k)
                    if col:
                        put("address", col, raw.get(col), address_ok)
        aliases = {k.casefold(): v for k, v in p["configuration"]["aliases"].items()}

        def label_keys(label):
            if label in c["labels"]:
                yield "label:" + str(c["labels"].index(label)), True
            for i, term in enumerate(c["terms"]):
                matches = aliases.get(label.casefold(), label).casefold() == term.casefold()
                if matches or term not in base["terms"]:
                    yield f"term:{i}", matches and term in base["terms"]

        if p["recipe"] == "guide":
            from .guide import at, path_label, plain

            for field, locations in base["paths"].items():
                if field == "address" and not safe:
                    continue
                for path in locations:
                    quote = at(raw, path)
                    label = path_label(path)
                    if field.startswith("label:"):
                        original_label = field[6:]
                        if isinstance(quote, str) and original_label in quote:
                            quote = original_label
                        if original_label in c["labels"]:
                            put("label:" + str(c["labels"].index(original_label)), label, quote)
                        term = base["guideTerms"].get(original_label)
                        if term in c["terms"]:
                            put("term:" + str(c["terms"].index(term)), label, quote)
                    elif ":" in field:
                        channel, index = field.split(":")
                        value = base[channel][int(index)]
                        if value in c[channel]:
                            put(channel + ":" + str(c[channel].index(value)), label, quote)
                    elif field == "kind":
                        put("kind", label, quote)
                    elif field == "phoneConflict":
                        put(field, label, quote, False)
                    elif field == "address":
                        put("address", label, quote, address_ok)
                    elif c.get(field):
                        put(field, label, quote, same(field))
            for field, j, path in base["context"]:
                linked = self.source(p["source"], p["edition"], j + 1)
                quote = at(original(db, p["id"])[j], path)
                if field == "instructions":
                    put("instructions", path_label(path), plain(quote), True, linked)
                elif c.get(field):
                    put(field, path_label(path), quote, same(field), linked)
        elif service:
            literal("name", "Nome", raw.get("nome"))
            if c["name"] != c.get("place") and not c["name"].startswith((c.get("place") or "") + " · "):
                literal("name", "Tipologia", raw.get("tipologia"))
            if safe:
                literal("place", "Nome", raw.get("nome"))
            literal("organization", "Ente", raw.get("ente"))
            literal("description", "Descrizione", raw.get("descrizione"))
            put("kind", "Tipologia", raw.get("tipologia"))
            put("need", "Bisogno", raw.get("bisogno"))
            for j, item in enumerate(raw["prestazioni"]):
                for key, match in label_keys(item["nome"]):
                    put(key, f"Prestazioni › {j+1} › nome", item["nome"], match)
            for i, term in enumerate(c["terms"]):
                if term not in base["terms"]:
                    put(f"term:{i}", "Tipologia", raw.get("tipologia"), False)
            for flag, yes in raw["criteri_accesso"].items():
                if yes:
                    for k in ("access", "cost", "audience"):
                        if c.get(k) and flag.replace("_", " ") in base[k].split(", "):
                            put(k, "Criteri di accesso › " + flag, yes, same(k))
            for day, slots in (raw.get("orari_apertura") or {}).items():
                if slots and c.get("hours"):
                    put("hours", "Orari di apertura › " + day, slots, same("hours"))
            put("mode", "Posizione › itinerante", raw["posizione"].get("itinerante"), same("mode"))
            if raw["criteri_accesso"].get("servizio_online"):
                put("mode", "Criteri di accesso › servizio_online", True, same("mode"))
            phone = [
                (s, f"Numeri di telefono › {j+1}", x)
                for j, x in enumerate(raw.get("numeri_telefono") or [])
            ]
            email = [(s, k, raw.get(k)) for k in ("email", "email_2")]
            sites = []
            if p.get("extra") and base.get("crosswalk") == "Univoco" and base.get("site"):
                for j, feature in enumerate(original(db, p["extra"])):
                    q = feature["properties"]
                    if (
                        q.get("kind"),
                        q.get("id"),
                        q.get("nome_breve"),
                        q.get("indirizzo"),
                        q.get("tipo"),
                    ) == (
                        "servizio",
                        base["mapId"],
                        raw["nome"],
                        raw["posizione"]["indirizzo"],
                        raw["tipologia"],
                    ):
                        sites.append(
                            (
                                self.source(p["source"] + " · Mappa", p["edition"], j + 1),
                                "Servizio › sito_web",
                                q.get("sito_web"),
                            )
                        )
                        break
            for k, options in zip(CONTACTS, (phone, email, sites)):
                for i, value in enumerate(c[k]):
                    for src, path, x in options:
                        if x == value:
                            put(f"{k}:{i}", path, x, True, src)
        elif school:
            ext = {k.strip(): v for k, v in raw.get("extended_data", raw.items())}
            acq = raw.get("acquisition", {})
            page_info = acq.get("page") or {}
            accepted = page_info.get("accepted") is True and re.fullmatch(
                r"https?://(?:www\.)?scuolemigranti\.org/sedi/[^/?#]+/?(?:[?#].*)?",
                page_info.get("final_url") or "",
            )
            page = (raw.get("site_page") or {}) if accepted else {}
            text = page.get("text") or ""
            page_id = (
                self.source(p["source"] + " · Pagina della sede", p["edition"], n) if page else None
            )

            def section(title, end):
                match = re.search(
                    r"(?:^|\n)" + title + r"\s*\n([\s\S]*?)(?=\n(?:" + end + r"|©|\{)|$)", text, re.I
                )
                return match[1] if match else ""

            courses = section("Informazioni sul corso", "La sede sul territorio|Dove si trova")
            contact = section("Contatti", "Informazioni sul corso|La sede sul territorio|Dove si trova")
            org = (page.get("organisation") or {}).get("name")
            if org:
                literal("organization", "Organizzazione › nome", org, page_id)
            if raw.get("name") == base.get("organization") or not org:
                literal("organization", "Nome", raw.get("name"))
            if safe and page.get("address"):
                put(
                    "address",
                    "Indirizzo",
                    page["address"],
                    address_ok and page["address"].strip() == raw.get("address", "").strip(),
                    page_id,
                )
            passages = [(s, "Corsi", ext.get("Corsi")), (page_id, "Informazioni sul corso", courses)]
            if page and not courses:
                passages.extend(
                    (
                        page_id,
                        f"Corso {i+1}",
                        {
                            k: v
                            for k, v in course.items()
                            if k in ("level_raw", "times_raw", "note_raw") and v
                        },
                    )
                    for i, course in enumerate(page.get("courses", []))
                )
            for src, path, x in passages:
                if not x:
                    continue
                if (
                    re.search(r"\b\d{1,2}[:.]\d{2}\b", str(x))
                    and not c.get("hours")
                    and not base.get("hours")
                ):
                    put("courseTimes", path, x, True, src)
                for k in ("name", "hours", "audience"):
                    if c.get(k):
                        if k == "audience" and c[k].casefold() not in str(x).casefold():
                            continue
                        put(k, path, x, same(k) and (k != "hours" or not base.get("discrepancy")), src)
                for key, match in label_keys("Corsi di italiano"):
                    put(key, path, x, match, src)
                if re.search(r"online|a distanza|da remoto", str(x), re.I):
                    put("mode", path, x, same("mode"), src)
            for k in ("phone", "email"):
                for i, value in enumerate(c[k]):
                    for src, x in ((s, ext.get("Contatti")), (page_id, contact)):
                        if x:
                            put(f"{k}:{i}", "Contatti", line_for(x, value, k), value in base[k], src)
            for i, value in enumerate(c["site"]):
                if value in base["site"]:
                    if accepted:
                        put(f"site:{i}", "Indirizzo della pagina", page_info["final_url"], True, page_id)
                    else:
                        put(f"site:{i}", "Link", acq.get("detail_link_raw") or ext.get("Link"))
        else:
            for k, col in p["mapping"].items():
                if k in CONTACTS:
                    for i, value in enumerate(c[k]):
                        if value in base[k]:
                            put(f"{k}:{i}", col, raw.get(col))
                elif k == "labels":
                    for label in base[k]:
                        for key, match in label_keys(label):
                            put(key, col, raw.get(col), match)
                elif k in (
                    "name",
                    "organization",
                    "hours",
                    "description",
                    "cost",
                    "access",
                    "audience",
                    "mode",
                ) or (k == "place" and safe):
                    literal(k, col, raw.get(col))

        # A reviewed classification cites its actual source phrase, not the entire row.
        for label, decision in r.get("decisions", {}).items():
            term = decision["term"]
            if not term or term not in c["terms"]:
                continue
            if decision["field"] == "kind":
                key = "kind"
            elif label in c["labels"]:
                key = "label:" + str(c["labels"].index(label))
            else:
                continue
            dest = "term:" + str(c["terms"].index(term))
            if key == "kind" and p["recipe"] == "guide":
                from .interpret import guide_passage

                path, quote = guide_passage(raw)
                if quote and decision.get("passage") == dict(path=path, quote=quote):
                    self.fields.setdefault(dest, []).append(dict(
                        source=s, path=path, quote=quote, compare=False,
                        editorial=dict(actor=decision["actor"], at=decision["at"],
                                       reason="Prestazione scelta leggendo la singola voce"),
                    ))
                else:
                    self.add(dest, s, path, quote, compare=True)
                continue
            refs = list(self.fields.get(key, []))
            if key != "kind" and label in {"Distribuzione", "Farmaci"}:
                refs.extend(self.fields.get("kind", []))
            for ref in refs:
                if ref["source"] == s and not ref["compare"]:
                    self.fields.setdefault(dest, []).append(
                        dict(
                            ref,
                            editorial=decision | {"reason": "Corrispondenza confermata in preparazione"},
                        )
                    )
        from .interpret import target_fields

        targets = target_fields(c)
        for key, binding in r.get("anchors", {}).items():
            if c.get("protected") or c.get("restrictedSite") or targets.get(key) != binding["target"]:
                continue
            index = self.source(**binding["source"])
            self.fields[key] = [
                x
                for x in self.fields.get(key, [])
                if (x["source"], x["path"], x["quote"]) != (index, binding["path"], binding["quote"])
            ]
            self.fields.setdefault(key, []).append(
                dict(
                    source=index,
                    path=binding["path"],
                    quote=binding["quote"],
                    compare=False,
                    editorial={k: binding[k] for k in ["actor", "at", "reason"]},
                )
            )

    def local(self, row):
        if not self.safe:
            return
        c = self.card
        for item in row.get("candidates") or []:
            if item.get("point") == c.get("point") and c.get("point") and not row.get("manual"):
                s = self.source("ANNCSU · Agenzia delle Entrate / Istat")
                self.add("geo", s, item["id"], item["address"])
                self.add("geo", s, "Riscontro del civico", item["evidence"])
        near = c.get("near") or {}
        if near.get("layer") == LAYER["metadata"]["version"] and near.get("at") == c.get("point"):
            for i, stop in enumerate(near.get("stops", [])):
                hit = STOPS.get(stop["id"])
                if hit and hit[0] == stop["name"] and hit[1] == stop["lines"]:
                    s = self.source("Roma Mobilità · Fermate", LAYER["metadata"]["updated_at"][:10])
                    self.add(f"stop:{i}", s, "Fermata " + stop["id"], hit[0])
                    self.add(f"stop:{i}", s, "Linee", hit[1])


STOPS = {sid: (name, codes) for x, y, name, sid, codes in LAYER["stops"]}


def lookup_item(db, key, catalog, version):
    """Bind to the earliest activation in this uninterrupted run of equal cards."""
    current = None
    for v, items, at in db.execute(
        "select version,items,at from releases where id=%s and version<=%s order by version desc",
        (catalog, version),
    ):
        card = next((x for x in json.loads(items) if x["key"] == key), None)
        if card is None or (current and current != card):
            break
        if not current and v != version:
            break
        current = card
        bound = (
            db.execute(
                "select high from pins where id=%s and version=%s", (catalog, v)
            ).fetchone()

        )
        limit = (
            bound[0]
            if bound
            else db.execute("select max(ordinal) from history where at<=%s", (at,)).fetchone()[0]
        )
    if not current:
        raise ValueError(STALE)
    return current, limit


@lru_cache(maxsize=32)
def _restricted(body):
    return tuple(r for r in json.loads(body)["rows"] if r.get("protected"))


def restricted_rows(body):
    return [dict(row) for row in _restricted(body)]


def evidence(db, key, rev=0, catalog="", version=0):
    card, limit = lookup_item(db, key, catalog, version) if catalog else (None, None)
    loaded = {}

    def read(k):
        pid, number = k.split(":")
        if pid not in loaded:
            if catalog:
                saved = db.execute(
                    "select body from history where id=%s and ordinal<=%s order by ordinal desc limit 1",
                    (pid, limit),
                ).fetchone()
            else:
                saved = db.execute("select body from preparations where id=%s", (pid,)).fetchone()
            first = db.execute(
                "select body from history where id=%s order by ordinal limit 1", (pid,)
            ).fetchone()
            if not saved or not first:
                raise ValueError(STALE)
            loaded[pid] = (json.loads(saved[0]), json.loads(first[0]))
        p, initial = loaded[pid]
        i = int(number) - 1
        if not 0 <= i < len(p["rows"]) or p["rows"][i]["key"] != k:
            raise ValueError(STALE)
        base = initial["rows"][i]
        if p["recipe"] == "guide" and p["rows"][i].get("editionBase"):
            base = base | p["rows"][i]["editionBase"]
        if p["recipe"] == "flat" and p["mapping"] != initial["mapping"]:
            raw = original(db, pid)[i]
            base = next(flat([raw], p["mapping"]))
            address_fields(base)
            base["terms"] = [p["configuration"]["aliases"].get(x, x) for x in base["labels"]]
        return p, p["rows"][i], base

    prep, row, base = read(key)
    if not catalog and prep["rev"] != rev:
        raise ValueError(STALE)
    if not catalog:
        from .editorial import evaluate

        evaluate(
            [prep]
            + [
                {"rows": restricted_rows(blob)}
                for (blob,) in db.execute("select body from preparations where id<>%s", (prep["id"],))
            ]
        )
        card = row
    result = Evidence(card)
    for k in [key, *[item["key"] for item in card.get("merged", [])]]:
        result.collect(db, *read(k))
    if not (card.get("protected") or card.get("restrictedSite")):
        for origin, link in card.get("sharedRefs", {}).items():
            owner, shared, initial = read(origin)
            if shared.get("protected") or shared.get("restrictedSite") or initial.get("protected"):
                continue
            # Rebuild from the retained original, never from another card's derived links.
            original_proof = Evidence(shared)
            original_proof.collect(db, owner, shared, initial)
            for term, passages in link["passages"].items():
                if term not in card["terms"] or term not in shared["terms"]:
                    raise ValueError(STALE)
                refs = original_proof.fields.get("term:" + str(shared["terms"].index(term)), [])
                for passage in passages:
                    if not any(not x["compare"] and x["source"] == 1 and
                               x["path"] == passage["path"] and x["quote"] == passage["quote"]
                               for x in refs):
                        raise ValueError(STALE)
                    idx = result.source(owner["source"], owner["edition"], shared["row"])
                    dest = "term:" + str(card["terms"].index(term))
                    result.fields.setdefault(dest, []).append(dict(
                        **passage, source=idx, compare=False, editorial=dict(
                            actor=link["actor"], at=link["at"],
                            reason="Fonte condivisa per questa prestazione. Orari e accesso restano quelli della scheda.",
                        )
                    ))
    result.local(row)
    return dict(
        key=key,
        rev=rev,
        catalog=catalog,
        version=version,
        recipe=prep["recipe"],
        sources=result.sources,
        fields=result.fields,
        merged=bool(card.get("merged")),
        discrepancy=bool(row.get("discrepancy")),
    )
