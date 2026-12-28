"""Versioned, evidence-preserving adapters for the operator worksheet."""

import csv, io, json, re, hashlib, subprocess
from collections import Counter, defaultdict
from pathlib import Path
from .address_normalization import normalize_address

ROOT = Path(__file__).resolve().parent
RULES = json.loads((ROOT / "recipes.json").read_text())
TERMS = json.loads((ROOT / "terms.json").read_text())
LOOKUP = {k.casefold(): k for k in TERMS} | {k.casefold(): v for k, v in RULES["aliases"].items()}
assert set(LOOKUP.values()) <= TERMS.keys()


def digest(data):
    """Fingerprint immutable bytes."""
    return hashlib.sha256(data).hexdigest()


def clean(s):
    """Trim without dropping line boundaries."""
    return str(s or "").replace("\xa0", " ").strip()


def records(data):
    """Decode bounded JSON or delimited text, rejecting empty and malformed inputs."""
    text = data.decode("utf-8-sig").strip()
    if text.startswith(("[", "{")):
        rows = json.loads(text, parse_constant=lambda k: (_ for _ in ()).throw(ValueError()))
        if isinstance(rows, dict):
            rows = rows.get("features", rows.get("strutture"))
    else:
        reader = csv.DictReader(
            io.StringIO(text), delimiter=max(",;\t", key=text.partition("\n")[0].count)
        )
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames):
            raise ValueError()
        rows = list(reader)
    if (
        not isinstance(rows, list)
        or not 1 <= len(rows) <= 3000
        or not all(isinstance(r, dict) and r and None not in r for r in rows)
    ):
        raise ValueError("Scegli un CSV con intestazioni o un elenco JSON da 1 a 3.000 righe.")
    return rows


def point(lat, lng):
    """Keep geographic pairs separate from accepted coordinates."""
    try:
        a, b = float(lat), float(lng)
        if -90 <= a <= 90 and -180 <= b <= 180:
            return [a, b]
    except (ValueError, TypeError):
        pass


def comparable_schedule(text):
    """Compare exact ordered day, level and time tokens, never infer day ranges."""
    text = re.sub(r"\b(?:dalle|alle|ore)\b", " ", text.casefold())
    text = re.sub(r"(?<!\d)0?(\d{1,2})[.:](\d\d)\b", r" \1:\2 ", text)
    return re.findall(r"\d+:\d+|[a-zà-ÿ0-9]+", text)


def course_directory(rows, extra):
    """Reuse the archived extractor. Local keys preserve offers without page links."""
    raw = [
        (
            r
            if "extended_data" in r
            else dict(r, extended_data=list(r.items()), site_page=None, acquisition={})
        )
        for r in rows
    ]
    script = ROOT / "extraction/schools/profile-extract.mjs"
    result = json.loads(
        subprocess.check_output(
            ["node", script], input=json.dumps(raw).encode(), timeout=60, stderr=subprocess.PIPE
        )
    )
    for r, p in zip(rows, result, strict=True):
        text = p["SM · corsi mappa"]
        detail = p["SM · corsi pagina"]
        proof = p["SM · evidenza corsi"]
        offer = proof["offer"]
        caution = ""
        if not offer:
            if re.search(r"\bi corsi (riprenderanno|riaprono)", text, re.I):
                offer = "Corsi · " + clean(r["name"])
                caution = "Solo avviso di riapertura. Verifica corso e periodo prima di includere."
            else:
                caution = (
                    "Solo sede, senza offerta documentata."
                    if not text
                    else "Avviso senza indicazioni sufficienti sul corso."
                )
        elif re.search(r"\bestiv|chius[aei]|riapr|202[0-5]\b", text + " " + detail, re.I):
            caution = "Controlla il periodo di attività indicato dalla fonte."
        aligned = bool(text and detail and comparable_schedule(text) == comparable_schedule(detail))
        hours = p["orari_offerta_fonte"]
        if aligned and re.search(r"\d[.:]\d\d", text):
            hours = text
        audience = next(
            (
                m[0]
                for m in re.finditer(
                    r"\b(?:per donne(?: straniere)?|dai \d+ anni|per minori)\b", text, re.I
                )
            ),
            "",
        )
        if re.search(r"per donne e uomini", text, re.I):
            audience = ""
        remote = bool(re.search(r"\bonline\b|a distanza|da remoto", text + " " + detail, re.I))
        contacts = p["SM · recapiti candidati"]

        def values(kind):
            """Retain the list of source channels without publishing personal labels."""
            return list(
                dict.fromkeys(
                    c["value"] for c in contacts["map"] + contacts["page"] if c["tipo"] == kind
                )
            )

        yield dict(
            identity=p["id_offerta_fonte"],
            name=offer,
            organization=clean(p["SM · ente candidato"]),
            address=clean(r["address"]),
            labels=["Corsi di italiano"] if proof["offer"] else [],
            hours=hours,
            audience=audience,
            description="",
            caution=caution,
            mode="check" if remote else "onsite",
            sourcePoint=point(p["latitudine_sede"], p["longitudine_sede"]),
            site=[p["url_sede_fonte"]] if p["url_sede_fonte"] else [],
            phone=values("phone"),
            email=values("email"),
            claims=[text, detail],
            scope="Sede",
            discrepancy=proof["disagreement"] and not aligned,
            evidence=text or detail or clean(r.get("layer") or r.get("sezione")),
        )


