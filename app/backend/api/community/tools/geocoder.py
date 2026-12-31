"""Process bounded local geocoding jobs without claiming canonical positions."""

import asyncio
from dataclasses import asdict, dataclass, field
import re
import time
from uuid import UUID

from psycopg import Error as DatabaseError

from ...transport.exceptions import TransportError
from ....http import Failure
from ....geocoding.anncsu import Anncsu
from ....geocoding.geocoder import Geocoder
from ....geocoding.models import AddressInput, ResolutionRequest
from ....geocoding.normalization import normalize_address
from ..document_mapping import address_parts
from .wand import civic_display, formatted_address


class LocalCivicMatch:
    """Require an exact normalized civic in the server-selected local catalogue."""

    async def lookup(self, address):
        """The civic source for this scoped tool is ANNCSU."""
        return {"status": "missing", "points": []}

    async def match(self, address, candidates):
        """Match civic, normalized street and municipality without fuzzy admission."""
        def key(value):
            """Compare the same explicit civic components in both source values."""
            return tuple(" ".join(part.split()).casefold()
                         for part in (value.country, value.municipality, value.street, value.civic))

        return [point for point in candidates if key(address) == key(
            Geocoder(self).normalize(AddressInput(point.line1, point.municipality, point.country)))]


@dataclass
class Job:
    """Track independently reviewable rows for one local worksheet request."""

    id: UUID
    preparation: UUID
    actor: str
    signature: tuple
    total: int
    finished: float | None = None
    rows: list = field(default_factory=list)
    status: str = "queued"
    choices: dict = field(default_factory=dict)

    def summary(self):
        """Return progress without transferring row-level inputs and observations."""
        return dict(id=str(self.id), total=self.total, completed=len(self.rows), status=self.status)

    def snapshot(self, versions):
        """Mark mismatched results before exposing any saved input from them."""
        rows = [row if versions.get(row["item"]) == row["version"] else {
            key: row[key] for key in ("item", "version", "name")
        } | {"status": "stale"} for row in self.rows]
        return {**self.summary(), "rows": rows}


async def street_alternatives(catalogue, parts):
    """Report censused full street names sharing the abbreviated source name."""
    kind, *name = parts["street"].casefold().split()
    if not name:
        return []
    query = f"{parts['street']} {parts['number']}"
    found = await asyncio.to_thread(catalogue.suggest, query=query)
    alternatives = []
    for item in found.get("suggestions", ()):
        street = item.get("address", {}).get("street", "")
        tokens = street.casefold().split()
        if not tokens or tokens[0] != kind or not set(name).issubset(tokens[1:]) or tokens[1:] == name:
            continue
        result = await asyncio.to_thread(catalogue.map_point, street_id=item["street_id"],
                                         snapshot_id=found["snapshot_id"], civic=parts["number"])
        if result.get("point_kind") == "source_civic" and result.get("map_point"):
            alternatives.append(f"{street.title()}, {parts['number']}")
    return list(dict.fromkeys(alternatives))



def street_key(street):
    """Match only equivalent full street names without relying on search rank."""
    street = re.sub(r"\bsan\s+([aeiou])", r"sant'\1", street.casefold())
    return re.sub(r"[^\w]+", "", street)


async def street_point(catalogue, parts):
    """Use a representative point only for a uniquely matched full street."""
    provider = Anncsu(catalogue, allow_approximate_coordinates=True)
    address = Geocoder(None).normalize(AddressInput(parts["street"], parts["city"]))
    result = await provider.search(address, time.monotonic()+8, "worksheet")
    candidates = [point for point in result.candidates
                  if point.precision == "street" and not point.address_fields.get("civic")
                  and street_key(point.address_fields.get("street") or "") == street_key(parts["street"])]
    streets = {point.catalogue_evidence.get("street_id") for point in candidates}
    return candidates[0] if candidates and len(streets) == 1 else None


