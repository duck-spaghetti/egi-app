"""Receive tracked text suggestions without exposing access to the editorial queue."""

from typing import Annotated, Literal
from uuid import UUID
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StrictBool, UUID4, model_validator
from starlette.concurrency import run_in_threadpool

from .catalogue_reports import VisitorRequest
from .requests import command
from .unified import community


router = APIRouter()
SUBMIT = "/api/community/segnalazioni"
Reference = Annotated[str, Field(min_length=1, max_length=2048, pattern=r"^https?://[^\s]+$")]
Code = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{43}$", repr=False)]


class Input(BaseModel):
    """Refuse undeclared flags, attachments and ambiguous or non-finite fields."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False,
                              hide_input_in_errors=True)


class Receipt(Input):
    """Accept the bearer secret in the request body only."""
    code: Code


class Contact(Input):
    """Keep consented contact details outside all public service data."""
    consent: StrictBool
    email: str | None = Field(default=None, min_length=1, max_length=320)
    name: str | None = Field(default=None, min_length=1, max_length=320)
    phone: str | None = Field(default=None, min_length=1, max_length=320)

    @model_validator(mode="after")
    def consented(self):
        """Refuse absent consent and an empty contact record."""
        if not self.consent or not (self.email or self.phone or self.name):
            raise ValueError("private_contact")
        return self


class Suggestion(Receipt):
    """Require one explicit destination and the exact visible target for a correction."""
    request_id: UUID4
    catalogue_id: UUID
    kind: Literal["general", "new_service", "listing"]
    name: str | None = Field(default=None, min_length=2, max_length=180)
    address: str | None = Field(default=None, min_length=3, max_length=350)
    access: str | None = Field(default=None, min_length=1, max_length=120)
    text: str | None = Field(default=None, min_length=1, max_length=4000)
    urls: list[Reference] = Field(default_factory=list, max_length=10)
    contact: Contact | None = None
    version: UUID | None = None
    binding: UUID | None = None
    lat: float | None = Field(default=None, strict=True, ge=-90, le=90)
    lon: float | None = Field(default=None, strict=True, ge=-180, le=180)

    @model_validator(mode="after")
    def valid_target(self):
        """Never fetch a visitor URL, accept mismatched sites or infer a destination."""
        if ((self.kind == "listing") != bool(self.version) or self.binding and not self.version
                or (self.lat is None) != (self.lon is None)):
            raise ValueError("visitor_target")
        if self.kind == "new_service":
            if not self.name:
                raise ValueError("missing_service")
        elif self.name or self.address or self.access or not (self.text or self.urls):
            raise ValueError("visitor_fields")
        for value in self.urls:
            parsed = urlsplit(value)
            if not parsed.hostname or parsed.username is not None or parsed.password is not None:
                raise ValueError("reference")
        return self

    def send(self, module):
        """Submit one immutable intent. SQL owns quota, current eligibility and replay."""
        module.public.choice(self.catalogue_id)
        receipt = VisitorRequest(self.request_id, self.code)
        module.reports.submit(self.catalogue_id, receipt, self.kind, text=self.text, name=self.name,
                              address=self.address, access=self.access, urls=tuple(self.urls),
                              contact=self.contact.model_dump(exclude_none=True) if self.contact else None,
                              version=self.version, binding=self.binding,
                              point=(self.lon, self.lat) if self.lon is not None else None)
        return {"status": "received"}


@router.get("/community/segnala")
def report(request: Request, catalogue_id: UUID | None = None, version: UUID | None = None,
           binding: UUID | None = None):
    """Offer the current public policies and allow status lookup even when intake is closed."""
    module = community(request)
    choices = module.public.catalogues()
    if catalogue_id and not any(row["catalogue_id"] == str(catalogue_id) for row in choices):
        raise HTTPException(404)
    if binding and not version or version and not catalogue_id:
        raise HTTPException(422)
    policies = []
    for row in choices:
        if row["intake"]:
            policy = module.reports.policy(UUID(row["catalogue_id"]))
            if policy["enabled"]:
                policies.append(dict(id=row["catalogue_id"], name=row["title"],
                                     general=policy["general"], new_service=policy["new_service"]))
    return module.page(request, "segnala", policies=policies, selected=str(catalogue_id or ""),
                       version=str(version or ""), binding=str(binding or ""))


@router.post(SUBMIT)
async def submit(request: Request):
    """Limit arrivals before touching SQL, including chunked and malformed requests."""
    module = community(request)
    module.limiter.check(request, "submit")
    suggestion = await command(request, Suggestion, 128 * 1024)
    return await run_in_threadpool(suggestion.send, module)


@router.post(SUBMIT + "/stato")
async def status(request: Request):
    """Reveal only the state, with identical failures for an unknown or expired secret."""
    module = community(request)
    module.limiter.check(request, "status")
    proof = await command(request, Receipt, 1024)
    try:
        return {"status": await run_in_threadpool(module.reports.status, proof.code)}
    except PermissionError:
        raise HTTPException(404) from None
