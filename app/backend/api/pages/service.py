"""Prepare safe page context and selected-reader health."""
from types import SimpleNamespace
from ...config import resolved
from ...release import current_release
from ...presentation.languages import PREVIEW_LANGUAGES, PUBLIC_LANGUAGES
from .exceptions import PageError
from .schemas import Health, PageSelection

class Pages:
    """Hide mode-specific bootstrap preparation from HTML routes."""
    def __init__(self, configuration, reader, source, map3d=None, local_catalogues=None):
        """Accept only resources selected by application composition."""
        self.configuration, self.reader, self.source, self.map3d = configuration, reader, source, map3d
        self.local_catalogues = local_catalogues

    def entry(self):
        """Return safe initial page values without a database read."""
        config = self.configuration
        return {'canonical': config.canonical, 'unified': bool(config.community), 'api_base': '/api/public' if config.canonical else '/api/preview',
                'profile': resolved(policy=config.policy), 'local_catalogues': self.local_catalogues,
                'app_version': current_release().version, 'app_version_label': current_release().label}

    def map(self, selection: PageSelection, territory=None, *, catalogue_id=None, territory_id=None):
        """Resolve one map's public territory, language and bootstrap values."""
        if selection.city_id != 1:
            raise PageError(404)
        cfg = self.configuration
        if cfg.community:
            choice = self.reader.choice(catalogue_id, territory_id)
            territory = {}
        languages = PUBLIC_LANGUAGES if cfg.canonical else PREVIEW_LANGUAGES
        language = next((x for x in languages if x['code'] == selection.lang), languages[0])
        public = resolved(territory if territory is not None else self.reader.snapshot(selection.lang)['territory'] if cfg.canonical else None, cfg.policy)
        west, south, east, north = public['bounds']
        city = SimpleNamespace(id=1, name=public['name'], slug=public['territory_code'],
            center_lat=public['center'][1], center_lng=public['center'][0], default_zoom=public['zoom'],
            bbox_north=north, bbox_south=south, bbox_east=east, bbox_west=west)
        return {**self.entry(), 'city': city, 'language': SimpleNamespace(**language),
                'catalogue_id': choice['catalogue_id'] if cfg.community else None,
                'catalogue_name': choice['title'] if cfg.community else None,
                'territory_id': str(territory_id) if territory_id else None,
                'lang': language['code'], 'local_layers': cfg.local_layers if cfg.canonical else True, 'profile': public,
                'map3d': self.map3d.summary() if self.map3d else None}

    def health(self):
        """Report the selected store without consulting the other reader."""
        if self.configuration.community:
            count = sum(row["count"] for row in self.reader.summaries())
        elif self.configuration.canonical:
            count = len(self.reader.snapshot()['services'])
        else:
            count = len(self.source.latest())
        return Health(status='ok', mode='canonical-local' if self.configuration.canonical else 'local-unreviewed-preview', services=count)
