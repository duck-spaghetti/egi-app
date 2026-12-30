"""Implement explicit adoption, review and publication intents on the bound editor."""

from typing import Annotated, ClassVar, Literal
from uuid import UUID

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from pydantic import Field, StrictBool, model_validator

from .worksheet import Command


Reason = Annotated[str, Field(min_length=1, max_length=1000)]
Revision = Annotated[int, Field(strict=True, ge=0)]


class Action(Command):
    """Declare the exact application grants to preflight before running the command."""

    requires: ClassVar[tuple[str, ...]]


class CreateCatalogue(Action):
    """Create one private catalogue, with its own intake, under a verified administrator."""

    requires = ("catalogue_create",)
    request_id: UUID
    title: str = Field(min_length=1, max_length=160)
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,99}$")
    territories: list[UUID] = Field(default_factory=list, max_length=500)

    def perform(self, db):
        """Keep the request key stable across retries, including an empty area selection."""
        cid = db.execute("SELECT api.catalogue_create(%s,%s,%s,%s::uuid[])",
                         (self.request_id, self.slug, self.title, self.territories)).fetchone()[0]
        return dict(catalogue_id=cid)


class Policy(Action):
    """Enable only supported text modes and leave all storage settings alone."""

    requires = ("visitor_configure", "intake_setting")
    catalogue_id: UUID
    revision: Revision
    enabled: StrictBool
    general: StrictBool
    new_service: StrictBool
    reason: Reason

    def perform(self, db):
        """Update switches in the same transaction against the reviewed policy revision."""
        patch = Jsonb(dict(general=self.general, new_service=self.new_service))
        revision = db.execute("SELECT api.visitor_configure(%s,%s,%s,%s)",
                              (self.catalogue_id, self.revision, patch, self.reason)).fetchone()[0]
        db.execute("SELECT api.intake_setting(%s,%s,%s)", (self.catalogue_id, self.enabled, self.reason))
        return dict(revision=revision)


class IntakeFreeze(Action):
    """Freeze the catalogue's protected sheet independently of any publication."""

    requires = ("catalogue_overview", "preparation_freeze")
    catalogue_id: UUID
    revision: Revision
    request_id: UUID
    reason: Reason

    def perform(self, db):
        """Use only the server-resolved Segnalazioni identity for this catalogue."""
        prep = db.execute("SELECT api.catalogue_overview(%s)->>'intake_id'", (self.catalogue_id,)).fetchone()[0]
        version = db.execute("SELECT api.preparation_freeze(%s,%s,%s,%s)",
                             (prep, self.request_id, self.revision, self.reason)).fetchone()[0]
        return dict(preparation_id=prep, version=version)


class Stage(Action):
    """Compare a named version against one catalogue, without changing its selection."""

    requires = ("adoption_stage",)
    catalogue_id: UUID
    preparation_id: UUID
    version: UUID
    revision: Revision
    request_id: UUID
    pins: list[UUID] | None = Field(default=None, max_length=5000)
    detach: StrictBool = False
    pairs: list[tuple[UUID, UUID]] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def check_selection(self):
        """Distinguish omitted pins, an explicit empty selection and detachment."""
        if self.detach and self.pins is not None:
            raise ValueError("ambiguous_selection")
        return self

    def perform(self, db):
        """Never widen a restricted selection or infer a match from shared geography."""
        pairs = Jsonb([[str(a), str(b)] for a, b in self.pairs])
        return db.execute("SELECT api.adoption_stage(%s,%s,%s,%s,%s,%s::uuid[],%s,%s)",
                          (self.catalogue_id, self.preparation_id, self.version, self.request_id,
                           self.revision, self.pins, self.detach, pairs)).fetchone()[0]


class Comparison(Action):
    """Every decision locks the exact comparison view which the operator inspected."""

    catalogue_id: UUID
    adoption_id: UUID
    token: UUID
    reason: Reason


