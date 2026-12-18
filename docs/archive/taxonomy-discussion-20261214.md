# EGI taxonomy decisions

Current decision register for need names and category boundaries. Marco reopened
the previous vocabulary on 13 December 2026. Categories are discussed against the
source analyses (retained workspace evidence: `.scratch/taxonomy-redesign-20261213/README.md`), under the
[accepted EGI pipeline direction](../adr/project/0015-map-sources-to-egi-before-hsds-and-editorial-resolution.md).
Only entries explicitly marked accepted below are settled. Source labels and
recommendations do not establish additional EGI categories or equivalences.

## Accepted current taxonomy — 14 December 2026

Marco confirmed the revised taxonomy and requested that it be fixed as the
current version before source mapping/canonical contracts and HSDS projections.
This section supersedes earlier category proposals below. Subcategories remain
extensible; the listed offerings are the agreed working structure, not an
instruction to infer undocumented activities or split services per label.

| Order | Category | Initial offerings / branches |
| --- | --- | --- |
| 1 | Cibo | Pasti sul posto; Pasti da asporto; Spesa e pacchi alimentari |
| 2 | Dormire | Accoglienza notturna; Alloggio e accoglienza residenziale |
| 3 | Igiene e beni essenziali | Docce; Lavanderia; Barbiere e cura personale; Prodotti e kit igienici; Abbigliamento e scarpe; Coperte e biancheria; Beni per bambini |
| 4 | Salute | Cure mediche e farmaci; Salute mentale; Dipendenze; Accesso all'assistenza sanitaria |
| 5 | Protezione | Violenza e maltrattamenti; Tratta e sfruttamento; Accoglienza protetta; Tutela dei minori |
| 6 | Supporto legale e documenti | Documenti e pratiche amministrative; Permessi di soggiorno e protezione internazionale; Consulenza e assistenza legale; Pratiche previdenziali e assistenziali; Ricorsi e tutela dei diritti |
| 7 | Lavoro | Orientamento e ricerca; CV e candidature; Intermediazione e collocamento; Formazione professionale; Lavoro autonomo e impresa; Tutela sul lavoro |
| 8 | Istruzione e formazione | Italiano; Altre lingue; Alfabetizzazione e istruzione di base; Sostegno allo studio; Altri percorsi formativi |
| 9 | Ascolto e orientamento | Ascolto e primo contatto; Orientamento ai servizi; Accompagnamento e supporto nelle pratiche; Orientamento abitativo; Orientamento a contributi e prestazioni |

No standalone Casa/Abitare or Aiuti economici category. Housing guidance belongs
to orientation; evidenced tenancy/eviction support to legal/document assistance.
Pension/benefit application help is distinct from direct cash provision. Guides
remain information, and institution/contact entries do not imply a service.
Salute mentale and Dipendenze are visible branches under Salute; Protezione is
distinct. The same service may answer several needs without duplication.
Audience, delivery mode, admission, cost, provider/venue type and course level
remain separate axes. Ascolto e orientamento can also be a cross-cutting entry.

Authorization: work in the existing source chats through Fonte → EGI Standard
(mapping) → EGI Canonico → HSDS, then design deduplication, and report in the
morning. The shared execution record is
the overnight contract work (retained workspace evidence: `.scratch/prototypes/egi-contracts-20261214/README.md`).
Concrete review artifacts do not silently replace installed runtime contracts,
execute migrations, merge identities, publish services or authorize delivery.

## Latest discussion: annotated source review — 13 December 2026

### Latest user decisions: housing and legal support

Marco rejects **Casa/Abitare as a standalone category**. Housing guidance can
belong to Ascolto e orientamento; actual tenancy/eviction assistance can belong
to **Supporto legale e documenti**, the user-selected replacement for the proposed
Documenti e diritti label. Classify the offered assistance, not every union or
housing guide as a service. Guides remain contextual information. The earlier
housing category/subcategory proposals below are superseded for the current
navigation; overnight accommodation remains distinct from housing advice.

**Aiuti economici is not adopted.** It was an assistant proposal prompted mainly
by DOVE's Pensioni resource: 56 records comprising 11 INPS offices, 27 patronati,
10 SPI CGIL social desks and 8 information/procedure records. DOVE Casa also
contains rent/utility-benefit guides. These observations do not establish direct
cash-grant services. The label and a separate category require discussion; do not
infer adoption or direct financial aid from the source section name. Earlier ISEE/
tax-assistance examples are not established by these counts and require their own
record evidence.

Marco supplied a new working outline while annotating Helpinet and DOVE. It
reopens the presentation of food as three offerings: **Mensa sociale / pasto sul
posto**, **Distribuzione pasti**, and **Generi alimentari / pacchi / spesa**,
under a possible **Alimentazione / Cibo** name. The earlier two-way food decision
below remains its decision history; the new outline is a proposal being evaluated,
not an accepted replacement. A service may offer more than one of these activities.

The outline also considers Igiene (showers, laundry, possible hygiene kits,
barber), a separate clothing/blankets/material-goods need, Salute mentale apart
from Salute, Lavoro, Istruzione, Orientamento e Ascolto, and Protezione. Dormire's
subdivision is being revisited against actual reception services. The omission of
Casa/Abitare and Documenti/diritti from this outline does not establish their
removal. All these additions, names and boundaries remain under discussion.

