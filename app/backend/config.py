"""Validate application configuration once for each application instance."""
from dataclasses import dataclass
import math
import os
from pathlib import Path
from typing import TYPE_CHECKING, Literal
from zoneinfo import ZoneInfo
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, SecretStr, ValidationError, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
import yaml
from .queries.catalogue import UniqueLoader
from .map_settings import MapSettings, required

if TYPE_CHECKING:
    from .db.catalogue import Target

ROOT = Path(__file__).resolve().parents[2]

class DirectorySettings(BaseSettings):
    """Configuration for one PostgreSQL public-directory reader."""

    model_config = SettingsConfigDict(env_prefix="EGI_", hide_input_in_errors=True)
    db_backend: Literal["postgres"] = "postgres"
    database_url: SecretStr
    territory_code: str = "roma"
    query_catalogue: Path = Path(__file__).with_name("queries") / "public.yaml"


def settings() -> DirectorySettings:
    """Fail startup without echoing configuration or secret-bearing validation inputs."""
    try:
        result = DirectorySettings()
        if not result.database_url.get_secret_value().strip() or not result.territory_code.strip():
            raise ValueError("empty required setting")
        return result
    except (ValidationError, ValueError):
        raise RuntimeError("Invalid canonical directory configuration") from None


class SessionSettings(BaseSettings):
    """Browser policy independent of the authentication and editorial logins."""

    model_config = SettingsConfigDict(env_prefix="EGI_EDITORIAL_", hide_input_in_errors=True)
    cookie_secret: SecretStr = Field(min_length=32)
    secure_cookie: bool = True
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None
    google_metadata_url: str = "https://accounts.google.com/.well-known/openid-configuration"


class EditorialSettings(SessionSettings):
    """Legacy moderation connection, available only outside the unified runtime."""

    database_url: SecretStr


@dataclass(frozen=True)
class CommunitySettings:
    """Bind the physical target independently of the libpq service definitions."""

    target: "Target"
    session: SessionSettings | None
    operator: Path | None = None

    @classmethod
    def load(cls, canonical):
        """Refuse mixed databases, unrecognized modes or implicit credentials."""
        from .db.catalogue import Target
        mode = os.environ.get('EGI_COMMUNITY_MODE', 'off')
        if mode == 'off':
            return None
        if mode not in ('public', 'full') or not canonical:
            raise RuntimeError('Invalid EGI_COMMUNITY_MODE or EGI_DATA_MODE')
        incompatible = ('EGI_DATABASE_URL', 'EGI_EDITORIAL_DATABASE_URL', 'EGI_INTAKE_DATABASE_URL',
                        'EGI_ADDRESS_CATALOG_DATABASE_URL', 'EGI_PREVIEW_DSN',
                        'EGI_COMMUNITY_DRAFT_MODE', 'EGI_COMMUNITY_NATIVE_CATALOGUE')
        if any(os.environ.get(key) for key in incompatible):
            raise RuntimeError('Incompatible legacy database or fixture settings')
        try:
            target = Target(Path(required('PGSERVICEFILE')), Path(required('EGI_CATALOGUE_SOCKET')),
                            int(required('EGI_CATALOGUE_PORT')), required('EGI_CATALOGUE_DATABASE'))
            target.service('map_reader', os.environ)
            if not 0 < target.port < 65536 or not target.services.is_file():
                raise ValueError()
            session = SessionSettings() if mode == 'full' else None
            if session:
                required('EGI_EDITORIAL_COOKIE_SECRET')
            operator = os.environ.get("EGI_EDITORIAL_OPERATOR")
            if operator and (not session or not Path(operator).is_absolute()):
                raise ValueError()
            return cls(target, session, Path(operator) if operator else None)
        except Exception:
            raise RuntimeError('Invalid catalogue services or browser configuration') from None


def editorial_settings() -> EditorialSettings | None:
    """Return moderation settings when configured; fail startup on invalid values."""
    if not os.environ.get("EGI_EDITORIAL_DATABASE_URL"):
        return None
    try:
        return EditorialSettings()
    except ValidationError:
        raise RuntimeError("Invalid editorial configuration") from None


