"""Read explicit WGS84 coordinate claims without interpreting their accuracy."""
import math
from .models import CoordinateReading


def read_coordinates(value: dict | None) -> CoordinateReading:
    """Validate named coordinates or GeoJSON Point with no axis or CRS inference."""
    if value is None:
        return CoordinateReading('absent')
    if not isinstance(value, dict):
        return CoordinateReading('invalid', reason='coordinate_object_required')
    provenance = value.get('provenance', 'source')
    if not isinstance(provenance, str) or len(provenance) > 200:
        return CoordinateReading('invalid', reason='invalid_provenance')
    if value.get('crs', 'WGS84') not in ('WGS84', 'EPSG:4326'):
        return CoordinateReading('unsupported', reason='unsupported_crs', provenance=provenance)
    if value.get('type') == 'Point':
        pair = value.get('coordinates')
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            return CoordinateReading('invalid', reason='coordinate_pair_required', provenance=provenance)
        lon, lat = pair
    elif set(value) <= {'latitude', 'longitude', 'crs', 'provenance'}:
        lat, lon = value.get('latitude'), value.get('longitude')
    else:
        return CoordinateReading('unsupported', reason='unsupported_format', provenance=provenance)
    if any(isinstance(x, bool) or not isinstance(x, (int, float)) for x in (lat, lon)):
        return CoordinateReading('invalid', reason='numeric_pair_required', provenance=provenance)
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and math.isfinite(lat) and math.isfinite(lon)):
        return CoordinateReading('invalid', reason='coordinate_range', provenance=provenance)
    return CoordinateReading('valid', float(lat), float(lon), provenance=provenance)