A naming proposal from this review is **Vestiti e beni essenziali**, with clothes
and blankets separated from hygiene. Hygiene kits remain with Igiene; underwear
kits and other material aid need an explicit item-based boundary. This is a
proposal, not an adopted replacement for Marco's “Goods?” working label.

Audience, admission route, contribution/price, delivery mode and source headings
are evaluated separately from need and offering. In particular, LGBTQ+ reception
audience is not automatically a distinct accommodation offering. Source selection,
field scope and catalogue destinations are tracked in
the annotated source review (retained workspace evidence: `docs/source-selection.md`).

## Accepted: Mangiare — 13 December 2026

Direct user confirmation: “Confermo Mangiare con le due distinzioni come
sottocategorie”. The confirmed need includes both prepared meals and food supplies,
with these two subcategories:

| Subcategory | Confirmed boundary |
| --- | --- |
| Ricevere un pasto pronto | Prepared meals, consumed on site, taken away or distributed in the street |
| Procurarsi alimenti | Food parcels, groceries and access to food through solidarity emporia |

Breakfast/lunch/dinner, on-site/takeaway/itinerant delivery, access conditions and
cost remain separate information, rather than extra sibling subcategories under
this decision. Multiple activities and their applicability remain retained.
This does not create another service per subcategory or authorize automatic
classification, inclusion of previously excluded source material, or publication.

The labels above preserve the confirmed discussion wording. Marco also requested
a subsequent renaming proposal; final presentation labels across the taxonomy
remain to be discussed. No replacement name has been adopted.

Evidence: Helpinet food analysis (retained workspace evidence: `.scratch/proposals/helpinet/import-selection-review-20261213/cibo-quality-r01/README.md`),
Helpinet taxonomy report (retained workspace evidence: `.scratch/taxonomy-redesign-20261213/helpinet/analysis.md`),
DOVE taxonomy report (retained workspace evidence: `.scratch/taxonomy-redesign-20261213/dove/analysis.md`).

## Accepted: Dormire versus Casa/Abitare — 13 December 2026

Direct user confirmation: “Sì, confermo la distinzione tra Dormire e Casa/Abitare”.
Dormire concerns obtaining an actual bed or accommodation; Casa/Abitare concerns
finding or retaining a home, including tenancy and housing support. These are
distinct need boundaries. Names are working labels pending the requested naming
review; this decision establishes no new source-to-category automatic mapping.

Dormire's two subcategories are **accepted**, by direct user confirmation:
“Sì, confermo le due sottocategorie di Dormire, con naming da rivedere alla fine”.

| Accepted subcategory (working name) | Boundary |
| --- | --- |
| Accoglienza notturna | Accommodation specifically provided for the night, with its own admission/exit conditions |
| Alloggio e accoglienza residenziale | A stay in an accommodation setting, including day-and-night residential reception or temporary lodging when actually evidenced |

Helpinet's night and h24 labels support considering this distinction, but an h24
label alone does not establish duration, availability or unrestricted arrival.
DOVE's night reception, reception houses and lodging for patients' relatives supply
additional cases. A generic reception-centre label without enough detail remains
unresolved within Dormire rather than being assigned a guessed subcategory.
Audience, price, admission route, length of stay and health/family context are
separate descriptive dimensions. Clinical residential treatment, protected refuge
and daytime-only facilities require their own boundary discussion.

Evidence: Helpinet accommodation analysis (retained workspace evidence: `.scratch/proposals/helpinet/import-selection-review-20261213/dormire-quality-r01/README.md`)
and the DOVE taxonomy report linked above. Final display naming remains open.

## Historical proposal: Casa/Abitare subcategories — standalone category rejected

Native evidence: Helpinet has six explicit Orientamento abitativo observations,
five under Ascolto and one under Lavoro. DOVE's Casa resource contains twenty
records: three ERP/housing-assistance records, fourteen eviction/tenant-support
records (including thirteen named union offices), one rent-support procedure,
one utility-support procedure and one ATER management/information record. Four
are explicitly procedure-only. Record counts are not counts of housing vacancies
or independently identified local services.

| Proposed subcategory (not accepted) | Scope |
| --- | --- |
| Orientamento e accesso alla casa | Housing guidance, support with housing-access routes and public-housing applications when evidenced |
| Tutela e gestione dell'abitazione | Tenant advice, contracts, eviction disputes and assistance with managing an existing tenancy/public dwelling |
| Sostegno economico per la casa | Assistance concerning rent, arrears and domestic utility costs |

These are content-based proposals, not automatic native-label mappings. Legal
and income-support overlaps remain to discuss with their respective need categories.
A procedure/article remains contextual information until an actual service and
delivery relationship are evidenced. No available home or immediate assignment
is inferred from an office, institution or application procedure.

This register records domain decisions only. JSON identifiers, schemas, mapping
tables, database changes, migrations, UI implementation and delivery require
their approved specification/execution scope. Existing artifacts are unchanged.