def service_directory(rows, extra):
    """Join only unique observations on three equal contextual fields."""
    observations = defaultdict(list)
    for f in extra:
        q = f["properties"]
        if q["kind"] == "servizio":
            observations[(q["nome_breve"], q["indirizzo"], q["tipo"])].append(f)
    keys = [(r["nome"], r["posizione"]["indirizzo"], r["tipologia"]) for r in rows]
    counts = Counter(keys)
    for r, key in zip(rows, keys):
        pos = r["posizione"]
        coords = pos.get("coordinate") or {}
        match = observations[key]
        item = match[0] if counts[key] == len(match) == 1 else {}
        mp = item.get("properties", {})
        flags = [k for k, v in r["criteri_accesso"].items() if v]
        labels = [x["nome"] for x in r["prestazioni"]]
        hours = "\n".join(
            day.capitalize()
            + " "
            + ", ".join(clean(t.get("inizio")) + "–" + clean(t.get("fine")) for t in times)
            for day, times in (r["orari_apertura"] or {}).items()
            if times
        )
        mode = (
            "mobile"
            if pos["itinerante"]
            else "check" if "servizio_online" in flags or "online" in key[2].lower() else "onsite"
        )
        audience = {
            "donna",
            "uomo",
            "migranti",
            "minori",
            "minori_non_accompagnati",
            "migranti_forzati",
            "over_65",
            "senza_fissa_dimora",
            "disabili",
            "nuclei_familiari",
            "neomaggiorenni",
            "maggiorenne",
            "18_50",
            "donna_in_gravidanza",
        }
        costs = {"a_pagamento", "con_contributo"}

        def labels_for(selected):
            """Only positive source flags make a claim."""
            return ", ".join(k.replace("_", " ") for k in flags if k in selected)

        yield dict(
            identity=clean(r["identifier"]),
            name=" · ".join(filter(None, [key[0], key[2]])),
            organization=clean(r["ente"]),
            address=clean(key[1]),
            city=clean(r["citta"]),
            place=clean(key[0]),
            labels=labels,
            kind=key[2],
            hours=hours,
            sourcePoint=point(coords.get("lat"), coords.get("lng")),
            phone=r["numeri_telefono"] or [],
            email=list(filter(None, [r.get("email"), r.get("email_2")])),
            site=list(filter(None, [mp.get("sito_web")])),
            mapId=mp.get("id"),
            mapPoint=(item.get("geometry") or {}).get("coordinates", [])[::-1],
            crosswalk="Univoco" if item else "Ambiguo" if match else "Assente",
            access=labels_for(set(flags) - audience - costs),
            audience=labels_for(audience),
            cost=labels_for(costs),
            description=clean(r.get("descrizione")),
            mode=mode,
            evidence=", ".join(labels) or key[2],
        )


def flat(rows, mapping):
    """Use only named columns; unrecognized information stays in the dataset."""
    for r in rows:
        v = {k: clean(r.get(field)) for k, field in mapping.items()}
        for k in ["phone", "email", "site", "labels"]:
            v[k] = [s.strip() for s in v.get(k, "").split(";") if s.strip()]
        v["sourcePoint"] = point(r.get("lat"), r.get("lng"))
        v["evidence"] = v.get("description") or ", ".join(v["labels"])
        yield v


def address_fields(r):
    """Separate the civic identifier from the location without inventing a city."""
    text = r.get("address", "") or ""
    expanded = re.sub(r"^V\.(?=[A-Z])", "Via ", text)
    expanded = re.sub(r"^Vle\s+", "Viale ", expanded, flags=re.I)
    n = normalize_address(expanded)
    # The donor parser deliberately recognizes only a short list of road types.
    match = re.fullmatch(
        r"((?:Circonvallazione|Lungomare|Piazzetta|Salita) [^,]+),\s*(\d+[A-Za-z]?),?\s+(?:(\d{5}) )?Roma(?: RM, Italia)?",
        expanded,
        re.I,
    )
    if not n.street and match:
        r.update(street=match[1], number=match[2], city="Roma", postal=match[3] or "")
        if expanded.endswith(" RM, Italia"):
            r.update(province="RM", country="IT")
    if expanded != text:
        r["normalization"] = expanded
    for k, v in [
        ("street", n.street),
        ("number", n.civic),
        ("city", n.city),
        ("postal", n.zip),
        ("province", n.metadata.get("province_code")),
        ("country", n.country),
    ]:
        if not r.get(k):
            r[k] = v or ""
    if n.city and r["city"].casefold() != n.city.casefold():
        r["addressConflict"] = True


