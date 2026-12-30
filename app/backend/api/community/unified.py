"""Compose the selected public and authenticated Community surfaces."""

from dataclasses import dataclass, field
from urllib.parse import urlencode, quote

from fastapi import HTTPException, Request
from fastapi.templating import Jinja2Templates

from ...config import ROOT, CommunitySettings
from ...db.catalogue import EXECUTIONS
from ...presentation.catalog import Catalog
from ..directory.catalogue import PublicCatalogue
from ..moderation import auth
from ..moderation.catalogue_access import Broker
from ..moderation.service import BrowserSession
from .catalogue_reports import Reports
from .requests import ArrivalLimits


DESK = "/moderazione/community"
LIBRARY = DESK + "/preparazioni"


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
        selectors = {key: request.query_params[key] for key in ("lang", "catalogue_id", "territory_id")
                     if key in request.query_params}
        if context.get("cid"):
            selectors["catalogue_id"] = context["cid"]
        query = urlencode(selectors)
        lang = quote(request.query_params.get("lang", "it"), safe="")
        return self.templates.TemplateResponse(request=request, name="community.html", context={
            "integrated": True, "can_login": self.browser is not None, "desk": bool(digest),
            "desk_root": DESK, "library": LIBRARY, "section": section,
            "assets": "/community/assets", "query": "?" + query if query else "", "language_query": "?lang=" + lang,
            "basemap": request.app.state.resources.map3d.summary(),
            "form_token": auth.form_token(self.browser.secret, digest) if digest else "",
            **context,
        })


def community(request: Request) -> Community:
    """Resolve resources owned by the active application, including after a restart."""
    return request.app.state.resources.community
