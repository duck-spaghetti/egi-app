"""Keep staff intake, private corrections and reversible review commands explicit."""

from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from pydantic import Field, model_validator

from .catalogue_actions import Action, Reason, Revision


class ManualService(Action):
    """Send a manually proposed service only to its catalogue's Segnalazioni sheet."""

    requires = ("report_submit",)
    catalogue_id: UUID
    request_id: UUID
    name: str = Field(min_length=2, max_length=180)

    def perform(self, db):
        """Keep a staff proposal private even when public intake is closed."""
        result = db.execute("SELECT api.report_submit(%s,%s,'new_service',%s)",
                            (self.catalogue_id, self.request_id, Jsonb([dict(name=self.name)]))).fetchone()[0]
        return dict(report_id=result)


class Report(Action):
    """Bind all decisions to the reviewed revision of the entire report."""

    catalogue_id: UUID
    report_id: UUID
    revision: Revision
    reason: Reason


class PrepareReport(Report):
    """Open one independently resumable worksheet without accepting its item."""

    requires = ("report_prepare",)
    entry_id: UUID
    request_id: UUID

    def perform(self, db):
        """Let the provider own the link, the initial pin and the retry receipt."""
        args = self.catalogue_id, self.report_id, self.entry_id, self.revision, self.request_id, self.reason
        return db.execute("SELECT api.report_prepare(%s,%s,%s,%s,%s,%s)", args).fetchone()[0]


def report_detail(db, catalogue, report):
    """Read the authorized report without contact details on the bound connection."""
    return db.execute("SELECT api.report_detail(%s,%s)", (catalogue, report)).fetchone()[0]


def requires_sheet(report, actor):
    """Keep the original intact for a visitor, a routed suggestion or another author's proposal."""
    return (report["kind"] == "new_service"
            and (bool(report.get("visitor_parent")) or report["actor_id"] != actor)
            and not any(event["action"] == "prepare" for event in report["history"]))


def report_item(db, catalogue, report):
    """Follow the private working decision once present, even if its grants since expired."""
    prepared = next((row["details"] for row in report["history"] if row["action"] == "prepare"), None)
    if prepared:
        return prepared["preparation_id"], prepared["item_id"]
    intake = db.execute("SELECT api.catalogue_overview(%s)->>'intake_id'", (catalogue,)).fetchone()[0]
    return intake, report["item_id"]


class Relocate(Report):
    """Recompute every geographical assignment from an explicit point."""

    requires = ("report_relocate",)
    lat: float = Field(ge=-90, le=90, strict=True)
    lon: float = Field(ge=-180, le=180, strict=True)

    def perform(self, db):
        """SQL retains retired assignments and the reason for relocation."""
        revision = db.execute("SELECT api.report_relocate(%s,%s,%s,%s,%s,%s)",
                              (self.catalogue_id, self.report_id, self.revision,
                               self.lon, self.lat, self.reason)).fetchone()[0]
        return dict(revision=revision)


class Route(Report):
    """Create one linked service or listing report, preserving the original receipt."""

    requires = ("visitor_route",)
    request_id: UUID
    name: str = Field(min_length=2, max_length=180)
    version: UUID | None = None
    binding: UUID | None = None

    def perform(self, db):
        """Never guess which version or site the visitor meant."""
        destination = dict(kind="new_service", entries=[dict(name=self.name)])
        if self.version:
            destination.update(kind="listing", version=str(self.version))
            if self.binding:
                destination["binding"] = str(self.binding)
        elif self.binding:
            raise HTTPException(422)
        child = db.execute("SELECT api.visitor_route(%s,%s,%s,%s,%s,%s)",
                           (self.catalogue_id, self.report_id, self.revision, self.request_id,
                            Jsonb(destination), self.reason)).fetchone()[0]
        return dict(report_id=child)


class Decision(Report):
    """Keep correction, acceptance and subsequent publication separate."""

    requires = ("report_action", "report_detail")
    entry_id: UUID
    decision: Literal["defer", "resume", "dismiss", "reopen", "resolve", "accept", "correction"]
    version: UUID | None = None

    @model_validator(mode="after")
    def check_version(self):
        """Require the independently saved version only on a corrective or accepting action."""
        if (self.decision in ("accept", "correction")) != (self.version is not None):
            raise ValueError("invalid_decision")
        return self

    def perform(self, db):
        """Verify assignment, revision and target while recording the decision."""
        revision = db.execute("SELECT api.report_action(%s,%s,%s,%s,%s,%s,%s)",
                              (self.catalogue_id, self.report_id, self.entry_id, self.revision,
                               self.decision, self.reason, self.version)).fetchone()[0]
        return dict(revision=revision)


class CorrectService(Report):
    """Correct the reviewed version in the report’s active preparation."""

    requires = ("catalogue_overview", "report_detail", "preparation_save", "report_action")
    request_id: UUID
    entry_id: UUID
    expected: UUID
    body: dict

    def perform(self, db, report):
        """Correct the authorized snapshot and roll back if the revision changed."""
        if report["kind"] != "new_service" or report["revision"] != self.revision:
            raise HTTPException(409)
        prep, _ = report_item(db, self.catalogue_id, report)
        item = dict(key=str(self.report_id), expected=str(self.expected), kind="service", state="ready", body=self.body)
        saved = db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                           (prep, self.request_id, Jsonb([item]), self.reason)).fetchone()[0]
        version = saved["items"][0]["item_version"]
        revision = db.execute("SELECT api.report_action(%s,%s,%s,%s,'correction',%s,%s)",
                              (self.catalogue_id, self.report_id, self.entry_id, self.revision,
                               self.reason, version)).fetchone()[0]
        return dict(version=version, revision=revision)


class ReviseListing(Action):
    """Revise an exact working listing with attributed, reviewed field choices."""

    requires = ("revise_listing",)
    catalogue_id: UUID
    listing_id: UUID
    expected: UUID
    body: dict
    choices: dict
    reason: Reason

    def perform(self, db):
        """A changed working listing still needs separate approval and activation."""
        return db.execute("SELECT api.revise_listing(%s,%s,%s,%s,%s,%s)",
                          (self.catalogue_id, self.listing_id, self.expected, Jsonb(self.body),
                           Jsonb(self.choices), self.reason)).fetchone()[0]