def build(payload, extra=b"", mapping=None):
    """Produce one traceable disposition for every input, including source-only records."""
    rows = records(payload)
    sha = digest(payload)
    profile = next((x for x in RULES["profiles"] if set(x["requires"]) <= rows[0].keys()), {})
    chapter = RULES["guide"]["editions"].get(sha)
    if chapter:
        profile = {
            "source": "DOVE · " + chapter.capitalize(),
            "edition": "2027",
            "adapter": "guide",
            "hash": sha,
        }
    adapter = profile.get("adapter", "flat")
    if extra and digest(extra) != profile.get("companion"):
        raise ValueError("Il file complementare non corrisponde a questa ricetta.")
    headers = {k.lower().strip(): k for k in rows[0]}
    if mapping is None:
        mapping = {
            k: next(headers[x] for x in fields if x in headers)
            for k, fields in RULES["fields"].items()
            if any(x in headers for x in fields)
        }
    if adapter == "guide":
        from .guide import chapters

        items = list(chapters(rows, chapter, RULES["guide"], point))
    elif adapter == "flat":
        items = list(flat(rows, mapping))
    else:
        items = list(
            {"course_directory": course_directory, "service_directory": service_directory}[adapter](
                rows, records(extra) if extra else []
            )
        )
    ids = Counter(r.get("identity") for r in items)
    seen = {}
    for i, (r, original) in enumerate(zip(items, rows, strict=True), 1):
        for k in [
            "name",
            "organization",
            "address",
            "place",
            "description",
            "hours",
            "access",
            "audience",
            "cost",
            "kind",
            "caution",
        ]:
            r.setdefault(k, "")
        r.setdefault("mode", "onsite")
        r.setdefault("scope", "Servizio")
        r["row"] = i
        r["key"] = sha + ":" + str(i)
        r["origin"] = r.get("identity") or r["key"]
        r["terms"] = list(
            dict.fromkeys(LOOKUP[x.casefold()] for x in r["labels"] if x.casefold() in LOOKUP)
        )
        if adapter == "guide":
            r["terms"] = list(dict.fromkeys(r["guideTerms"].values()))
            assert set(r["terms"]) <= TERMS.keys()
        r["suggestion"] = next(
            (RULES["suggest"][x] for x in [*r["labels"], r["kind"]] if x in RULES["suggest"]), ""
        )
        if r["suggestion"] == "Accoglienza" and r["kind"] != "Centro di accoglienza":
            r["suggestion"] = ""
        if r["kind"] == "Distribuzione generi alimentari" and "Distribuzione" not in r["labels"]:
            r["suggestion"] = ""
        r["protected"] = r.get("protected", False) or bool(
            re.search(
                r"casa rifugio|indirizzo (?:segreto|riservato)|anti.?tratta|accoglienza protetta|struttura protetta|centro antiviolenza|accoglienza lgbtqi|indirizzo segreto|casa di fuga",
                json.dumps(original, ensure_ascii=False),
                re.I,
            )
        )
        fp = digest(json.dumps(original, sort_keys=True).encode())
        if fp in seen:
            r["copy"] = seen[fp]
        elif r.get("identity") and ids[r["identity"]] > 1:
            r["collision"] = True
        seen.setdefault(fp, i)
        address_fields(r)
        if r["street"] in RULES["streets"] and r["city"].casefold() == "roma":
            r["normalization"] = r["street"] + " → " + RULES["streets"][r["street"]]
            r["street"] = RULES["streets"][r["street"]]
        if profile.get("hash") != sha:
            r["unconfirmed"] = True
        if not r["name"] and not r["caution"]:
            r["caution"] = "Nessun servizio riconoscibile. Indica il nome e la fonte."
    return dict(
        id=sha,
        columns=list(dict.fromkeys(k for row in rows for k in row)),
        source=profile.get("source", ""),
        edition=profile.get("edition", "") if profile.get("hash") == sha else "",
        recipe=adapter,
        reading=RULES["edition"] if adapter == "guide" else None,
        configuration=RULES,
        mapping=mapping if adapter == "flat" else {},
        rows=items,
        rev=1,
        history=[],
        undo=[],
        pending=True,
    )
