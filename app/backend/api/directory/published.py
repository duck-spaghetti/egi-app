"""Project the same authorized service and binding versions into both public surfaces."""

from dataclasses import dataclass
from uuid import UUID

from .catalogue import PublicCatalogue
from .exceptions import DirectoryError
from .projection import weekly_days


def label(value):
    """Display an approved wording without inventing a classification."""
    if isinstance(value, dict):
        return next((str(value[k]) for k in ("label", "name", "text", "code", "value") if value.get(k)), "")
    return str(value or "")


def names(items):
    """Keep distinct approved values in presentation order."""
    return " · ".join(dict.fromkeys(filter(None, map(label, items))))


def point(place):
    """Give Map only the explicitly released location coordinates, in GeoJSON order."""
    approved = place.get("point")
    if approved and approved.get("longitude") is not None and approved.get("latitude") is not None:
        return {"type": "Point", "coordinates": [approved["longitude"], approved["latitude"]]}
    return None


def effective(row, site):
    """A missing key inherits the common value. An explicit empty array clears it."""
    fields = ("contacts", "prestations", "conditions", "costs", "directions", "schedules")
    common = {key: row.get(key, []) for key in fields}
    return {**common, **(site or {}).get("specific", {})}


def days(schedules):
    """Preserve closed days, unknown days and overnight intervals in the Map model."""
    return weekly_days([
        dict(scope_code=schedule["scope"], iso_weekday=day["weekday"], day_state=day["state"],
             opens_at=slot.get("opens"), closes_at=slot.get("closes"), end_day_offset=slot.get("end_day_offset", 0))
        for schedule in schedules for day in schedule["days"] for slot in day["intervals"] or [{}]
    ])


def contacts(rows):
    """Carry through only the contact components already permitted by the reader."""
    return [dict(entry, type=entry["channel"], is_active=True) for entry in rows]


def place_projection(row, site, instant):
    """Retain the typed location ID separately from its service association."""
    place = site["place"]
    facts = effective(row, site)
    return dict(place, id=place["location_id"], geometry=point(place), binding_id=site["binding_id"],
                effective_contacts=contacts(facts["contacts"] + row["linked_contacts"]),
                effective_offers=facts["prestations"], effective_conditions=facts["conditions"],
                hours_display=dict(days=days(facts["schedules"]), canonical_opening=site["opening"],
                                   evaluated_at=instant, verification=row["verification"]),
                binding_version=site["binding_version"], contacts=contacts(place.get("contacts", [])),
                specific=site.get("specific", {}), opening=site.get("opening"))


def vocabulary(rows):
    """List only concepts in the selected public release using the resolved language."""
    axes = {"need": "needs", "offer": "offers", "access": "access", "audience": "audiences",
            "meal": "meal_times", "level": "course_levels", "path": "paths"}
    result = {key: [] for key in axes.values()}
    distinct = {entry["term_id"]: entry for row in rows for entry in row["classifications"]}
    for entry in sorted(distinct.values(), key=lambda item: (item["code"], item["term_id"])):
        group = axes.get(entry["axis"])
        if group:
            data = dict(entry, slug=entry["code"])
            if group == "needs":
                data.update(id=len(result[group]) + 1, area_id=1, color="#466b70",
                            icon_path="/static/assets/icons/default/default.svg")
            result[group].append(data)
    return result


