"""Compose the selected public and authenticated Community surfaces."""

from dataclasses import dataclass, field
from urllib.parse import urlencode
from uuid import UUID

from fastapi import HTTPException, Request
from fastapi.templating import Jinja2Templates

from ...config import ROOT, CommunitySettings
from ...db.catalogue import EXECUTIONS
from ...presentation.catalog import Catalog
from ...presentation.languages import PUBLIC_LANGUAGES
from ..directory.catalogue import PublicCatalogue
from ..moderation import auth
from ..moderation.catalogue_access import Broker
from ..moderation.service import BrowserSession
from .catalogue_reports import Reports
from .requests import ArrivalLimits


DESK = "/moderazione/community"
LIBRARY = DESK + "/preparazioni"


def navigation(values):
    """Carry typed selectors across authentication without accepting a destination or opaque state."""
    selected = {}
    if values.get("lang") in {row["code"] for row in PUBLIC_LANGUAGES}:
        selected["lang"] = values["lang"]
    for key in ("catalogue_id", "territory_id"):
        if values.get(key):
            try:
                selected[key] = str(UUID(values[key]))
            except ValueError:
                raise HTTPException(422) from None
    if hasattr(values, "getlist") and any(len(values.getlist(k)) != 1 for k in selected):
        raise HTTPException(422)
    return selected


def scope_query(values):
    """Construct only validated public navigation fields on a fixed local path."""
    query = urlencode(navigation(values))
    return "?" + query if query else ""


@dataclass(frozen=True)
class Community:
    """Keep clients separate by audience and never retain a person's session."""

    settings: CommunitySettings
    public: PublicCatalogue
    reports: Reports
    templates: Jinja2Templates
    browser: BrowserSession | None
    broker: Broker | None
    limiter: ArrivalLimits = field(default_factory=ArrivalLimits)

    @classmethod
    def create(cls, settings, app_templates):
        """Build the public readers and only the selected sign-in capabilities."""
        target = settings.target
        browser = broker = None
        if settings.session:
            browser = BrowserSession(settings.session, app_templates, Catalog(ROOT / "translations"))
            broker = Broker(target)
        return cls(settings, PublicCatalogue(target), Reports(target),
                   Jinja2Templates(directory=ROOT / "community/templates"), browser, broker)

    def validate(self):
        """Repeat every enabled profile's attestation before accepting requests."""
        profiles = EXECUTIONS if self.broker else ("intake", "map_reader", "transport_reader")
        for profile in profiles:
            if profile == "map_reader":
                self.public.catalogues()
            else:
                with self.settings.target.transaction(profile, readonly=True):
                    pass

    def digest(self, request: Request, *, write=False):
        """Require a browser token and, for mutations, a same-origin session proof."""
        digest = self.browser.session_hash(request)
        if not digest:
            raise HTTPException(401)
        if write:
            token = request.headers.get("x-egi-csrf", "")
            if not (self.browser.same_origin(request) and token.isascii()
                    and auth.form_token_matches(self.browser.secret, digest, token)):
                raise HTTPException(403)
        return digest

    def page(self, request, section, *, digest=None, **context):
        """Render the retained shell with only the navigation allowed for its audience."""
        selectors = navigation(request.query_params)
        if context.get("cid"):
            selectors["catalogue_id"] = context["cid"]
        query = scope_query(selectors)
        public = {"lang": selectors.get("lang", "it")}
        language = scope_query(public)
        if selectors.get("territory_id"):
            public["territory_id"] = selectors["territory_id"]
        return self.templates.TemplateResponse(request=request, name="community.html", context={
            "integrated": True, "can_login": self.browser is not None, "desk": bool(digest),
            "can_transfer": bool(digest and self.settings.operator),
            "desk_root": DESK, "library": LIBRARY, "section": section,
            "assets": "/community/assets", "query": query, "navigation": selectors,
            "language_query": language, "same_catalogue": scope_query(public),
            "basemap": request.app.state.resources.map3d.summary(),
            "form_token": auth.form_token(self.browser.secret, digest) if digest else "",
            **context,
        })


def community(request: Request) -> Community:
    """Resolve resources owned by the active application, including after a restart."""
    return request.app.state.resources.community