async def locate(resources, row):
    """Validate the territory and offer a labelled representative street point if needed."""
    if row["protected"]:
        return {"status": "protected"}
    address = row["address"]
    parts = address_parts(address.strip())
    city = parts.get("city")
    if not city:
        # A comma and an explicit locality can establish coverage before civic resolution.
        street, separator, tail = address.rpartition(",")
        if separator and street.strip() and re.fullmatch(r"(?:[0-9]{5}\s+)?[^\W\d_][^,;\d]*", tail.strip()):
            city = re.sub(r"^[0-9]{5}\s+", "", tail.strip())
    if city and city.casefold() != "roma":
        return {"status": "outside_coverage"}
    if not all(parts.get(part) for part in ("street", "number", "city")):
        return {"status": "missing_number" if city and not re.search(r"\d", address.partition(",")[0]) else "review_address"}
    if not resources.address_catalog:
        return {"status": "unavailable"}
    geocoder = Geocoder(LocalCivicMatch(), (Anncsu(resources.address_catalog),), mode="batch")
    result = await geocoder.resolve(ResolutionRequest(normalize_address({
        "street": re.sub(r"\bsan\s+([aeiou])", r"sant'\1", parts["street"], flags=re.I),
        "civic": parts["number"], "city": parts["city"], "country": "IT", "original": address,
    })))
    point = next((candidate for candidate in result.candidates if candidate.id == result.selected), None)
    if point is None or result.assessment != "reliable_candidate":
        alternatives = []
        if result.outcome == "missing":
            try:
                alternatives = await asyncio.wait_for(street_alternatives(resources.address_catalog, parts), 6)
                if not alternatives:
                    point = await street_point(resources.address_catalog, parts)
            except (TimeoutError, Failure, DatabaseError, OSError):
                pass
        status = "ambiguous" if len(alternatives) > 1 else "review_address" if alternatives else result.outcome
        if status != "missing" or point is None or point.precision != "street":
            return {"status": status, "reasons": list(result.reasons), "alternatives": alternatives}
    else:
        status = "found"
    point = asdict(point)
    official = point.get("address_fields", {})
    normalized = formatted_address({
        "street": civic_display(official.get("street") or parts["street"]),
        "number": (official.get("civic") or parts["number"]) if status == "found" else None,
        "city": official.get("city") or parts["city"],
        "postal_code": official.get("zip") or parts.get("postal_code") or row.get("postal_code"),
    })
    postal = official.get("zip") or parts.get("postal_code") or row.get("postal_code")
    details = {"status": status, "point": point, "normalized_address": normalized, "postal_code": postal,
               "postal_source": "ANNCSU" if official.get("zip") else "source" if postal else None,
               "estimated": status == "missing", "requested_civic": parts["number"], "transport": "unavailable", "lines": [], "transport_sources": []}
    coordinates = {"row": (point["longitude"], point["latitude"])}
    try:
        reader = resources.transport_for(None, points=lambda: coordinates)
        nearby = await asyncio.to_thread(reader.nearby_transit, coordinates)
    except (OSError, ValueError, DatabaseError, TransportError):
        return details
    details["transport"] = nearby.get("availability", "unavailable")
    details["lines"] = nearby.get("places", {}).get("row", [])[:12]
    details["transport_sources"] = nearby.get("sources", [])
    return details


class LocalJobs:
    """Keep a single local worker and a bounded history for the app's lifespan."""

    def __init__(self):
        """Own background tasks and results independently of browser requests."""
        self.jobs = {}
        self.tasks = {}
        self.worker = asyncio.Lock()

    def prune(self):
        """Expire finished jobs with no access after one hour."""
        for key, job in list(self.jobs.items()):
            if job.finished is not None and time.monotonic() - job.finished > 3600:
                del self.jobs[key]

    def start(self, job, rows, resources):
        """Start the one task owned by this request, without waiting for providers."""
        key = (job.actor, job.preparation, job.id)
        self.jobs[key] = job
        task = asyncio.create_task(self.run(job, rows, resources))
        self.tasks[key] = task
        task.add_done_callback(lambda finished: self.tasks.pop(key, None) if self.tasks.get(key) is finished else None)

    async def discard(self, key):
        """Remove a job from its owner's queue and stop further row processing."""
        self.jobs.pop(key, None)
        task = self.tasks.get(key)
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def run(self, job, rows, resources):
        """Resolve only the frozen, authorized selection against public local readers."""
        async with self.worker:
            job.status = "running"
            try:
                for row in rows:
                    try:
                        result = await locate(resources, row)
                    except Exception:
                        result = {"status": "unavailable"}
                    job.rows.append({**row, **result})
            finally:
                job.status = "finished"
                job.finished = time.monotonic()

    async def close(self):
        """Cancel owned jobs before application readers close."""
        tasks = list(self.tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self.jobs.clear()