def map_card(row, view, terms):
    """Keep a single listing and all permitted bindings, without assigning a first site."""
    sites = [place_projection(row, site, view.context["instant"]) for site in row["places"]]
    site = sites[0] if len(sites) == 1 else None
    facts = effective(row, row["places"][0] if site else None)
    opening = site["opening"] if site else row["opening"]
    ids = {term["term_id"] for term in row["classifications"]}
    categories = [term for term in terms["needs"] if term["term_id"] in ids]
    remote = row["delivery_mode"] in ("online", "telephone")
    section = "directory" if remote else "services" if any(p["geometry"] for p in sites) else "needs_position"
    source = [dict(value, source_name=value["name"], source_url=value.get("homepage"), is_primary=i == 0)
              for i, value in enumerate(row["sources"])]
    return dict(view.identity, id=row["id"], revision_id=row["version"], version=row["version"],
                name=row["name"], service_title=row["name"], description=row.get("description"),
                place_id=site["id"] if site else None, place=site, places=sites, site_count=len(sites),
                matching_binding_ids=row["matching_binding_ids"], classifications=row["classifications"],
                category=categories[0] if categories else None, needs=[c["code"] for c in categories],
                offers=facts["prestations"], conditions=facts["conditions"],
                contacts=contacts(facts["contacts"] + row["linked_contacts"]),
                organizers=[dict(value, id=value["organization_id"]) for value in row["organizations"]],
                delivery_mode=row["delivery_mode"], operational_status=row["status"], sources=source,
                verification=row["verification"], canonical_opening=opening, opening_evaluated_at=view.context["instant"],
                hours_display=dict(days=days(facts["schedules"]), canonical_opening=opening,
                                   evaluated_at=view.context["instant"], verification=row["verification"]),
                placement={"section": section}, data_status="approved_canonical_local",
                source_code="canonical", cost_note=row.get("fees"), access=row.get("application_process"),
                content=row["wording"])


def delivery_id(row, site):
    """Bind the CSV selection to a listing, its version and one optional association."""
    return "/".join((row["id"], row["version"], site["binding_id"] if site else ""))


def community_card(row, site):
    """Flatten one authorized delivery for the Community table and CSV."""
    place = site["place"] if site else {}
    geometry = point(place)
    facts = row["effective"] if "effective" in row else effective(row, site)
    category = next((value["label"] for value in row["classifications"] if value["axis"] == "need"), "")
    hours = days(facts.get("schedules", []))
    text = " · ".join(day["label"] + " " + ", ".join(i["label"] for i in day["intervals"])
                      for day in hours if day["intervals"])
    return dict(id=delivery_id(row, site), service_id=row["id"], version=row["version"],
                binding_id=site["binding_id"] if site else None, location_id=place.get("location_id"),
                name=row["name"], organization=names(row["organizations"]), organizations=row["organizations"],
                description=row.get("description"), place=place.get("name", ""), address=place.get("address") or "",
                point=geometry["coordinates"][::-1] if geometry else None, category=category,
                offers=list(filter(None, map(label, facts.get("prestations", [])))),
                hours=text, access=row.get("application_process") or names(facts.get("conditions", [])),
                audience=row.get("eligibility"), cost=names(facts.get("costs", [])) or row.get("fees"),
                source=names(row["sources"]), delivery_mode=row["delivery_mode"],
                contacts=" · ".join(c["value"] for c in facts.get("contacts", []) + row["linked_contacts"]))


def triples(rows):
    """Select each visible delivery once, including a null binding for remote services."""
    return {delivery_id(row, site): dict(id=row["id"], version=row["version"],
                                        binding_id=site["binding_id"] if site else None)
            for row in rows for site in row["places"] or [None]}


@dataclass(frozen=True)
class PublishedDirectory:
    """Resolve the request's explicit publication, never a global current catalogue."""

    reader: PublicCatalogue
    catalogue: UUID | None
    territory: UUID | None = None
    release: UUID | None = None
    expected: UUID | None = None

    def _selection(self, language):
        """Require one UUID, even when only one catalogue exists."""
        return self.reader.selection(self.catalogue, language, territory=self.territory, release=self.release)

    def areas(self):
        """List published wizard choices with no implicit territory."""
        return self.reader.areas()

    def services(self, selection):
        """Use consistent authorized detail for each service in one bounded list."""
        if selection.area_id != 1:
            raise DirectoryError(404)
        with self._selection(selection.language) as view:
            rows = view.rows(limit=selection.limit)
            terms = vocabulary(rows)
            return [map_card(row, view, terms) for row in rows]

    def detail(self, identifier, language):
        """Recheck visibility and an optional expected listing version."""
        with self._selection(language) as view:
            row = view.detail(identifier, self.expected)
            return map_card(row, view, vocabulary([row]))

    def vocabulary(self, language):
        """Return translated facets for this catalogue, excluding hidden listings."""
        with self._selection(language) as view:
            return vocabulary(view.rows(detail=False))

    def points(self):
        """Offer public positions only when a service scope has been selected."""
        with self._selection("it") as view:
            return {site["place"]["location_id"]: tuple(geometry["coordinates"])
                    for row in view.rows(detail=False) for site in row["places"]
                    if (geometry := point(site["place"]))}
