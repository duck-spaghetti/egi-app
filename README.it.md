# EGI

**Italiano** | [English](README.md)

**In sviluppo** · [Guida ai rilasci](docs/releasing.md)

EGI aiuta le persone a trovare servizi sul territorio e chi cura il catalogo a
trasformare le informazioni delle fonti in schede verificate. Affianca una mappa
dei servizi a un percorso Community per preparare, controllare e pubblicare le informazioni.

Questo repository contiene l’applicazione e presenta il progetto EGI nel suo insieme.
Il software attuale viene sviluppato e verificato localmente; il rilascio in produzione
e la pubblicazione dei dati sui servizi richiedono approvazioni distinte.

## Funzioni disponibili

- Mappa dei servizi con ricerca, filtri, schede di dettaglio e viste 2D e 3D opzionale.
- Informazioni con indicazione delle fonti, contatti, orari e dettagli specifici per sede,
  mantenendo visibili dati mancanti e incertezze.
- Livelli geografici e dei trasporti, quando sono presenti i relativi dati e configurazioni.
- Raccolte personali e copie offline, con stati espliciti di aggiornamento e ritiro.
- Preparazione e modifica dei dati in Community, proposte di interpretazione,
  cronologia delle versioni e revisione.
- Flussi configurati di moderazione, pubblicazione controllata e segnalazione privata degli errori.

Queste funzioni hanno prerequisiti diversi per l’ambiente di esecuzione e il database.
Lo spazio Community locale, attivato esplicitamente, e l’applicazione ordinaria hanno
confini di accesso distinti: la disponibilità nel codice non implica che siano attivi
in un servizio pubblico.

## Come si compone il progetto

| Componente | Responsabilità |
| --- | --- |
| egi-app | Map e Community, orchestrazione dell’applicazione e presentazione. |
| egi-db | Dati canonici PostgreSQL/PostGIS e contratti controllati di lettura e scrittura. |
| egi-importer | Acquisizione e trasformazione delle fonti, sincronizzazione, trasporti e costruzione dei dati cartografici. |
| egi-sources-roma | Catalogo delle fonti e prove di estrazione conservate. |
| egi-reviewer | Revisione manuale e compatibilità storica; l’interpretazione Community appartiene ora all’app. |

Le fonti diventano informazioni attribuite; chi cura il catalogo verifica i dati di
lavoro prima della pubblicazione. La mappa pubblica legge le informazioni pubblicate
selezionate. L’[architettura](docs/architecture.md) descrive i percorsi implementati e
la distinta evoluzione futura da fonti a EGI/HSDS già approvata.

## Per approfondire

- [Architettura e responsabilità dei componenti](docs/architecture.md)
- [Glossario](GLOSSARY.md), [tassonomia adottata](docs/taxonomy.md) e [decisioni di progetto](docs/adr/project/README.md)
- [Convenzioni per contribuire](docs/contributing.md)
- [Guide alle funzioni, allo sviluppo e alle operazioni](docs/README.md)
- [Istruzioni per gli agenti](AGENTS.md)

## Limiti attuali

Prove delle fonti, informazioni di lavoro incomplete, conformità HSDS e pubblicazione
sono stati distinti. Un indirizzo o un punto sulla mappa non dimostrano che un servizio
sia attivo. La tassonomia adottata con nove categorie e il percorso rivisto delle fonti
sono una direzione progettuale: questa documentazione non sostituisce le mappature o
gli schemi attualmente usati dal software.

Catture private, dati cartografici e fixture del database sono prerequisiti separati.
La verifica delle prestazioni su 10.000 schede sintetiche resta rinviata (D08); le
indicazioni su dispositivi, accessibilità e provider reali mantengono i limiti delle
prove registrate. M2b resta in pausa. La [guida allo stato della documentazione](docs/documentation-transition.md)
riporta lo stato e le prove conservate a supporto della documentazione attuale.
