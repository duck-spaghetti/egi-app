"""Sectioned service directories. Retain the paths of every assertion in the intake."""

from html import unescape
import re


def plain(value):
    return unescape(re.sub(r"<[^>]*>", " ", str(value or ""))).replace("\xa0", " ").strip()


def at(record, path):
    for k in path:
        record = record[k]
    return record


def path_label(path):
    return " › ".join(str(x + 1) if isinstance(x, int) else x for x in path)


def chapters(rows, chapter, config, point):
    street_section = False
    for i, raw in enumerate(rows):
        section = raw.get("sub_sezione") or raw.get("sub_section") or ""
        name = plain(raw.get("nome")).lstrip("- ").strip()
        address = raw.get("indirizzo") or {}
        via = plain(address.get("via"))
        city = plain(address.get("citta"))
        phones = raw.get("contatti") or {}
        access = raw.get("accesso") or {}
        title = plain(raw.get("sottotitolo"))
        desc = plain(raw["i18n"]["descrizione"].get("it"))
        text = " ".join([name, title, desc])
        terms = {}
        paths = {}
        context = []

        def record(key, *path):
            paths.setdefault(key, []).append(list(path))

        def offer(term, *path):
            label = at(raw, path)
            terms[label] = term
            record("label:" + label, *path)

        for j, label in enumerate(raw.get("servizi") or []):
            value = config["service"].get(label.casefold())
            if value:
                offer(value, "servizi", j)
            else:
                terms[label] = None
                record("label:" + label, "servizi", j)
        for j, label in enumerate(raw["i18n"].get("tag", {}).get("it") or []):
            value = config["tag"].get(chapter, {}).get(label.casefold())
            if value:
                offer(value, "i18n", "tag", "it", j)
        if section:
            record("kind", "sub_sezione" if raw.get("sub_sezione") else "sub_section")

        def explicit(term, pattern, check=True):
            if not check:
                return
            for path in [("nome",), ("sottotitolo",), ("i18n", "descrizione", "it")]:
                value = plain(raw.get(path[0])) if len(path) == 1 else desc
                match = re.search(pattern, value, re.I)
                if match and not re.search(
                    r"\b(?:non|senza|nessun[ao]?)\b[^.!?;\n]{0,40}$", value[: match.start()], re.I
                ):
                    label = match.group()
                    terms[label] = term
                    record("label:" + label, *path)
                    return

        if chapter == "sanita":
            explicit(
                "Visita specialistica",
                r"visite specialistiche",
                section == "SERD" and "Riabilitazione di dipendenze" in desc,
            )
            explicit(
                "Assistenza territoriale di salute mentale (CSM)",
                r"\bCSM\b|centro di salute mentale",
                section in ["CSM", "Centro di Salute Mentale"],
            )
            explicit("Degenza psichiatrica ospedaliera (SPDC)", r"\bSPDC\b", section == "SPDC")
            explicit(
                "Gruppo di auto-aiuto",
                r"gruppo di auto[- ]?aiuto",
                section == "Servizi per Giocatori d'Azzardo",
            )
            explicit(
                "Gruppo di auto-aiuto",
                r"gruppi di auto[- ]?aiuto|riunione gruppo NA|gruppo .*?di narcotici anonimi",
            )
        if chapter in ("ascolto", "immigrati", "documenti"):
            explicit(
                "Consulenza e assistenza legale",
                r"(?:sportello|consulenza|assistenza|aiuto) legale|assistenza in pratiche amministrative e legali",
            )
        if chapter == "ascolto":
            explicit("Accoglienza diurna", r"centro diurno per minori")
            explicit("Documenti e pratiche amministrative", r"assistenza in pratiche amministrative")
        if chapter == "giudiziari":
            explicit("Accoglienza", r"offre accoglienza a persone in regime di arresti domiciliari")
        if chapter == "casa":
            explicit("Consulenza e assistenza legale", "assistenza legale e tutela inquilini")
        if chapter == "immigrati":
            explicit("Italiano", r"corsi? di italiano|corso di italiano", section != "Biblioteche")
        if chapter == "ascolto":
            explicit("Ritorno volontario assistito", "ritorno volontario assistito")
            explicit("Sportello lavoro", "sportello lavoro")
            explicit(
                "Ascolto e primo contatto", "centro di ascolto", title.casefold() == "centro di ascolto"
            )
            explicit("Ritorno volontario assistito", "assistenza al ritorno volontario")
            if "distribuzione colazione, viveri e vestiti" in desc.casefold():
                explicit("Pasti pronti", "colazione")
                explicit("Generi alimentari", "viveri")
                explicit("Abbigliamento e scarpe", "vestiti")
        if chapter == "documenti":
            explicit("Orientamento al lavoro", "centro di orientamento al lavoro")
            explicit("Ricorsi e tutela dei diritti", "tutela diritti detenuti")
            if "servizi offerti" in desc.casefold() and "tossicodipendenza" in desc.casefold():
                explicit("Centro diurno", "centro diurno")
                explicit("Pasti pronti", "pasti caldi")
                explicit("Docce", "docce")
                explicit("Lavanderia", "lavanderia")
                explicit("Supporto psicologico", "sostegno psicologico")
                explicit("Orientamento ai servizi", "orientamento e accompagnamento ai servizi")
        if chapter == "immigrati":
            explicit(
                "Documenti e pratiche amministrative",
                "pratiche di cittadinanza|procedure cittadinanza italiana|atti anagrafici di nascita|registrazione nascite estere|riconoscimento (?:di )?documenti italiani",
                section == "uffici_istituzionali",
            )
            explicit(
                "Alfabetizzazione e istruzione di base",
                "alfabetizzazione e licenza media|corsi di alfabetizzazione",
                section == "Scuole di Italiano per immigrati",
            )
            explicit(
                "Italiano",
                "corsi di alfabetizzazione e italiano",
                section == "Scuole di Italiano per immigrati",
            )
            explicit("Orientamento socio-legale", "sportello socio-legale")
            explicit("Supporto psicologico", "sportello psicologico")

        if chapter == "curarsi":
            explicit(
                "Alloggio per familiari di persone in cura o ricoverate",
                r"per familiari di pazienti",
                section.lower() == "case di accoglienza",
            )
            explicit(
                "Visita di medicina generale",
                r"visite di medicina generale",
                section == "Ambulatori medici",
            )
            explicit("Visita dentistica", r"ambulatorio odontoiatrico", section == "Ambulatori medici")
            explicit("Cure palliative in hospice", r"cure palliative", section == "Hospice")
        if chapter == "lavoro":
            explicit(
                "Intermediazione e collocamento", r"\bcollocamento\b", section == "Centri per l'Impiego"
            )
            explicit("Lavoro autonomo e impresa", "sportello informativo dedicato alle imprese")
            explicit("Tutela sul lavoro", "vertenze e conteggi")
            explicit("CAF e patronato", r"\bpatronato\b", section == "Assistenza Sindacale e Patronati")
            explicit("Orientamento al lavoro", "orientamento al lavoro", section.startswith("COL -"))
        if chapter == "documenti":
            explicit(
                "Documenti e pratiche amministrative",
                r"servizio anagrafico|rilascio (?:dei |di )?certificati",
                bool(re.search("Edicola autorizzata|^Municipio ", name, re.I)),
            )
        if chapter == "pensioni":
            explicit(
                "Pratiche previdenziali e assistenziali",
                r"pratiche pensionistiche|pensioni, prestazioni assistenziali",
                section == "Sedi INPS",
            )
        if (
            chapter == "ascolto"
            and section == "Centri di ascolto parrocchiali"
            and "Ascolto e primo contatto" not in terms.values()
        ):
            offer("Ascolto e primo contatto", "sub_sezione" if raw.get("sub_sezione") else "sub_section")
        if chapter == "mangiare" and "per la strada" in section:
            street_section = True
        title_only = raw.get("solo_intestazione") or not name
        employment = section == "Agenzie di lavoro interinale"
        agency = employment and not (
            via
            and "presentarsi con curriculum" in plain(access.get("modalita")).lower()
            and "somministrazione" in desc.lower()
        )
        if employment and not agency:
            explicit("Intermediazione e collocamento", "somministrazione")
            record("label:somministrazione", "accesso", "modalita")

        guide = (
            title_only
            or street_section
            or agency
            or section
            in [
                "Procedure / Come fare",
                "Informazioni",
                "Cercare lavoro online",
                "Biblioteche",
                "Ospedali",
            ]
        )
        if (
            not via
            and not any(phones.get(k) for k in ("telefoni", "email", "sito"))
            and not any(terms.values())
        ):
            guide = True
        protected = bool(
            re.search(
                r"anti.?violenza|tratta_sfruttamento|vittime di tratta|casa rifugio|indirizzo (?:segreto|riservato)|anti.?tratta|accoglienza protetta|struttura protetta|casa di fuga",
                text + " " + section,
                re.I,
            )
        )
        reason = ""
        org = plain(raw.get("ente_gestore"))
        record("name", "nome")
        if org:
            record("organization", "ente_gestore")
        if chapter == "mangiare" and not via and re.match(r"^Via ", name):
            via = name
            record("address", "nome")
            parent = next(
                (n for n in range(i - 1, -1, -1) if not raw_title(rows[n]).startswith("-")), None
            )
            if parent is not None and raw_title(rows[parent]) == "Circolo San Pietro":
                org = raw_title(rows[parent])
                context.append(["organization", parent, ["nome"]])
                context.append(["name", parent, ["nome"]])
                name = org + " · " + via
                reason = "Conferma che la filiale dipende dal gestore citato prima del suo indirizzo."
            else:
                reason = "Indica il gestore della sede citata nel titolo."
        elif via:
            record("address", "indirizzo", "via")
        if city:
            record("address", "indirizzo", "citta")
        if chapter == "mangiare" and org == "Caritas Diocesana di Roma" and "mensa" in name.lower():
            reason = "Confronta le condizioni di accesso comuni e quelle della mensa."
            heading = next(
                (
                    n
                    for n in range(i - 1, -1, -1)
                    if rows[n].get("solo_intestazione") and org in plain(rows[n].get("intestazione"))
                ),
                None,
            )
            if heading is not None:
                context.append(["instructions", heading, ["intestazione"]])
        mode = "onsite" if via else "check"
        if re.search("itinerant|unità mobile", section + " " + name, re.I):
            mode = "mobile"
        if chapter == "dormire":
            reason = "Verifica la sede effettiva e come si richiede il posto."
        if chapter == "immigrati" and re.search(r"\bonline\b|rete di scuole", text, re.I):
            reason = "Distingui i corsi della sede dall’offerta della rete o a distanza."
        if chapter == "immigrati" and "corso" in name.casefold() and "iscrizioni in " in desc.casefold():
            reason = "La fonte indica la sede delle iscrizioni. Verifica dove si tiene il corso."
        if chapter == "mangiare" and name == "Circolo San Pietro":
            reason = "Distingui il ritiro dei buoni dalla distribuzione dei pasti."
        if (
            chapter == "lavarsi"
            and section == "lavanderie"
            and "Docce" in terms.values()
            and "doccia" not in raw.get("servizi", [])
        ):
            reason = "Controlla se è offerta anche la doccia."
        if re.search(
            r"momentaneamente|sospes[oaie]|temporaneamente(?! presenti)|trasferit[oaie]|fino al \d|esclusivamente online|chius[oa] per",
            text,
            re.I,
        ):
            reason = "Verifica il periodo e la sede indicati nella descrizione."
        if (
            section == "SERD"
            and "Riabilitazione di dipendenze" in desc
            and "visite specialistiche" in desc
        ):
            reason = "La descrizione delle visite ricorre in più SERD. Verifica quali sono disponibili in questa sede."
        if section == "Servizi territoriali ASL":
            reason = "Verifica quali prestazioni sono documentate per questa sede. La descrizione ricorre in più distretti."
        if guide:
            reason = (
                "Distribuzione in strada esclusa dalla selezione."
                if street_section
                else (
                    "Intestazione o istruzioni generali."
                    if title_only
                    else "Elenco o informazione generale. Individua una prestazione e un accesso prima di creare una scheda."
                )
            )
        if protected:
            reason = "Verifica un eventuale punto di accesso pubblico distinto."
            desc = via = city = ""
            context = []
        values = {}
        for field, path in [
            ("description", ("i18n", "descrizione", "it")),
            ("cost", ("accesso", "costo")),
            ("audience", ("target_dettaglio",)),
            ("hours", ("orari", "testo")),
            ("access", ("accesso", "modalita")),
        ]:
            try:
                v = plain(at(raw, path))
            except (TypeError, KeyError):
                v = ""
            if v and not protected:
                values[field] = v
                record(field, *path)
        if not values.get("cost") and access.get("gratuito") is True and not protected:
            values["cost"] = "Gratuito"
            record("cost", "accesso", "gratuito")
        for field, key in [("email", "email"), ("site", "sito")]:
            val = plain(phones.get(key))
            values[field] = [val] if val and not protected else []
            if values[field]:
                record(field + ":0", "contatti", key)
        values["phone"] = []
        if not protected:
            for j, item in enumerate(phones.get("telefoni") or []):
                key = "display" if item.get("display") else "numero"
                number = plain(item.get(key))
                if number and number not in values["phone"]:

                    def digits(x):
                        return re.sub(r"\D", "", re.sub(r"^(?:\+39|0039)", "", str(x)))

                    if item.get("numero") and digits(number) != digits(item["numero"]):
                        # Only retain a complete, matching main number. Never infer the shortened alternatives.
                        parts = re.split(r"\s*[-–]\s*", number)
                        if (
                            len(parts) > 1
                            and len(digits(item["numero"])) >= 7
                            and digits(parts[0]) == digits(item["numero"])
                            and all(re.fullmatch(r"\d{1,5}", x) for x in parts[1:])
                        ):
                            index = "phone:" + str(len(values["phone"]))
                            record(index, "contatti", "telefoni", j, "numero")
                            record(index, "contatti", "telefoni", j, key)
                            values["phone"].append(plain(item["numero"]))
                            continue
                        record("phoneConflict", "contatti", "telefoni", j, "numero")
                        record("phoneConflict", "contatti", "telefoni", j, key)
                        if not guide:
                            reason = "Due numeri diversi nella stessa voce. Controlla il telefono prima di usarlo."
                        continue
                    record("phone:" + str(len(values["phone"])), "contatti", "telefoni", j, key)
                    if item.get("note"):
                        record("phone:" + str(len(values["phone"])), "contatti", "telefoni", j, "note")
                    values["phone"].append(number)
        if guide:
            terms = {}
        yield dict(
            identity=plain(raw.get("id")),
            name="" if guide else name,
            organization=org,
            address=via,
            city=city,
            labels=list(terms),
            kind=section,
            guideTerms={k: v for k, v in terms.items() if v},
            paths=paths,
            context=context,
            protected=protected,
            sourcePoint=None if protected else point(address.get("lat"), address.get("lon")),
            mode=mode,
            caution=reason,
            evidence=(
                "\n".join(filter(None, [name, title, section, desc or plain(raw.get("intestazione"))]))
                if not protected
                else "Dati riservati."
            ),
            **values
        )


def raw_title(row):
    return plain(row.get("nome"))
