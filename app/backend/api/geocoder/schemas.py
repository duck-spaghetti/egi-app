"""Bound the version-one Geocoder request contract without provider policy inputs."""
from typing import Annotated
from pydantic import BaseModel, ConfigDict, Field

Text = Annotated[str, Field(max_length=200, strict=True)]


class Address(BaseModel):
    """Explicit address components and source references, never provider settings."""

    model_config = ConfigDict(extra='forbid')
    line1: Text = ''
    municipality: Text = ''
    country: Text = 'IT'
    original: Text = ''
    evidence: list[Text] = Field(default_factory=list, max_length=10)
    municipality_inferred: bool = False


class CoordinateInput(BaseModel):
    """Retain invalid coordinate values for typed diagnoses after shape validation."""

    model_config = ConfigDict(extra='forbid')
    coordinates: dict | None = None


class ResolveInput(BaseModel):
    """One question and an optional scoped worksheet revision guard."""

    model_config = ConfigDict(extra='forbid')
    address: Address
    coordinates: dict | None = None
    row_id: str | None = Field(default=None, max_length=36)
    input_revision: Text | None = None