class Fallback(BaseModel):
    """Map values absent from the canonical territory projection."""
    model_config = ConfigDict(extra='forbid', hide_input_in_errors=True)
    name: str = Field(min_length=1)
    country_code: str = Field(pattern=r'^[A-Z]{2}$')
    timezone: str
    center: tuple[float, float]
    bounds: tuple[float, float, float, float]
    zoom: int = Field(ge=0, le=19)

    @model_validator(mode='after')
    def valid_map(self):
        """Reject nonfinite, inverted or out-of-world coordinates and unknown zones."""
        validate_bounds(self.bounds)
        lon,lat = self.center
        if not all(math.isfinite(x) for x in self.center) or not -180 <= lon <= 180 or not -90 <= lat <= 90:
            raise ValueError('Invalid map centre')
        ZoneInfo(self.timezone)
        return self


class Emergency(BaseModel):
    """One configured phone entry, never inferred for another city."""
    model_config = ConfigDict(extra='forbid')
    number: str = Field(pattern=r'^[0-9 +]{2,24}$')
    label: str = Field(min_length=1,max_length=120)


class Profile(BaseModel):
    """Validated application profile for one territorial directory."""
    model_config = ConfigDict(extra='forbid', hide_input_in_errors=True)
    territory_code: str = Field(min_length=1,max_length=80)
    fallback: Fallback
    search_extent: tuple[float,float,float,float]
    public_origin: HttpUrl
    emergencies: list[Emergency]
    external_notice: str = Field(min_length=1)

    @model_validator(mode='after')
    def valid_profile(self):
        """Validate the search envelope and a credential-free origin."""
        validate_bounds(self.search_extent)
        if self.public_origin.username or self.public_origin.password or self.public_origin.query or self.public_origin.fragment:
            raise ValueError('Invalid public origin')
        return self


def validate_bounds(bounds):
    """Reject inverted or nonfinite longitude/latitude envelopes."""
    west,south,east,north = bounds
    if not all(math.isfinite(x) for x in bounds) or not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise ValueError('Invalid bounds')


def profile(path: Path | None = None) -> Profile:
    """Fail startup safely on missing, ambiguous or invalid trusted configuration."""
    try:
        path = path or Path(os.environ.get('EGI_APP_CONFIG', Path(__file__).with_name('app_profile.yaml')))
        return Profile.model_validate(yaml.load(path.read_text(),Loader=UniqueLoader))
    except Exception:
        raise RuntimeError('Invalid application profile') from None


def resolved(territory: dict | None = None, policy: Profile | None = None) -> dict:
    """Resolve public city settings with canonical territory values taking precedence."""
    policy = policy or profile()
    city = policy.fallback.model_dump(mode='json')
    territory = territory or {}
    city.update({key:territory[source] for key,source in [('name','name'),('country_code','country_code'),('timezone','timezone_name')]
                 if territory.get(source)})
    city['territory_code'] = territory.get('code',policy.territory_code)
    city['boundary'] = territory.get('boundary')
    if city['boundary']:
        def points(value):
            """Walk GeoJSON coordinates without assuming a single polygon ring."""
            if len(value)>=2 and isinstance(value[0],(float,int)):
                yield value
            else:
                for part in value:
                    yield from points(part)
        pairs=list(points(city['boundary']['coordinates']))
        if pairs:
            city['bounds']=[min(x[0] for x in pairs),min(x[1] for x in pairs),max(x[0] for x in pairs),max(x[1] for x in pairs)]
    city.update(search_extent=list(policy.search_extent),public_origin=str(policy.public_origin).rstrip('/'),
                emergencies=[row.model_dump() for row in policy.emergencies],external_notice=policy.external_notice)
    return city