class Resolve(Comparison):
    """Resolve only a connected group, with explicit support and per-field choices."""

    requires = ("adoption_resolve",)
    decision: Literal["same", "distinct", "revise", "retain", "withdraw"]
    items: list[UUID] = Field(min_length=1, max_length=500)
    body: dict | None = None
    choices: dict = Field(default_factory=dict)
    target: UUID | None = None
    other_heads: list[UUID] = Field(default_factory=list, max_length=500)

    def perform(self, db):
        """SQL validates the complete input set and rotates the comparison token."""
        if (self.decision in ("same", "revise")) != (self.body is not None):
            raise HTTPException(422)
        document = Jsonb(self.body) if self.body is not None else None
        result = db.execute("SELECT api.adoption_resolve(%s,%s,%s,%s,%s::uuid[],%s,%s,%s,%s,%s::uuid[])",
                            (self.catalogue_id, self.adoption_id, self.token, self.decision, self.items,
                             document, Jsonb(self.choices), self.reason, self.target, self.other_heads)).fetchone()[0]
        return dict(result=result)


class Apply(Comparison):
    """Apply a resolved private adoption under the current grants and revision."""

    requires = ("adoption_apply",)

    def perform(self, db):
        """A stale proposal requires another inspection and cannot be auto-retried."""
        result = db.execute("SELECT api.adoption_apply(%s,%s,%s,%s)",
                            (self.catalogue_id, self.adoption_id, self.token, self.reason)).fetchone()[0]
        return dict(result=result)


class Cancel(Comparison):
    """Cancel only the reviewed pending adoption and retain the current work."""

    requires = ("adoption_cancel",)

    def perform(self, db):
        """An explicit cancellation also checks the latest token."""
        db.execute("SELECT api.adoption_cancel(%s,%s,%s,%s)",
                   (self.catalogue_id, self.adoption_id, self.token, self.reason))
        return dict(cancelled=True)


class Candidate(Action):
    """Freeze current work or propose restoration without rewinding a public pointer."""

    requires = ("release_freeze",)
    catalogue_id: UUID
    request_id: UUID
    revision: Revision
    previous: UUID | None
    restore: UUID | None = None
    reason: Reason

    def perform(self, db):
        """Keep first publication explicit with a mandatory null previous release."""
        release = db.execute("SELECT api.release_freeze(%s,%s,%s,%s,%s,%s)",
                             (self.catalogue_id, self.request_id, self.revision, self.previous,
                              self.reason, self.restore)).fetchone()[0]
        return dict(release_id=release)


class Review(Action):
    """Record a decision on a specific candidate, optionally superseding a prior decision."""

    requires = ("release_review",)
    catalogue_id: UUID
    release_id: UUID
    approved: StrictBool
    prior_approval: UUID | None
    reason: Reason

    def perform(self, db):
        """Return the reviewed approval key. Activation always needs a separate request."""
        approval = db.execute("SELECT api.release_review(%s,%s,%s,%s,%s)",
                              (self.catalogue_id, self.release_id, self.approved, self.reason,
                               self.prior_approval)).fetchone()[0]
        return dict(approval_id=approval)


class Activate(Action):
    """Publish only a current, independently reviewed candidate."""

    requires = ("release_activate",)
    catalogue_id: UUID
    release_id: UUID
    approval_id: UUID
    previous: UUID | None
    reason: Reason

    def perform(self, db):
        """Never replay after an uncertain activation. Require the caller to reread history."""
        result = db.execute("SELECT api.release_activate(%s,%s,%s,%s,%s)",
                            (self.catalogue_id, self.release_id, self.approval_id,
                             self.previous, self.reason)).fetchone()[0]
        return dict(sequence=result)


class Withdraw(Action):
    """Immediately restrict the exact working head without hiding a different version."""

    requires = ("withdraw_listing",)
    catalogue_id: UUID
    listing_id: UUID
    version: UUID
    reason: Reason

    def perform(self, db):
        """Preserve the withdrawal ID for a separately authorized reinstatement."""
        withdrawal = db.execute("SELECT api.withdraw_listing(%s,%s,%s,%s)",
                                (self.catalogue_id, self.listing_id, self.version, self.reason)).fetchone()[0]
        return dict(withdrawal_id=withdrawal)


class Reinstate(Action):
    """Require the original withdrawal identity and surviving support."""

    requires = ("reinstate_listing",)
    catalogue_id: UUID
    withdrawal_id: UUID
    reason: Reason

    def perform(self, db):
        """Restore only under permissions and restrictions that still hold."""
        rev = db.execute("SELECT api.reinstate_listing(%s,%s,%s)",
                         (self.catalogue_id, self.withdrawal_id, self.reason)).fetchone()[0]
        return dict(revision=rev)
