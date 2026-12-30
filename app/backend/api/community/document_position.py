"""Bind private position evidence to an immutable item, site, address and human decision."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, StrictBool

from .desk import API
from .revisions import sheet_action, sheet_db
from .worksheet import Command

router = APIRouter()


class Site(Command):
    """Select the actual revision shown in the worksheet, never a current fallback."""

    id: UUID
    item: UUID
    expected: UUID
    binding: UUID
    address: UUID
    request_id: UUID
    build: UUID | None = None

    def perform(self, target, digest):
        """Ask the provider for the exact location challenge, including any previous observation."""
        with sheet_db(target, digest, self.id, "position_request", write=True) as db:
            return db.execute("SELECT api.position_request('preparation',%s,%s,%s,%s,%s,'manual-v1',%s,%s)",
                              (self.id, self.item, self.expected, self.binding, self.address,
                               self.build, self.request_id)).fetchone()[0]


class Observation(Command):
    """Record the operator's attributed observation without inferring approval."""

    id: UUID
    item: UUID
    job: UUID
    longitude: float | None = Field(strict=True, ge=-180, le=180)
    latitude: float | None = Field(strict=True, ge=-90, le=90)
    accuracy: Literal["entrance", "street", "approximate", "manual", "no_match"]
    attribution: str = Field(min_length=1, max_length=500)

    def perform(self, target, digest):
        """Reject half-points and preserve an explicit no-match, including during retries."""
        if (self.longitude is None) != (self.latitude is None) or (self.longitude is None) != (self.accuracy == "no_match"):
            raise HTTPException(422)
        with sheet_db(target, digest, self.id, "position_observe", write=True) as db:
            uid = db.execute("SELECT api.position_observe(%s,%s,%s,%s,%s,%s,%s)",
                             (self.id, self.item, self.job, self.longitude, self.latitude,
                              self.accuracy, self.attribution)).fetchone()[0]
            return dict(observation_id=uid)


class Decision(Command):
    """Keep the affirmative decision and a refusal as distinct human operations."""

    id: UUID
    item: UUID
    job: UUID
    observation: UUID
    approve: StrictBool
    reason: str = Field(min_length=1, max_length=500)

    def perform(self, target, digest):
        """Recheck the active binding and review authority before recording the decision."""
        with sheet_db(target, digest, self.id, "position_review", write=True) as db:
            uid = db.execute("SELECT api.position_review(%s,%s,%s,%s,%s,%s)",
                             (self.id, self.item, self.job, self.observation, self.approve, self.reason)).fetchone()[0]
            return dict(review_id=uid)


@router.post(API + "/position")
async def position(request: Request):
    """Start an address reassessment from a specific site."""
    return await sheet_action(request, Site)


@router.post(API + "/observe")
async def observe(request: Request):
    """Save an observation that still requires review."""
    return await sheet_action(request, Observation)


@router.post(API + "/position-review")
async def review(request: Request):
    """Record an attributed, deliberate decision for that observation."""
    return await sheet_action(request, Decision)