@dataclass(frozen=True)
class Configuration:
    """Own one mode/profile/store selection and private diagnostic destination."""
    policy: Profile
    canonical: bool = False
    local_layers: bool = False
    directory: DirectorySettings | None = None
    error_dir: Path = ROOT / '.local/errors'
    transport_roots: tuple[Path, Path] = (ROOT.parent / '.local/transport', ROOT.parent / '.local/rail')
    osm_root: Path = ROOT.parent / '.local/osm-rail'
    cycle_root: Path = ROOT.parent / '.local/cycleways'
    map3d_root: Path = ROOT.parent / '.local/map3d'
    geocoder_url: str = 'https://nominatim.openstreetmap.org/search'
    rate_file: Path = ROOT.parent / '.local/geocoding/request.lock'
    preview_dsn: str | None = None
    psql: str = '/Library/PostgreSQL/18/bin/psql'
    preview_runtime: Path = ROOT.parent / '.local/preview-db/runtime.json'
    editorial: EditorialSettings | None = None
    intake_url: str | None = None
    development_drafts: bool = False
    native_catalogue: Path | None = None

    community_geocoder_cache: Path | None = None
    community_geocoders: tuple[str, ...] = ('nominatim.openstreetmap.org', 'photon.komoot.io')
    community_geocoder_live: bool = False
    community_geocoder_private_cache: Path = ROOT / '.local/geocoder-private'

    address_catalog_database_url: SecretStr | None = None
    map_settings: MapSettings = MapSettings()
    community: CommunitySettings | None = None

    @classmethod
    def load(cls):
        """Validate current environment without constructing readers or network clients."""
        mode = os.environ.get('EGI_DATA_MODE', 'preview')
        if mode not in {'canonical', 'preview'}:
            raise RuntimeError('Unsupported directory data mode')
        policy = profile()
        community = CommunitySettings.load(mode == 'canonical')
        map_settings = MapSettings.load(mode == 'canonical', policy.territory_code, catalogue=bool(community))
        directory = settings() if mode == 'canonical' and not community else None
        if directory:
            directory.territory_code = policy.territory_code
        return cls(policy=policy, canonical=mode == 'canonical', map_settings=map_settings, community=community,
            address_catalog_database_url=SecretStr(os.environ['EGI_ADDRESS_CATALOG_DATABASE_URL']) if os.environ.get('EGI_ADDRESS_CATALOG_DATABASE_URL') else None,
            local_layers=os.environ.get('EGI_LOCAL_LAYERS', '0') == '1', directory=directory,
            error_dir=Path(os.environ.get('EGI_ERROR_DIR', ROOT / '.local/errors')),
            transport_roots=(Path(os.environ.get('EGI_TRANSPORT_ROOT', ROOT.parent / '.local/transport')),
                             Path(os.environ.get('EGI_RAIL_ROOT', ROOT.parent / '.local/rail'))),
            osm_root=Path(os.environ.get('EGI_OSM_RAIL_ROOT', ROOT.parent / '.local/osm-rail')),
            cycle_root=Path(os.environ.get('EGI_CYCLEWAYS_ROOT', ROOT.parent / '.local/cycleways')),
            map3d_root=Path(os.environ.get('EGI_MAP3D_ROOT', ROOT.parent / '.local/map3d')),
            geocoder_url=os.environ.get('EGI_GEOCODER_URL', 'https://nominatim.openstreetmap.org/search'),
            rate_file=Path(os.environ.get('EGI_GEOCODER_RATE_FILE', ROOT.parent / '.local/geocoding/request.lock')),
            preview_dsn=os.environ.get('EGI_PREVIEW_DSN'),
            psql=os.environ.get('EGI_PSQL', '/Library/PostgreSQL/18/bin/psql'),
            development_drafts=os.environ.get('EGI_COMMUNITY_DRAFT_MODE') == 'fixture',
            native_catalogue=Path(os.environ['EGI_COMMUNITY_NATIVE_CATALOGUE']) if os.environ.get('EGI_COMMUNITY_NATIVE_CATALOGUE') else None,
            community_geocoder_cache=Path(os.environ['EGI_COMMUNITY_GEOCODER_CACHE']) if os.environ.get('EGI_COMMUNITY_GEOCODER_CACHE') else None,
            community_geocoder_live=os.environ.get('EGI_COMMUNITY_GEOCODER_LIVE') == '1',
            community_geocoder_private_cache=Path(os.environ.get('EGI_COMMUNITY_GEOCODER_PRIVATE_CACHE', ROOT / '.local/geocoder-private')),
            community_geocoders=tuple(filter(None, os.environ.get('EGI_COMMUNITY_GEOCODERS', 'nominatim.openstreetmap.org,photon.komoot.io').split(','))),
            editorial=editorial_settings(), intake_url=os.environ.get('EGI_INTAKE_DATABASE_URL') or None)
