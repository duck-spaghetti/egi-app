"""Compose instance-owned readers and feature dependencies, with no import-time I/O."""
from contextlib import ExitStack
from dataclasses import dataclass, field
from functools import partial
from fastapi.templating import Jinja2Templates
from .config import ROOT, resolved
from .map_readiness import checking, validate
from .db import Db
from .diagnostics import Diagnostics
from .api.directory.service import Directory
from .api.pages.service import Pages
from .api.address_search.provider import Geocoder
from .api.address_search.service import AddressSearch
from .api.preview.service import Preview
from .api.preview.subjects import PostgresSubjectSource, run_psql
from .api.transport.service import Transport
from .api.transport.timetable import Timetables
from .api.cycleways.service import Cycleways
from .api.map3d.service import Map3d
from .presentation.catalog import Catalog
from .api.contribute.intake import Intake
from .address_catalog import AddressCatalog, CatalogueAddresses
from .api.community.unified import Community

def moderation_for(settings, templates, overrides):
    """Build the moderation resources only when the editorial database is configured."""
    if settings is None:
        return None
    from .api.moderation.service import Moderation
    from .api.moderation.oidc import Oidc
    oidc = overrides.get('oidc')
    if oidc is None and settings.google_client_id and settings.google_client_secret:
        oidc = Oidc(settings.google_metadata_url, settings.google_client_id, settings.google_client_secret.get_secret_value())
    return Moderation(settings, templates, Catalog(ROOT / 'translations'), oidc, overrides.get('desk'))


@dataclass
class Resources:
    """Own the concrete resources selected for one application lifecycle."""
    configuration: object
    templates: object
    diagnostics: object
    reader: object
    source: object
    directory: object
    preview: object
    address_search: object
    geocoder: object
    cycleways: object
    map3d: object
    moderation: object = None
    intake: object = None
    community_geocoders: object = None
    civic_providers: tuple = ()
    address_catalog: object = None
    community: Community | None = None
    timetables: Timetables | None = None
    _lifetime: ExitStack = field(default_factory=ExitStack, repr=False)

    @classmethod
    def create(cls, configuration, overrides=None):
        """Construct selected dependencies; importing feature code creates no readers."""
        with ExitStack() as lifetime:
            resources = cls._assemble(configuration, overrides or {}, lifetime)
            validate(resources)
            resources._lifetime = lifetime.pop_all()
            return resources

    @classmethod
    def _assemble(cls, cfg, overrides, lifetime):
        """Register each close action immediately so later failures also unwind it."""
        templates = Jinja2Templates(directory=ROOT / 'app/frontend/templates')
        community = Community.create(cfg.community, templates) if cfg.community else None
        reader = None if community else overrides.get('reader') or (Db(cfg.directory) if cfg.canonical else None)
        if reader:
            lifetime.callback(reader.close)
        source = None if cfg.canonical else overrides.get('source') or PostgresSubjectSource(query=partial(run_psql, dsn=cfg.preview_dsn, executable=cfg.psql, runtime_path=cfg.preview_runtime))
        directory = (overrides.get('directory') or Directory(reader, cfg.policy)) if reader else None
        if community:
            reader = community.public
        preview = (overrides.get('preview') or Preview()) if not cfg.canonical else None
        def country():
            """Resolve only this instance's territory country for explicit searches."""
            return resolved(reader.snapshot()['territory'] if cfg.canonical and not community else None, cfg.policy)['country_code']
        geocoder = overrides.get('geocoder') or Geocoder(cfg.policy, country,
            cfg.geocoder_url, cfg.rate_file)
        lifetime.callback(geocoder.close)
        community_geocoders = None
        if cfg.editorial:
            from .api.preparations.geography import RetainedGeocoders
            community_geocoders = overrides.get('community_geocoders') or RetainedGeocoders(cfg.community_geocoder_cache, cfg.community_geocoders)
        civic_providers = ()
        if cfg.editorial:
            from .geocoding.providers import Nominatim, Photon, RetainedTransport
            from .geocoding.transport import HttpTransport
            transport = (HttpTransport(cfg.community_geocoder_private_cache, cfg.rate_file)
                         if cfg.community_geocoder_live else RetainedTransport(cfg.community_geocoder_cache))
            civic_providers = overrides.get('civic_providers', tuple(
                adapter(transport) for adapter in (Nominatim, Photon) if adapter.name in cfg.community_geocoders))
        map3d = overrides.get('map3d')
        if cfg.map_settings.tiles is not None:
            from .api.map3d.storage import remote_map
            with checking('EGI_MAP3D_SOURCE=storage (archive extra, EGI_STORAGE, EGI_MAP3D_RECEIPT)'):
                map3d = remote_map(cfg.map3d_root, cfg.map_settings.tiles, lifetime, overrides.get('tile_profile'))
        timetables = None
        if community:
            timetables = Timetables(cfg.community.target)
            lifetime.callback(timetables.close)
            addresses = CatalogueAddresses(cfg.community.target)
        else:
            addresses = overrides.get('address_catalog')
            if not addresses and cfg.address_catalog_database_url:
                addresses = AddressCatalog(cfg.address_catalog_database_url.get_secret_value())
        return cls(cfg, templates,
            overrides.get('diagnostics') or Diagnostics(cfg.error_dir), reader, source, directory, preview,
            AddressSearch(geocoder), geocoder, Cycleways(cfg.policy, cfg.cycle_root),
            map3d or Map3d(cfg.map3d_root),
            moderation_for(cfg.editorial, templates, overrides),
            overrides.get('intake') or (Intake(cfg.intake_url) if cfg.intake_url and cfg.canonical else None), community_geocoders,
            civic_providers, addresses, community, timetables)

    def close(self):
        """Release only resources owned by this application's lifecycle."""
        self._lifetime.close()

    def pages_for(self, source):
        """Prepare page behavior with the source selected at the request's real Seam."""
        return Pages(self.configuration, self.reader, source, self.map3d,
                     getattr(self.preview, 'local_catalogues', None))

    def transport_for(self, source, directory=None, *, points=None):
        """Construct local-layer behavior with the selected canonical/preview points."""
        if points is None and self.configuration.canonical:
            points = (directory or self.directory).points
        elif points is None:
            def points():
                """Supply only this request's substituted preview source points."""
                return self.preview.points(source.latest())
        cfg = self.configuration
        return Transport(points, cfg.transport_roots, cfg.osm_root, cfg.policy, self.timetables)
